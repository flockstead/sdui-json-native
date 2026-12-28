package io.github.flockstead.minisvg

import io.github.flockstead.minisvg.SvgDocument.Color
import io.github.flockstead.minisvg.SvgDocument.FillRule
import io.github.flockstead.minisvg.SvgDocument.Issue
import io.github.flockstead.minisvg.SvgDocument.LineCap
import io.github.flockstead.minisvg.SvgDocument.LineJoin

/** 継承するスタイル。 */
internal data class SvgStyle(
    val fill: SvgPaintValue,
    val fillOpacity: Double,
    val fillRule: FillRule,
    val stroke: SvgPaintValue,
    val strokeWidth: Double,
    val strokeOpacity: Double,
    val cap: LineCap,
    val join: LineJoin,
    val miterLimit: Double,
    val dashes: List<Double>,
    val dashOffset: Double,
    val color: Color,
    val visible: Boolean,
    val clipRule: FillRule,
)

/** 塗りの指定（まだ解いていないもの）。 */
internal sealed class SvgPaintValue {
    data object None : SvgPaintValue()

    data object Current : SvgPaintValue()

    data class Solid(
        val color: Color,
    ) : SvgPaintValue()

    data class Url(
        val id: String,
        val fallback: SvgPaintValue?,
    ) : SvgPaintValue()
}

/** 継承するスタイルの初めの値。 */
internal fun SvgContext.defaultStyle(): SvgStyle = SvgStyle(
    fill = SvgPaintValue.Solid(Color(0, 0, 0, 255)),
    fillOpacity = 1.0,
    fillRule = FillRule.NON_ZERO,
    stroke = SvgPaintValue.None,
    strokeWidth = 1.0,
    strokeOpacity = 1.0,
    cap = LineCap.BUTT,
    join = LineJoin.MITER,
    miterLimit = 4.0,
    dashes = emptyList(),
    dashOffset = 0.0,
    color = currentColor,
    visible = true,
    clipRule = FillRule.NON_ZERO,
)

/** 親のスタイルに、[e] の宣言を重ねる。読めない値は報告して、親の値のままにする。 */
internal fun SvgContext.compute(
    parent: SvgStyle,
    decls: Map<String, String>,
    e: SvgXmlElement,
): SvgStyle {
    var s = parent

    fun <T> read(
        name: String,
        parse: (String) -> T?,
    ): T? {
        val value = decls[name] ?: return null
        if (value == "inherit") return null
        return parse(value) ?: run {
            report(Issue.Code.INVALID_VALUE, e.location, name)
            null
        }
    }
    read("color") { if (it.asciiLowercase() == "currentcolor") parent.color else SvgValues.color(it) }?.let { s = s.copy(color = it) }
    read("fill", ::paint)?.let { s = s.copy(fill = it) }
    read("stroke", ::paint)?.let { s = s.copy(stroke = it) }
    read("fill-opacity", ::opacityValue)?.let { s = s.copy(fillOpacity = it) }
    read("stroke-opacity", ::opacityValue)?.let { s = s.copy(strokeOpacity = it) }
    read("fill-rule", ::fillRule)?.let { s = s.copy(fillRule = it) }
    read("clip-rule", ::fillRule)?.let { s = s.copy(clipRule = it) }
    read("stroke-width") { SvgValues.length(it, diagonal())?.takeIf { w -> w >= 0 } }?.let { s = s.copy(strokeWidth = it) }
    read("stroke-linecap") { v -> LineCap.entries.firstOrNull { it.rawValue == v } }?.let { s = s.copy(cap = it) }
    read("stroke-linejoin") { v ->
        if (v == "miter-clip" || v == "arcs") LineJoin.MITER else LineJoin.entries.firstOrNull { it.rawValue == v }
    }?.let { s = s.copy(join = it) }
    read("stroke-miterlimit") { SvgScanner(it).let { sc -> sc.number()?.takeIf { n -> sc.atEnd && n >= 1 } } }?.let { s = s.copy(miterLimit = it) }
    read("stroke-dasharray", ::dashes)?.let { s = s.copy(dashes = it) }
    read("stroke-dashoffset") { SvgValues.length(it, diagonal()) }?.let { s = s.copy(dashOffset = it) }
    read("visibility") {
        when (it) {
            "visible" -> true
            "hidden", "collapse" -> false
            else -> null
        }
    }?.let { s = s.copy(visible = it) }
    return s
}

internal fun opacityValue(text: String): Double? = SvgValues.numberOrPercent(text)?.coerceIn(0.0, 1.0)

private fun fillRule(text: String): FillRule? = FillRule.entries.firstOrNull { it.rawValue == text }

private fun SvgContext.dashes(text: String): List<Double>? {
    if (text == "none") return emptyList()
    val parts = text.replace(',', ' ').svgWords()
    if (parts.isEmpty()) return null
    val values = parts.map { SvgValues.length(it, diagonal())?.takeIf { v -> v >= 0 } ?: return null }
    if (values.all { it == 0.0 }) return emptyList()
    return if (values.size % 2 == 1) values + values else values
}

private fun paint(text: String): SvgPaintValue? {
    val t = text.svgTrim()
    if (t == "none") return SvgPaintValue.None
    if (t.asciiLowercase() == "currentcolor") return SvgPaintValue.Current
    if (t.startsWith("url(")) {
        val close = t.indexOf(')')
        if (close < 0) return null
        val inner = t.substring(4, close).svgTrim().trim('"', '\'')
        val rest = t.substring(close + 1).svgTrim()
        val fallback = if (rest.isEmpty()) null else paint(rest)?.takeIf { it !is SvgPaintValue.Url } ?: return null
        return SvgPaintValue.Url(inner.removePrefix("#").takeIf { inner.startsWith("#") } ?: inner, fallback)
    }
    return SvgValues.color(t)?.let { SvgPaintValue.Solid(it) }
}

/** 継承しない `opacity`。 */
internal fun SvgContext.opacity(
    decls: Map<String, String>,
    e: SvgXmlElement,
): Double {
    val text = decls["opacity"] ?: return 1.0
    return opacityValue(text) ?: run {
        report(Issue.Code.INVALID_VALUE, e.location, "opacity")
        1.0
    }
}

/** 描かない効果（マスク・フィルタ・マーカー・色の重ね方）を報告する。中身はそのまま描く。 */
internal fun SvgContext.reportEffects(
    decls: Map<String, String>,
    e: SvgXmlElement,
) {
    for (name in listOf("mask", "filter", "marker", "marker-start", "marker-mid", "marker-end")) {
        val value = decls[name] ?: continue
        if (value != "none") report(Issue.Code.UNSUPPORTED, e.location, name.substringBefore('-'))
    }
    if ((decls["mix-blend-mode"] ?: "normal") != "normal") report(Issue.Code.UNSUPPORTED, e.location, "mix-blend-mode")
}
