package io.github.flockstead.minisvg

import io.github.flockstead.minisvg.SvgDocument.Clip
import io.github.flockstead.minisvg.SvgDocument.ClipPath
import io.github.flockstead.minisvg.SvgDocument.Issue
import io.github.flockstead.minisvg.SvgDocument.Matrix
import io.github.flockstead.minisvg.SvgDocument.Rect

/** `clip-path`。指定が無い・読めない・行き先が無いときは `null`（切り抜かない）。中身が空の [Clip] は何も描かない。 */
internal fun SvgContext.clip(
    decls: Map<String, String>,
    e: SvgXmlElement,
    bounds: () -> Rect?,
): Clip? {
    val text = decls["clip-path"]?.svgTrim() ?: return null
    if (text == "none") return null
    if (!text.startsWith("url(") || !text.endsWith(")")) {
        report(Issue.Code.UNSUPPORTED, e.location, "clip-path")
        return null
    }
    val inner = text.substring(4, text.length - 1).svgTrim().trim('"', '\'')
    val target = target(inner)
    if (target == null || target.name != "clipPath") {
        report(Issue.Code.BROKEN_REFERENCE, e.location, "url($inner)")
        return null
    }
    if (declarations(target)["clip-path"].let { it != null && it != "none" }) {
        report(Issue.Code.UNSUPPORTED, target.location, "clip-path")
    }
    var base = transform(target)
    if (target.attributes["clipPathUnits"] == "objectBoundingBox") {
        val box = bounds() ?: return Clip(emptyList())
        base = Matrix(box.width, 0.0, 0.0, box.height, box.x, box.y) * base
    }
    val style = compute(defaultStyle(), declarations(target), target)
    return Clip(sized(rootSize) { target.children.flatMap { clipChild(it, style, base) } })
}

private fun SvgContext.clipChild(
    e: SvgXmlElement,
    parent: SvgStyle,
    base: Matrix,
): List<ClipPath> {
    if (stopped || e.name.contains(':') || e.name in SvgElements.SILENT) return emptyList()
    if (!visit(e)) return emptyList()
    val decls = declarations(e)
    if (decls["display"]?.svgTrim() == "none") return emptyList()
    val style = compute(parent, decls, e)
    val m = base * transform(e)
    return when (e.name) {
        "path", "rect", "circle", "ellipse", "line", "polyline", "polygon" -> {
            if (!style.visible) return emptyList()
            val path = geometry(e) ?: return emptyList()
            listOf(ClipPath(path, m, style.clipRule))
        }
        "use" -> {
            val target = reference(e) ?: return emptyList()
            if (target.name !in SvgElements.SHAPES) {
                report(Issue.Code.UNSUPPORTED, e.location, "clipPath use")
                return emptyList()
            }
            val translated = m * SvgValues.translate(length(e, "x", vpW), length(e, "y", vpH))
            clipChild(target, style, translated)
        }
        else -> {
            report(Issue.Code.UNSUPPORTED, e.location, e.name)
            emptyList()
        }
    }
}
