import Foundation

/// XML の木から `SVGDocument` を組み立てる。ここは要素の木（`g`・`svg`・`use`・`symbol`・図形）をたどる所。スタイルの継承は SVGStyle.swift、
/// 基本図形は SVGGeometry.swift、グラデーションは SVGPaints.swift、切り抜きは SVGClips.swift。Kotlin の `SvgBuilder` と同じ規則。
final class SVGBuilder {
    typealias Doc = SVGDocument
    typealias Matrix = SVGDocument.Matrix
    typealias Color = SVGDocument.Color
    typealias Issue = SVGDocument.Issue
    typealias Node = SVGDocument.Node
    typealias Rect = SVGDocument.Rect
    typealias Segment = SVGDocument.PathSegment

    private let root: SVGXMLElement
    private let context: SVGContext
    private var useStack: [SVGXMLElement] = []
    /// `use` が `svg` を直に指すとき、その `use`（大きさを上書きする）。中を読む前に消す。
    private var sizeOwner: SVGXMLElement?
    private var depth = 0

    /// 描くときの入れ子の深さの上限（要素の入れ子と `use` を合わせたもの）。
    private static let maxRenderDepth = 128

    /// 一番外の `width`・`height`。
    private enum Dimension {
        case absent
        case value(Double)
        case disabled
    }

    private init(root: SVGXMLElement, currentColor: Color) {
        self.root = root
        context = SVGContext(root: root, currentColor: currentColor)
    }

    static func parse(_ data: Data, currentColor: Color) -> Doc.ParseResult {
        if data.count > Doc.maxBytes {
            return Doc.ParseResult(document: nil, issues: [Issue(code: .tooLarge, location: "", detail: "bytes")])
        }
        let root: SVGXMLElement
        do {
            root = try SVGXML.parse(utf8(data))
        } catch let error as SVGXMLError {
            return Doc.ParseResult(document: nil, issues: [Issue(code: error.code, location: "", detail: error.detail)])
        } catch {
            return Doc.ParseResult(document: nil, issues: [Issue(code: .invalidXml, location: "", detail: "\(error)")])
        }
        if root.name != "svg" {
            return Doc.ParseResult(document: nil, issues: [Issue(code: .notSvg, location: root.location.description, detail: root.name)])
        }
        return SVGBuilder(root: root, currentColor: currentColor).build()
    }

    /// バイト列を UTF-8 のバイト列にする。UTF-8 の BOM は外し、UTF-16 の BOM があれば UTF-16 で読む。
    private static func utf8(_ data: Data) -> [UInt8] {
        let bytes = [UInt8](data)
        if bytes.starts(with: [0xEF, 0xBB, 0xBF]) { return Array(bytes.dropFirst(3)) }
        if bytes.starts(with: [0xFE, 0xFF]) || bytes.starts(with: [0xFF, 0xFE]) {
            let bigEndian = bytes[0] == 0xFE
            var units: [UInt16] = []
            var i = 2
            while i + 1 < bytes.count {
                let hi = UInt16(bytes[bigEndian ? i : i + 1])
                let lo = UInt16(bytes[bigEndian ? i + 1 : i])
                units.append(hi << 8 | lo)
                i += 2
            }
            return Array(String(decoding: units, as: UTF16.self).utf8)
        }
        return bytes
    }

    private func build() -> Doc.ParseResult {
        context.index()
        let viewBox = context.viewBox(root)
        // 幅か高さが 0 の viewBox は、描かない（SVG の決まり）。
        if let viewBox, viewBox.width == 0 || viewBox.height == 0 { return Doc.ParseResult(document: nil, issues: context.issues) }
        let w = dimension("width")
        let h = dimension("height")
        var wv: Double?
        var hv: Double?
        switch w {
        case .disabled: return Doc.ParseResult(document: nil, issues: context.issues)
        case let .value(v): wv = v
        case .absent: break
        }
        switch h {
        case .disabled: return Doc.ParseResult(document: nil, issues: context.issues)
        case let .value(v): hv = v
        case .absent: break
        }
        let width: Double
        let height: Double
        if let wv, let hv {
            width = wv
            height = hv
        } else if let viewBox, let wv {
            width = wv
            height = wv * viewBox.height / viewBox.width
        } else if let viewBox, let hv {
            width = hv * viewBox.width / viewBox.height
            height = hv
        } else if let viewBox {
            width = viewBox.width
            height = viewBox.height
        } else {
            width = wv ?? 300
            height = hv ?? 150
        }
        var ratio = Doc.AspectRatio(align: .xMidYMid, slice: false)
        if let text = root.attributes["preserveAspectRatio"] {
            if let r = SVGValues.aspectRatio(text) { ratio = r } else { context.report(.invalidValue, root.location, "preserveAspectRatio") }
        }
        context.setRootSize(viewBox?.width ?? width, viewBox?.height ?? height)

        let decls = context.declarations(root)
        var children: [Node] = []
        if decls["display"].map(SVGValues.trim) != "none" {
            let style = context.compute(context.defaultStyle(), decls, root)
            context.currentColor = style.color
            context.reportEffects(decls, root)
            let fit = viewBox.map { SVGValues.fit($0, ratio, width, height) } ?? .identity
            children = wrap(rootTransform(fit, width, height), context.opacity(decls, root), decls, root, self.children(root, style))
        }
        let doc = Doc(width: width, height: height, viewBox: viewBox, preserveAspectRatio: ratio, children: children)
        return Doc.ParseResult(document: doc, issues: context.issues)
    }

