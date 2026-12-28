package io.github.flockstead.minisvg

import io.github.flockstead.minisvg.SvgDocument.Group
import io.github.flockstead.minisvg.SvgDocument.Issue
import io.github.flockstead.minisvg.SvgDocument.Matrix
import io.github.flockstead.minisvg.SvgDocument.Node
import io.github.flockstead.minisvg.SvgDocument.PathSegment
import io.github.flockstead.minisvg.SvgDocument.Rect
import io.github.flockstead.minisvg.SvgDocument.Shape

/** 基本図形とパスの形。描かない大きさなら `null`。 */
internal fun SvgContext.geometry(e: SvgXmlElement): List<PathSegment>? {
    val path = when (e.name) {
        "path" -> {
            val d = e.attributes["d"] ?: return null
            val result = SvgPathData.parse(d)
            if (!result.ok) report(Issue.Code.INVALID_VALUE, e.location, "d")
            result.segments
        }
        "rect" -> {
            val x = length(e, "x", vpW)
            val y = length(e, "y", vpH)
            val w = length(e, "width", vpW)
            val h = length(e, "height", vpH)
            if (w < 0) report(Issue.Code.INVALID_VALUE, e.location, "width")
            if (h < 0) report(Issue.Code.INVALID_VALUE, e.location, "height")
            if (w <= 0 || h <= 0) return null
            var rx = radius(e, "rx", vpW)
            var ry = radius(e, "ry", vpH)
            if (rx == null) rx = ry ?: 0.0
            if (ry == null) ry = rx
            SvgPathData.rect(x, y, w, h, rx, ry)
        }
        "circle" -> {
            val r = length(e, "r", diagonal())
            if (r < 0) report(Issue.Code.INVALID_VALUE, e.location, "r")
            if (r <= 0) return null
            SvgPathData.ellipse(length(e, "cx", vpW), length(e, "cy", vpH), r, r)
        }
        "ellipse" -> {
            var rx = radius(e, "rx", vpW)
            var ry = radius(e, "ry", vpH)
            if (rx == null) rx = ry
            if (ry == null) ry = rx
            if (rx == null || ry == null || rx <= 0 || ry <= 0) return null
            SvgPathData.ellipse(length(e, "cx", vpW), length(e, "cy", vpH), rx, ry)
        }
        "line" -> listOf(
            PathSegment.MoveTo(length(e, "x1", vpW), length(e, "y1", vpH)),
            PathSegment.LineTo(length(e, "x2", vpW), length(e, "y2", vpH)),
        )
        "polyline", "polygon" -> {
            val (numbers, ok) = SvgValues.numbers(e.attributes["points"] ?: "")
            if (!ok || numbers.size % 2 == 1) report(Issue.Code.INVALID_VALUE, e.location, "points")
            SvgPathData.poly(numbers, e.name == "polygon")
        }
        else -> return null
    }
    return path.takeIf { it.isNotEmpty() && countSegments(it.size, e) }
}

/** `rx`・`ry`。無い・`auto`・負の値は `null`（もう片方に合わせる）。 */
private fun SvgContext.radius(
    e: SvgXmlElement,
    name: String,
    base: Double,
): Double? {
    val text = e.attributes[name] ?: return null
    if (text.svgTrim() == "auto") return null
    val value = SvgValues.length(text, base)
    if (value == null || value < 0) {
        report(Issue.Code.INVALID_VALUE, e.location, name)
        return null
    }
    return value
}

/** 並んだものの外接の四角。 */
internal fun bounds(nodes: List<Node>): Rect? {
    var out: Rect? = null
    for (node in nodes) {
        val r = when (node) {
            is Shape -> SvgPathData.bounds(node.path)?.let { transformRect(it, node.transform) }
            is Group -> bounds(node.children)?.let { transformRect(it, node.transform) }
        } ?: continue
        out = out?.let { union(it, r) } ?: r
    }
    return out
}

private fun transformRect(
    r: Rect,
    m: Matrix,
): Rect {
    val xs = DoubleArray(4)
    val ys = DoubleArray(4)
    val corners = listOf(r.x to r.y, r.x + r.width to r.y, r.x to r.y + r.height, r.x + r.width to r.y + r.height)
    for ((k, p) in corners.withIndex()) {
        xs[k] = m.a * p.first + m.c * p.second + m.e
        ys[k] = m.b * p.first + m.d * p.second + m.f
    }
    val minX = xs.min()
    val minY = ys.min()
    return Rect(minX, minY, xs.max() - minX, ys.max() - minY)
}

private fun union(
    a: Rect,
    b: Rect,
): Rect {
    val minX = minOf(a.x, b.x)
    val minY = minOf(a.y, b.y)
    return Rect(minX, minY, maxOf(a.x + a.width, b.x + b.width) - minX, maxOf(a.y + a.height, b.y + b.height) - minY)
}
