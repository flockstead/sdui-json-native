package io.github.flockstead.minisvg

import io.github.flockstead.minisvg.SvgDocument.Color
import io.github.flockstead.minisvg.SvgDocument.GradientStop
import io.github.flockstead.minisvg.SvgDocument.Issue
import io.github.flockstead.minisvg.SvgDocument.Matrix
import io.github.flockstead.minisvg.SvgDocument.Paint
import io.github.flockstead.minisvg.SvgDocument.Rect
import io.github.flockstead.minisvg.SvgDocument.Spread

/** 塗りの指定を解く。グラデーションの大きさは [bounds]（塗る形の外接の四角）に合わせる。 */
internal fun SvgContext.resolve(
    value: SvgPaintValue,
    style: SvgStyle,
    e: SvgXmlElement,
    bounds: () -> Rect?,
): Paint? = when (value) {
    SvgPaintValue.None -> null
    SvgPaintValue.Current -> Paint.Solid(style.color)
    is SvgPaintValue.Solid -> Paint.Solid(value.color)
    is SvgPaintValue.Url -> {
        val target = ids[value.id]
        if (target != null && (target.name == "linearGradient" || target.name == "radialGradient")) {
            sized(rootSize) { gradient(target, bounds) }
        } else {
            if (target?.name == "pattern") {
                report(Issue.Code.UNSUPPORTED, e.location, "pattern")
            } else {
                report(Issue.Code.BROKEN_REFERENCE, e.location, "url(#${value.id})")
            }
            value.fallback?.let { resolve(it, style, e, bounds) }
        }
    }
}

/** グラデーション。書いていない属性は `href` の先から引く。 */
private fun SvgContext.gradient(
    target: SvgXmlElement,
    bounds: () -> Rect?,
): Paint? {
    val chain = arrayListOf(target)
    var current = target
    while (chain.size < MAX_USE_DEPTH) {
        val href = current.attributes["href"] ?: current.attributes["xlink:href"] ?: break
        val next = target(href) ?: break
        if (chain.any { it === next } || (next.name != "linearGradient" && next.name != "radialGradient")) break
        chain.add(next)
        current = next
    }
    fun attr(name: String): String? = chain.firstNotNullOfOrNull { it.attributes[name] }

    val stopOwner = chain.firstOrNull { g -> g.children.any { it.name == "stop" } }
    val stops = stopOwner?.let { gradientStops(it) }.orEmpty()
    if (stops.isEmpty()) return null
    if (stops.size == 1) return Paint.Solid(stops[0].color)

    val userSpace = attr("gradientUnits") == "userSpaceOnUse"
    val gradientTransform = attr("gradientTransform")?.let { text ->
        SvgValues.transform(text) ?: run {
            report(Issue.Code.INVALID_VALUE, target.location, "gradientTransform")
            Matrix.IDENTITY
        }
    } ?: Matrix.IDENTITY
    val spread = Spread.entries.firstOrNull { it.rawValue == attr("spreadMethod") } ?: Spread.PAD

    fun coord(
        name: String,
        default: String,
        base: Double,
    ): Double {
        fun read(text: String) = if (userSpace) SvgValues.length(text, base) else SvgValues.numberOrPercent(text)
        val text = attr(name) ?: return read(default) ?: 0.0
        return read(text) ?: run {
            report(Issue.Code.INVALID_VALUE, target.location, name)
            read(default) ?: 0.0
        }
    }

    val matrix = if (userSpace) {
        gradientTransform
    } else {
        val box = bounds()
        if (box == null || box.width <= 0 || box.height <= 0) return null
        Matrix(box.width, 0.0, 0.0, box.height, box.x, box.y) * gradientTransform
    }
    return if (target.name == "linearGradient") {
        Paint.LinearGradient(
            coord("x1", "0%", vpW),
            coord("y1", "0%", vpH),
            coord("x2", "100%", vpW),
            coord("y2", "0%", vpH),
            stops,
            spread,
            matrix,
        )
    } else {
        val cx = coord("cx", "50%", vpW)
        val cy = coord("cy", "50%", vpH)
        val r = coord("r", "50%", diagonal())
        if (r < 0) {
            report(Issue.Code.INVALID_VALUE, target.location, "r")
            return null
        }
        if (r == 0.0) return Paint.Solid(stops.last().color)
        val fx = if (attr("fx") != null) coord("fx", "50%", vpW) else cx
        val fy = if (attr("fy") != null) coord("fy", "50%", vpH) else cy
        Paint.RadialGradient(cx, cy, r, fx, fy, maxOf(0.0, coord("fr", "0%", diagonal())), stops, spread, matrix)
    }
}

/** 色の並び（`stop`）。位置は 0〜1 に収め、前の色より戻らないようにする。 */
private fun SvgContext.gradientStops(owner: SvgXmlElement): List<GradientStop> {
    val stops = ArrayList<GradientStop>()
    for (stop in owner.children) {
        if (stop.name != "stop") continue
        val decls = declarations(stop)
        var offset = stop.attributes["offset"]?.let { text ->
            SvgValues.numberOrPercent(text) ?: run {
                report(Issue.Code.INVALID_VALUE, stop.location, "offset")
                0.0
            }
        } ?: 0.0
        offset = offset.coerceIn(0.0, 1.0)
        stops.lastOrNull()?.let { if (offset < it.offset) offset = it.offset }
        val colorText = decls["stop-color"]
        val color = when {
            colorText == null -> Color(0, 0, 0, 255)
            colorText.asciiLowercase() == "currentcolor" -> currentColor
            else -> SvgValues.color(colorText) ?: run {
                report(Issue.Code.INVALID_VALUE, stop.location, "stop-color")
                Color(0, 0, 0, 255)
            }
        }
        val stopOpacity = decls["stop-opacity"]?.let { opacityValue(it) } ?: 1.0
        stops.add(GradientStop(offset, Color(color.red, color.green, color.blue, SvgValues.channel(color.alpha * stopOpacity))))
    }
    return stops
}