    /// 一番外の `transform`。画像の真ん中を中心に、`viewBox` を合わせた後（`fit`）の座標で効く（ブラウザと同じ）。
    private func rootTransform(_ fit: Matrix, _ width: Double, _ height: Double) -> Matrix {
        let m = context.transform(root)
        if m.isIdentity { return m }
        let back = Matrix(a: 1 / fit.a, b: 0, c: 0, d: 1 / fit.d, e: -fit.e / fit.a, f: -fit.f / fit.d)
        let centered = SVGValues.translate(width / 2, height / 2) * m * SVGValues.translate(-width / 2, -height / 2)
        let out = back * centered * fit
        // 数が大きすぎて決まらなければ、変換は無いものとする。
        return [out.a, out.b, out.c, out.d, out.e, out.f].allSatisfy(\.isFinite) ? out : .identity
    }

    /// 一番外の `width`・`height`。無い・`auto`・`%` は `absent`、0 以下は `disabled`（描かない）。
    private func dimension(_ name: String) -> Dimension {
        guard let raw = root.attributes[name] else { return .absent }
        let text = SVGValues.trim(raw)
        if text == "auto" || text.utf8.last == UInt8(ascii: "%") { return .absent }
        guard let value = SVGValues.length(text, percentBase: 0) else {
            context.report(.invalidValue, root.location, name)
            return .absent
        }
        if value <= 0 {
            context.report(.invalidValue, root.location, name)
            return .disabled
        }
        return .value(value)
    }

    private func children(_ e: SVGXMLElement, _ style: SVGStyle) -> [Node] {
        e.children.flatMap { element($0, style) }
    }

    private func element(_ e: SVGXMLElement, _ parent: SVGStyle) -> [Node] {
        if context.stopped { return [] }
        let name = e.name
        if SVGElements.isNamespaced(name) || SVGElements.silent.contains(name) { return [] }
        if !SVGElements.rendered.contains(name) {
            context.report(.unsupported, e.location, name)
            return []
        }
        if !context.visit(e) { return [] }
        if depth >= SVGBuilder.maxRenderDepth {
            // 入れ子の深さ（64）と use の深さ（16）を合わせると深くなりうるので、合わせた深さにも上限を置く。
            context.stop(e, "depth")
            return []
        }
        depth += 1
        defer { depth -= 1 }
        return render(e, parent)
    }

    private func render(_ e: SVGXMLElement, _ parent: SVGStyle) -> [Node] {
        let name = e.name
        let decls = context.declarations(e)
        if decls["display"].map(SVGValues.trim) == "none" { return [] }
        let style = context.compute(parent, decls, e)
        context.reportEffects(decls, e)
        let transform = context.transform(e)
        let opacity = context.opacity(decls, e)
        if opacity <= 0 { return [] }
        switch name {
        case "g", "a":
            return wrap(transform, opacity, decls, e, children(e, style))
        case "switch":
            // 描く対象になりうる最初の子（title・desc などの説明、名前空間付き、foreignObject、requiredExtensions 付きは選ばない）。
            let chosen = e.children.first { c in
                !SVGElements.isNamespaced(c.name) && !SVGElements.silent.contains(c.name) && c.name != "foreignObject"
                    && c.attributes["requiredExtensions"] == nil
            }
            return wrap(transform, opacity, decls, e, chosen.map { element($0, style) } ?? [])
        case "svg":
            return nested(e, style, transform, opacity, decls)
        case "use":
            return use(e, style, transform, opacity, decls)
        default:
            return shape(e, style, transform, opacity, decls)
        }
    }

    /// 中身を、変換・不透明度・切り抜き（`clip-path` と、入れ子の `svg` の枠 `frame`）があるときだけ `Group` に包む。
    private func wrap(
        _ transform: Matrix, _ opacity: Double, _ decls: [String: String], _ e: SVGXMLElement, _ children: [Node], frame: [Segment] = []
    ) -> [Node] {
        if children.isEmpty { return [] }
        var children = children
        var clip = context.clip(decls, e) { Rect.around(children) }
        if let clip, clip.paths.isEmpty { return [] }
        if !frame.isEmpty {
            // `clip-path` もあれば、中身を先に `clip-path` で切ってから枠で切る。
            if let own = clip {
                if !context.count(e) { return [] }
                children = [.group(Doc.Group(transform: .identity, opacity: 1, clip: own, children: children))]
            }
            clip = Doc.Clip(paths: [Doc.ClipPath(path: frame, transform: .identity, rule: .nonZero)])
        }
        if transform.isIdentity && opacity >= 1 && clip == nil { return children }
        if !context.count(e) { return [] }
        return [.group(Doc.Group(transform: transform, opacity: opacity, clip: clip, children: children))]
    }

