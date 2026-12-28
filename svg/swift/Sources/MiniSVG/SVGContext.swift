import Foundation

/// 読んでいる 1 枚の SVG の、組み立ての途中の様子：id と `style` 要素の規則・報告・`%` の基準・数えている上限。
/// スタイル（SVGStyle.swift）・形（SVGGeometry.swift）・塗り（SVGPaints.swift）・切り抜き（SVGClips.swift）が、ここを通して読み、報告する。
final class SVGContext {
    typealias Doc = SVGDocument
    typealias Matrix = SVGDocument.Matrix
    typealias Color = SVGDocument.Color
    typealias Issue = SVGDocument.Issue
    typealias Node = SVGDocument.Node
    typealias Rect = SVGDocument.Rect
    typealias Segment = SVGDocument.PathSegment

    private let root: SVGXMLElement
    var currentColor: Color
    private(set) var issues: [Issue] = []
    /// 報告済みの「種類|何が」。UTF-8 のバイト列で持つ（`String` の `==` は正規化して比べ、Kotlin とずれるので）。
    private var reported: Set<[UInt8]> = []
    /// id から要素。UTF-8 のバイト列で引く（NFC と NFD の id を別のものとして扱う。Kotlin と同じ）。
    private var ids: [[UInt8]: SVGXMLElement] = [:]
    private var rules: [SVGCSS.Rule] = []
    private var declarationCache: [ObjectIdentifier: [String: String]] = [:]
    /// 今の `%` の基準（`sized`）。
    private(set) var vpW = 0.0
    private(set) var vpH = 0.0
    /// 一番外の `svg` の `%` の基準。グラデーションと切り抜きは、使う所でなく書いた所（ふつうは一番外）で測る。
    private(set) var rootSize = (0.0, 0.0)
    private var work = 0
    private var nodeCount = 0
    private var segmentCount = 0
    /// 上限を超えたので、もう何も足さない。
    private(set) var stopped = false

    /// `use` とグラデーションの `href` をたどる深さの上限。
    static let maxUseDepth = 16
    /// 要素を見る回数の上限（`visit`）。
    private static let maxWork = 100_000
    /// 報告の数の上限。
    private static let maxIssues = 100
    /// 表示の属性として読む名前。
    private static let properties: Set<String> = [
        "fill", "fill-opacity", "fill-rule", "stroke", "stroke-width", "stroke-opacity", "stroke-linecap",
        "stroke-linejoin", "stroke-miterlimit", "stroke-dasharray", "stroke-dashoffset", "color", "opacity",
        "display", "visibility", "clip-path", "clip-rule", "mask", "filter", "stop-color", "stop-opacity",
        "marker", "marker-start", "marker-mid", "marker-end", "mix-blend-mode", "overflow", "transform-origin",
    ]

    init(root: SVGXMLElement, currentColor: Color) {
        self.root = root
        self.currentColor = currentColor
    }

    /// id と `style` 要素の規則を集める。
    func index() {
        SVGContext.walk(root) { e in
            if let id = e.attributes["id"], ids[Array(id.utf8)] == nil { ids[Array(id.utf8)] = e }
            if e.name == "style" && (e.attributes["type"] ?? "text/css") == "text/css" {
                var unsupported: [String] = []
                let sheet = SVGCSS.parse(e.text, firstOrder: rules.count, limit: SVGCSS.maxRules - rules.count, unsupported: &unsupported)
                rules.append(contentsOf: sheet.rules)
                if sheet.overflow { report(.tooLarge, e.location, "rules") }
                for selector in unsupported { report(.unsupported, e.location, "selector \(selector)") }
            }
        }
        rules.sort { ($0.selector.specificity, $0.order) < ($1.selector.specificity, $1.order) }
    }

    private static func walk(_ e: SVGXMLElement, _ visit: (SVGXMLElement) -> Void) {
        visit(e)
        for c in e.children { walk(c, visit) }
    }

    /// 一番外の `%` の基準を決める。
    func setRootSize(_ width: Double, _ height: Double) {
        (vpW, vpH) = (width, height)
        rootSize = (width, height)
    }

    func report(_ code: Issue.Code, _ location: SVGLocation, _ detail: String) {
        if issues.count >= SVGContext.maxIssues { return }
        if reported.insert(Array((code.rawValue + "|" + detail).utf8)).inserted {
            issues.append(Issue(code: code, location: location.description, detail: detail))
        }
    }

    /// 上限（`detail`）を超えたことを報告して、組み立てを止める。
    func stop(_ e: SVGXMLElement, _ detail: String) {
        report(.tooLarge, e.location, detail)
        stopped = true
    }

    /// 要素を 1 つ見るたびに数える。`use` の扇形（同じものを何度も参照する入れ子）で見る回数が膨らむので、
    /// `maxWork` を超えたら、描くものの数（`SVGDocument.maxNodes`）に届いていなくても止める。
    func visit(_ e: SVGXMLElement) -> Bool {
        if stopped { return false }
        work += 1
        if work > SVGContext.maxWork {
            stop(e, "work")
            return false
        }
        return true
    }

