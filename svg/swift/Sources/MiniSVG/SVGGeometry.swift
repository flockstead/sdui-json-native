import Foundation

extension SVGContext {
    /// 基本図形とパスの形。描かない大きさなら `nil`。
    func geometry(_ e: SVGXMLElement) -> [Segment]? {
        let path: [Segment]
        switch e.name {
        case "path":
            guard let d = e.attributes["d"] else { return nil }
            let result = SVGPathData.parse(d)
            if !result.ok { report(.invalidValue, e.location, "d") }
            path = result.segments
        case "rect":
            let x = length(e, "x", vpW)
            let y = length(e, "y", vpH)
            let w = length(e, "width", vpW)
            let h = length(e, "height", vpH)
            if w < 0 { report(.invalidValue, e.location, "width") }
            if h < 0 { report(.invalidValue, e.location, "height") }
            if w <= 0 || h <= 0 { return nil }
            var rx = radius(e, "rx", vpW)
            var ry = radius(e, "ry", vpH)
            if rx == nil { rx = ry ?? 0 }
            if ry == nil { ry = rx }
            path = SVGPathData.rect(x, y, w, h, rx ?? 0, ry ?? 0)
        case "circle":
            let r = length(e, "r", diagonal())
            if r < 0 { report(.invalidValue, e.location, "r") }
            if r <= 0 { return nil }
            path = SVGPathData.ellipse(length(e, "cx", vpW), length(e, "cy", vpH), r, r)
        case "ellipse":
            var rx = radius(e, "rx", vpW)
            var ry = radius(e, "ry", vpH)
            if rx == nil { rx = ry }
            if ry == nil { ry = rx }
            guard let rx, let ry, rx > 0, ry > 0 else { return nil }
            path = SVGPathData.ellipse(length(e, "cx", vpW), length(e, "cy", vpH), rx, ry)
        case "line":
            let x1 = length(e, "x1", vpW)
            let y1 = length(e, "y1", vpH)
            let x2 = length(e, "x2", vpW)
            let y2 = length(e, "y2", vpH)
            path = [.move(x: x1, y: y1), .line(x: x2, y: y2)]
        case "polyline", "polygon":
            let (numbers, ok) = SVGValues.numbers(e.attributes["points"] ?? "")
            if !ok || numbers.count % 2 == 1 { report(.invalidValue, e.location, "points") }
            path = SVGPathData.poly(numbers, close: e.name == "polygon")
        default:
            return nil
        }
        return !path.isEmpty && countSegments(path.count, e) ? path : nil
    }

    /// `rx`・`ry`。無い・`auto`・負の値は `nil`（もう片方に合わせる）。
    private func radius(_ e: SVGXMLElement, _ name: String, _ base: Double) -> Double? {
        guard let text = e.attributes[name] else { return nil }
        if SVGValues.trim(text) == "auto" { return nil }
        guard let value = SVGValues.length(text, percentBase: base), value >= 0 else {
            report(.invalidValue, e.location, name)
            return nil
        }
        return value
    }
}

extension SVGDocument.Rect {
    /// 並んだものの外接の四角。
    static func around(_ nodes: [SVGDocument.Node]) -> SVGDocument.Rect? {
        var out: SVGDocument.Rect?
        for node in nodes {
            let r: SVGDocument.Rect?
            switch node {
            case let .shape(shape): r = SVGPathData.bounds(shape.path).map { $0.transformed(by: shape.transform) }
            case let .group(group): r = around(group.children).map { $0.transformed(by: group.transform) }
            }
            guard let r else { continue }
            out = out.map { $0.union(r) } ?? r
        }
        return out
    }

    private func transformed(by m: SVGDocument.Matrix) -> SVGDocument.Rect {
        let corners = [(x, y), (x + width, y), (x, y + height), (x + width, y + height)]
        let xs = corners.map { m.a * $0.0 + m.c * $0.1 + m.e }
        let ys = corners.map { m.b * $0.0 + m.d * $0.1 + m.f }
        let minX = xs.min() ?? 0, minY = ys.min() ?? 0
        return SVGDocument.Rect(x: minX, y: minY, width: (xs.max() ?? 0) - minX, height: (ys.max() ?? 0) - minY)
    }

    private func union(_ b: SVGDocument.Rect) -> SVGDocument.Rect {
        let minX = Swift.min(x, b.x), minY = Swift.min(y, b.y)
        return SVGDocument.Rect(x: minX, y: minY, width: Swift.max(x + width, b.x + b.width) - minX, height: Swift.max(y + height, b.y + b.height) - minY)
    }
}
