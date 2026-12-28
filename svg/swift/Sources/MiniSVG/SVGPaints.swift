import Foundation

extension SVGContext {
    /// 塗りの指定を解く。グラデーションの大きさは `bounds`（塗る形の外接の四角）に合わせる。
    func resolve(_ value: SVGPaintValue, _ style: SVGStyle, _ e: SVGXMLElement, _ bounds: () -> Rect?) -> Doc.Paint? {
        switch value {
        case .none: return nil
        case .current: return .solid(style.color)
        case let .solid(color): return .solid(color)
        case let .url(id, fallback):
            let found = element(id: id)
            if let target = found, target.name == "linearGradient" || target.name == "radialGradient" {
                return sized(rootSize) { gradient(target, bounds) }
            }
            if found?.name == "pattern" {
                report(.unsupported, e.location, "pattern")
            } else {
                report(.brokenReference, e.location, "url(#\(id))")
            }
            return fallback.flatMap { resolve($0, style, e, bounds) }
        }
    }

    /// グラデーション。書いていない属性は `href` の先から引く。
    private func gradient(_ target: SVGXMLElement, _ bounds: () -> Rect?) -> Doc.Paint? {
        var chain = [target]
        var current = target
        while chain.count < SVGContext.maxUseDepth {
            guard let href = current.attributes["href"] ?? current.attributes["xlink:href"],
                  let next = self.target(href) else { break }
            if chain.contains(where: { $0 === next }) || (next.name != "linearGradient" && next.name != "radialGradient") { break }
            chain.append(next)
            current = next
        }
        func attr(_ name: String) -> String? {
            for g in chain { if let v = g.attributes[name] { return v } }
            return nil
        }

        let stopOwner = chain.first { g in g.children.contains { $0.name == "stop" } }
        let stops = stopOwner.map(gradientStops) ?? []
        guard let first = stops.first, let lastStop = stops.last else { return nil }
        if stops.count == 1 { return .solid(first.color) }

        let userSpace = attr("gradientUnits") == "userSpaceOnUse"
        var gradientTransform = Matrix.identity
        if let text = attr("gradientTransform") {
            if let m = SVGValues.transform(text) { gradientTransform = m } else { report(.invalidValue, target.location, "gradientTransform") }
        }
        let spread = attr("spreadMethod").flatMap(Doc.Spread.init(rawValue:)) ?? .pad

        func coord(_ name: String, _ fallback: String, _ base: Double) -> Double {
            func read(_ text: String) -> Double? {
                userSpace ? SVGValues.length(text, percentBase: base) : SVGValues.numberOrPercent(text)
            }
            guard let text = attr(name) else { return read(fallback) ?? 0 }
            if let v = read(text) { return v }
            report(.invalidValue, target.location, name)
            return read(fallback) ?? 0
        }

        let matrix: Matrix
        if userSpace {
            matrix = gradientTransform
        } else {
            guard let box = bounds(), box.width > 0, box.height > 0 else { return nil }
            matrix = Matrix(a: box.width, b: 0, c: 0, d: box.height, e: box.x, f: box.y) * gradientTransform
        }
        if target.name == "linearGradient" {
            return .linearGradient(Doc.LinearGradient(
                x1: coord("x1", "0%", vpW), y1: coord("y1", "0%", vpH),
                x2: coord("x2", "100%", vpW), y2: coord("y2", "0%", vpH),
                stops: stops, spread: spread, transform: matrix
            ))
        }
        let cx = coord("cx", "50%", vpW)
        let cy = coord("cy", "50%", vpH)
        let r = coord("r", "50%", diagonal())
        if r < 0 {
            report(.invalidValue, target.location, "r")
            return nil
        }
        if r == 0 { return .solid(lastStop.color) }
        let fx = attr("fx") != nil ? coord("fx", "50%", vpW) : cx
        let fy = attr("fy") != nil ? coord("fy", "50%", vpH) : cy
        return .radialGradient(Doc.RadialGradient(
            cx: cx, cy: cy, r: r, fx: fx, fy: fy, fr: max(0, coord("fr", "0%", diagonal())),
            stops: stops, spread: spread, transform: matrix
        ))
    }

    /// 色の並び（`stop`）。位置は 0〜1 に収め、前の色より戻らないようにする。
    private func gradientStops(_ owner: SVGXMLElement) -> [Doc.GradientStop] {
        var stops: [Doc.GradientStop] = []
        for stop in owner.children where stop.name == "stop" {
            let decls = declarations(stop)
            var offset = 0.0
            if let text = stop.attributes["offset"] {
                if let v = SVGValues.numberOrPercent(text) { offset = v } else { report(.invalidValue, stop.location, "offset") }
            }
            offset = min(max(offset, 0), 1)
            if let last = stops.last, offset < last.offset { offset = last.offset }
            var color = Color(red: 0, green: 0, blue: 0)
            if let text = decls["stop-color"] {
                if text.asciiLowercased == "currentcolor" {
                    color = currentColor
                } else if let c = SVGValues.color(text) {
                    color = c
                } else {
                    report(.invalidValue, stop.location, "stop-color")
                }
            }
            let stopOpacity = decls["stop-opacity"].flatMap(opacityValue) ?? 1
            let alpha = SVGValues.channel(Double(color.alpha) * stopOpacity)
            stops.append(Doc.GradientStop(offset: offset, color: Color(red: color.red, green: color.green, blue: color.blue, alpha: alpha)))
        }
        return stops
    }
}