    /// 描くものを 1 つ数える。上限を超えたら `false`。
    func count(_ e: SVGXMLElement) -> Bool {
        nodeCount += 1
        if nodeCount > Doc.maxNodes {
            stop(e, "nodes")
            return false
        }
        return true
    }

    /// 線の区切りを `size` 個数える。上限を超えたら `false`。
    func countSegments(_ size: Int, _ e: SVGXMLElement) -> Bool {
        segmentCount += size
        if segmentCount > Doc.maxSegments {
            stop(e, "segments")
            return false
        }
        return true
    }

    /// 表示の属性 < `style` 要素の規則（詳細度・書いた順）< `style` 属性。
    func declarations(_ e: SVGXMLElement) -> [String: String] {
        if let cached = declarationCache[ObjectIdentifier(e)] { return cached }
        var out: [String: String] = [:]
        for key in e.attributeNames where SVGContext.properties.contains(key) {
            if let value = e.attributes[key] { out[key] = SVGValues.trim(value) }
        }
        if !rules.isEmpty {
            let own = SVGCSS.classList(e)
            for rule in rules where rule.selector.matches(e, ownClasses: own) {
                for (k, v) in rule.declarations { out[k] = v }
            }
        }
        if let style = e.attributes["style"] {
            for (k, v) in SVGCSS.declarations(style) { out[k] = v }
        }
        declarationCache[ObjectIdentifier(e)] = out
        return out
    }

    /// `%` の基準を `size` にして `block` を行い、元に戻す。
    func sized<T>(_ size: (Double, Double), _ block: () -> T) -> T {
        let outer = (vpW, vpH)
        (vpW, vpH) = size
        defer { (vpW, vpH) = outer }
        return block()
    }

    func diagonal() -> Double { SVGValues.diagonal(vpW, vpH) }

    /// 属性 `name` の長さ。読めなければ報告して `fallback`。
    func length(_ e: SVGXMLElement, _ name: String, _ base: Double, _ fallback: Double = 0) -> Double {
        guard let text = e.attributes[name] else { return fallback }
        if let v = SVGValues.length(text, percentBase: base) { return v }
        report(.invalidValue, e.location, name)
        return fallback
    }

    /// id の要素。
    func element(id: String) -> SVGXMLElement? { ids[Array(id.utf8)] }

    /// `#` で始まる参照の行き先。
    func target(_ href: String) -> SVGXMLElement? {
        let b = Array(href.utf8)
        guard b.first == UInt8(ascii: "#") else { return nil }
        return ids[Array(b.dropFirst())]
    }

    /// `href` の行き先。無ければ報告する。
    func reference(_ e: SVGXMLElement) -> SVGXMLElement? {
        guard let href = e.attributes["href"] ?? e.attributes["xlink:href"] else { return nil }
        let target = self.target(href)
        if target == nil { report(.brokenReference, e.location, href) }
        return target
    }

    /// `transform`。CSS の書き方（`style` の中）は、単位が `px`・`deg` のものを読み、読めなければ属性を使う。中心をずらす `transform-origin` は読まずに報告する。
    func transform(_ e: SVGXMLElement) -> Matrix {
        let decls = declarations(e)
        let css = decls["transform"].map {
            $0 == "none" ? "" : $0.replacingOccurrences(of: "px", with: "").replacingOccurrences(of: "deg", with: "")
        }
        for text in [css, e.attributes["transform"]].compactMap({ $0 }) {
            guard let m = SVGValues.transform(text) else {
                report(.invalidValue, e.location, "transform")
                continue
            }
            if !m.isIdentity && decls["transform-origin"] != nil { report(.unsupported, e.location, "transform-origin") }
            return m
        }
        return .identity
    }

    /// `viewBox`。無い・読めない・幅か高さが負のときは `nil`（後の 2 つは報告）。幅か高さが 0 なら、そのまま返す（呼び出し側が描かない）。
    func viewBox(_ e: SVGXMLElement) -> Rect? {
        guard let text = e.attributes["viewBox"] else { return nil }
        guard let box = SVGValues.viewBox(text), box.width >= 0, box.height >= 0 else {
            report(.invalidValue, e.location, "viewBox")
            return nil
        }
        if box.width == 0 || box.height == 0 { report(.invalidValue, e.location, "viewBox") }
        return box
    }
}

/// 要素の名前の組。
enum SVGElements {
    /// 描く要素。
    static let rendered: Set<String> = ["g", "a", "svg", "switch", "use", "path", "rect", "circle", "ellipse", "line", "polyline", "polygon"]
    static let shapes: Set<String> = ["path", "rect", "circle", "ellipse", "line", "polyline", "polygon"]
    /// 黙って描かない要素（参照されて使うもの・説明）。
    static let silent: Set<String> = [
        "defs", "title", "desc", "metadata", "style", "linearGradient", "radialGradient", "stop",
        "clipPath", "symbol", "mask", "pattern", "marker", "filter",
    ]

    /// 名前空間付きの名前（`sodipodi:namedview` など）か。バイトで見る（`:` のあとの結合文字で見落とさないように）。
    static func isNamespaced(_ name: String) -> Bool { name.utf8.contains(UInt8(ascii: ":")) }
}
