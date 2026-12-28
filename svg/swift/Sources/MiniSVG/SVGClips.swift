import Foundation

extension SVGContext {
    /// `clip-path`。指定が無い・読めない・行き先が無いときは `nil`（切り抜かない）。中身が空の `Clip` は何も描かない。
    func clip(_ decls: [String: String], _ e: SVGXMLElement, _ bounds: () -> Rect?) -> Doc.Clip? {
        guard let raw = decls["clip-path"] else { return nil }
        let text = SVGValues.trim(raw)
        if text == "none" { return nil }
        let b = Array(text.utf8)
        guard b.starts(with: Array("url(".utf8)), b.last == UInt8(ascii: ")") else {
            report(.unsupported, e.location, "clip-path")
            return nil
        }
        let inner = trimQuotes(SVGValues.trim(SVGXML.string(b[4..<(b.count - 1)])))
        let target = self.target(inner)
        guard let target, target.name == "clipPath" else {
            report(.brokenReference, e.location, "url(\(inner))")
            return nil
        }
        if let nested = declarations(target)["clip-path"], nested != "none" {
            report(.unsupported, target.location, "clip-path")
        }
        var base = transform(target)
        if target.attributes["clipPathUnits"] == "objectBoundingBox" {
            guard let box = bounds() else { return Doc.Clip(paths: []) }
            base = Matrix(a: box.width, b: 0, c: 0, d: box.height, e: box.x, f: box.y) * base
        }
        let style = compute(defaultStyle(), declarations(target), target)
        return Doc.Clip(paths: sized(rootSize) { target.children.flatMap { clipChild($0, style, base) } })
    }

    private func clipChild(_ e: SVGXMLElement, _ parent: SVGStyle, _ base: Matrix) -> [Doc.ClipPath] {
        if stopped || SVGElements.isNamespaced(e.name) || SVGElements.silent.contains(e.name) { return [] }
        if !visit(e) { return [] }
        let decls = declarations(e)
        if decls["display"].map(SVGValues.trim) == "none" { return [] }
        let style = compute(parent, decls, e)
        let m = base * transform(e)
        switch e.name {
        case "path", "rect", "circle", "ellipse", "line", "polyline", "polygon":
            if !style.visible { return [] }
            guard let path = geometry(e) else { return [] }
            return [Doc.ClipPath(path: path, transform: m, rule: style.clipRule)]
        case "use":
            guard let target = reference(e) else { return [] }
            guard SVGElements.shapes.contains(target.name) else {
                report(.unsupported, e.location, "clipPath use")
                return []
            }
            let translated = m * SVGValues.translate(length(e, "x", vpW), length(e, "y", vpH))
            return clipChild(target, style, translated)
        default:
            report(.unsupported, e.location, e.name)
            return []
        }
    }
}
