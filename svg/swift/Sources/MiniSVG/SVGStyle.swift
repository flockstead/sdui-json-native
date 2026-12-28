import Foundation

/// 継承するスタイル。
struct SVGStyle {
    var fill: SVGPaintValue
    var fillOpacity: Double
    var fillRule: SVGDocument.FillRule
    var stroke: SVGPaintValue
    var strokeWidth: Double
    var strokeOpacity: Double
    var cap: SVGDocument.LineCap
    var join: SVGDocument.LineJoin
    var miterLimit: Double
    var dashes: [Double]
    var dashOffset: Double
    var color: SVGDocument.Color
    var visible: Bool
    var clipRule: SVGDocument.FillRule
}

/// 塗りの指定（まだ解いていないもの）。
indirect enum SVGPaintValue {
    case none
    case current
    case solid(SVGDocument.Color)
    case url(String, fallback: SVGPaintValue?)
}

extension SVGContext {
    /// 継承するスタイルの初めの値。
    func defaultStyle() -> SVGStyle {
        SVGStyle(
            fill: .solid(Color(red: 0, green: 0, blue: 0)), fillOpacity: 1, fillRule: .nonZero,
            stroke: .none, strokeWidth: 1, strokeOpacity: 1, cap: .butt, join: .miter, miterLimit: 4,
            dashes: [], dashOffset: 0, color: currentColor, visible: true, clipRule: .nonZero
        )
    }

    /// 親のスタイルに、`e` の宣言を重ねる。読めない値は報告して、親の値のままにする。
    func compute(_ parent: SVGStyle, _ decls: [String: String], _ e: SVGXMLElement) -> SVGStyle {
        var s = parent
        func read<T>(_ name: String, _ parse: (String) -> T?) -> T? {
            guard let value = decls[name], value != "inherit" else { return nil }
            if let v = parse(value) { return v }
            report(.invalidValue, e.location, name)
            return nil
        }
        if let v = read("color", { $0.asciiLowercased == "currentcolor" ? parent.color : SVGValues.color($0) }) { s.color = v }
        if let v = read("fill", paint) { s.fill = v }
        if let v = read("stroke", paint) { s.stroke = v }
        if let v = read("fill-opacity", opacityValue) { s.fillOpacity = v }
        if let v = read("stroke-opacity", opacityValue) { s.strokeOpacity = v }
        if let v = read("fill-rule", { Doc.FillRule(rawValue: $0) }) { s.fillRule = v }
        if let v = read("clip-rule", { Doc.FillRule(rawValue: $0) }) { s.clipRule = v }
        if let v = read("stroke-width", { text -> Double? in
            guard let w = SVGValues.length(text, percentBase: self.diagonal()), w >= 0 else { return nil }
            return w
        }) { s.strokeWidth = v }
        if let v = read("stroke-linecap", { Doc.LineCap(rawValue: $0) }) { s.cap = v }
        if let v = read("stroke-linejoin", { text -> Doc.LineJoin? in
            text == "miter-clip" || text == "arcs" ? .miter : Doc.LineJoin(rawValue: text)
        }) { s.join = v }
        if let v = read("stroke-miterlimit", { text -> Double? in
            guard let n = SVGValues.plainNumber(text), n >= 1 else { return nil }
            return n
        }) { s.miterLimit = v }
        if let v = read("stroke-dasharray", dashes) { s.dashes = v }
        if let v = read("stroke-dashoffset", { SVGValues.length($0, percentBase: self.diagonal()) }) { s.dashOffset = v }
        if let v = read("visibility", { text -> Bool? in
            switch text {
            case "visible": return true
            case "hidden", "collapse": return false
            default: return nil
            }
        }) { s.visible = v }
        return s
    }

    func opacityValue(_ text: String) -> Double? {
        SVGValues.numberOrPercent(text).map { min(max($0, 0), 1) }
    }

    private func dashes(_ text: String) -> [Double]? {
        if text == "none" { return [] }
        let parts = SVGValues.words(SVGXML.string(text.utf8.map { $0 == UInt8(ascii: ",") ? UInt8(ascii: " ") : $0 }))
        if parts.isEmpty { return nil }
        var values: [Double] = []
        for part in parts {
            guard let v = SVGValues.length(part, percentBase: diagonal()), v >= 0 else { return nil }
            values.append(v)
        }
        if values.allSatisfy({ $0 == 0 }) { return [] }
        return values.count % 2 == 1 ? values + values : values
    }

    private func paint(_ text: String) -> SVGPaintValue? {
        let t = SVGValues.trim(text)
        if t == "none" { return SVGPaintValue.none }
        if t.asciiLowercased == "currentcolor" { return .current }
        let b = Array(t.utf8)
        if b.starts(with: Array("url(".utf8)) {
            guard let close = b.firstIndex(of: UInt8(ascii: ")")) else { return nil }
            let inner = trimQuotes(SVGValues.trim(SVGXML.string(b[4..<close])))
            let rest = SVGValues.trim(SVGXML.string(b[(close + 1)...]))
            var fallback: SVGPaintValue?
            if !rest.isEmpty {
                guard let f = paint(rest) else { return nil }
                if case .url = f { return nil }
                fallback = f
            }
            let ib = Array(inner.utf8)
            return .url(ib.first == UInt8(ascii: "#") ? SVGXML.string(ib.dropFirst()) : inner, fallback: fallback)
        }
        return SVGValues.color(t).map { .solid($0) }
    }

    /// 前後の引用符を外す。
    func trimQuotes(_ s: String) -> String {
        var t = Array(s.utf8)[...]
        func isQuote(_ c: UInt8) -> Bool { c == UInt8(ascii: "\"") || c == UInt8(ascii: "'") }
        while let f = t.first, isQuote(f) { t = t.dropFirst() }
        while let l = t.last, isQuote(l) { t = t.dropLast() }
        return SVGXML.string(t)
    }

    /// 継承しない `opacity`。
    func opacity(_ decls: [String: String], _ e: SVGXMLElement) -> Double {
        guard let text = decls["opacity"] else { return 1 }
        if let v = opacityValue(text) { return v }
        report(.invalidValue, e.location, "opacity")
        return 1
    }

    /// 描かない効果（マスク・フィルタ・マーカー・色の重ね方）を報告する。中身はそのまま描く。
    func reportEffects(_ decls: [String: String], _ e: SVGXMLElement) {
        for name in ["mask", "filter", "marker", "marker-start", "marker-mid", "marker-end"] {
            guard let value = decls[name], value != "none" else { continue }
            report(.unsupported, e.location, String(name.split(separator: "-").first ?? Substring(name)))
        }
        if decls["mix-blend-mode"] ?? "normal" != "normal" { report(.unsupported, e.location, "mix-blend-mode") }
    }
}