    private func nested(_ e: SVGXMLElement, _ style: SVGStyle, _ transform: Matrix, _ opacity: Double, _ decls: [String: String]) -> [Node] {
        let x = context.length(e, "x", context.vpW)
        let y = context.length(e, "y", context.vpH)
        let size = sizeOwner ?? e
        sizeOwner = nil
        return viewport(e, size, style, transform * SVGValues.translate(x, y), opacity, decls)
    }

    /// 入れ子の `svg`・`symbol`。大きさは `size`（`symbol` と、`use` が大きさを書いたときは `use`）が決め、`%` は中の大きさから計算し、枠で切る。
    private func viewport(
        _ e: SVGXMLElement, _ size: SVGXMLElement, _ style: SVGStyle, _ transform: Matrix, _ opacity: Double, _ decls: [String: String]
    ) -> [Node] {
        let w = context.length(size.attributes["width"] != nil ? size : e, "width", context.vpW, context.vpW)
        let h = context.length(size.attributes["height"] != nil ? size : e, "height", context.vpH, context.vpH)
        if w <= 0 || h <= 0 { return [] }
        let box = context.viewBox(e)
        if let box, box.width == 0 || box.height == 0 { return [] }
        let fit = box.map { SVGValues.fit($0, aspectRatio(e), w, h) } ?? .identity
        let kids = context.sized((box?.width ?? w, box?.height ?? h)) { children(e, style) }
        let frame = [-fit.e / fit.a, -fit.f / fit.d, w / fit.a, h / fit.d]
        // 数が大きすぎて枠が決まらなければ切らない。
        let clips = decls["overflow"] != "visible" && decls["overflow"] != "auto" && frame.allSatisfy(\.isFinite)
        let path = clips ? SVGPathData.rect(frame[0], frame[1], frame[2], frame[3], 0, 0) : []
        return wrap(transform * fit, opacity, decls, e, kids, frame: path)
    }

    private func aspectRatio(_ e: SVGXMLElement) -> Doc.AspectRatio {
        e.attributes["preserveAspectRatio"].flatMap(SVGValues.aspectRatio) ?? Doc.AspectRatio(align: .xMidYMid, slice: false)
    }

    private func use(_ e: SVGXMLElement, _ style: SVGStyle, _ transform: Matrix, _ opacity: Double, _ decls: [String: String]) -> [Node] {
        guard let target = context.reference(e) else { return [] }
        if useStack.contains(where: { $0 === target }) || useStack.count >= SVGContext.maxUseDepth || isAncestor(target, e) {
            context.report(.invalidValue, e.location, "use")
            return []
        }
        let x = context.length(e, "x", context.vpW)
        let y = context.length(e, "y", context.vpH)
        useStack.append(target)
        if target.name == "svg" { sizeOwner = e }
        let inner = target.name == "symbol" ? symbol(target, e, style) : element(target, style)
        sizeOwner = nil
        useStack.removeLast()
        return wrap(transform * SVGValues.translate(x, y), opacity, decls, e, inner)
    }

    /// `target` が `e` 自身か、その祖先（自分を含むものを `use` すると無限に続く）。
    private func isAncestor(_ target: SVGXMLElement, _ e: SVGXMLElement) -> Bool {
        e.location.isWithin(target.location)
    }

    private func symbol(_ target: SVGXMLElement, _ use: SVGXMLElement, _ style: SVGStyle) -> [Node] {
        let decls = context.declarations(target)
        if decls["display"].map(SVGValues.trim) == "none" { return [] }
        let own = context.compute(style, decls, target)
        return viewport(target, use, own, .identity, context.opacity(decls, target), decls)
    }

    private func shape(_ e: SVGXMLElement, _ style: SVGStyle, _ transform: Matrix, _ opacity: Double, _ decls: [String: String]) -> [Node] {
        guard let path = context.geometry(e) else { return [] }
        if !style.visible { return [] }
        var cachedBox: Rect??
        let box: () -> Rect? = {
            if let cached = cachedBox { return cached }
            let b = SVGPathData.bounds(path)
            cachedBox = .some(b)
            return b
        }
        var fill: Doc.Fill?
        if e.name != "line" && style.fillOpacity > 0, let p = context.resolve(style.fill, style, e, box) {
            fill = Doc.Fill(paint: p, opacity: style.fillOpacity, rule: style.fillRule)
        }
        var stroke: Doc.Stroke?
        if style.strokeWidth > 0 && style.strokeOpacity > 0, let p = context.resolve(style.stroke, style, e, box) {
            stroke = Doc.Stroke(
                paint: p, opacity: style.strokeOpacity, width: style.strokeWidth, cap: style.cap, join: style.join,
                miterLimit: style.miterLimit, dashes: style.dashes, dashOffset: style.dashOffset
            )
        }
        if fill == nil && stroke == nil { return [] }
        let clip = context.clip(decls, e, box)
        if let clip, clip.paths.isEmpty { return [] }
        if !context.count(e) { return [] }
        return [.shape(Doc.Shape(path: path, transform: transform, fill: fill, stroke: stroke, opacity: opacity, clip: clip))]
    }
}
