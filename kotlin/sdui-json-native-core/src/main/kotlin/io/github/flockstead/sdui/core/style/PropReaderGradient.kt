package io.github.flockstead.sdui.core.style

import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.component.SduiStackAlignment

/** 9 点の名前（報告に書く形）。 */
private const val POINT_NAMES = "one of topStart, top, topEnd, start, center, end, bottomStart, bottom, bottomEnd"

/** `background`。色の文字列・`@color/…` なら色、オブジェクトならグラデーション（仕様 12 節）。どちらか一方だけが値を持つ。 */
internal fun PropReader.background(key: String): Pair<SduiColor?, SduiGradient?> = colorOrGradient(key, "background")

/**
 * 色の文字列・`@color/…` なら色、オブジェクトならグラデーション（`background` と同じ形。文字の `color`）。
 * どちらか一方だけが値を持つ。[kind] は知らないキーの報告の言葉。
 */
internal fun PropReader.colorOrGradient(key: String, kind: String): Pair<SduiColor?, SduiGradient?> {
    val value = props[key]
    if (value == null || value.isNull) return null to null
    val fields = value.objectValue ?: return color(key) to null
    return null to gradient(fields, "$propsLocation.$key", kind)
}

private fun PropReader.gradient(fields: Map<String, JsonValue>, outer: String, kind: String): SduiGradient? {
    reportUnknownKeys(fields, outer, setOf("linear", "radial"), "unknown $kind key")
    val linear = fields["linear"]?.takeUnless { it.isNull }
    val radial = fields["radial"]?.takeUnless { it.isNull }
    // 両方あれば線形を使い、放射状を報告する。
    if (linear != null && radial != null) reportIssue("$outer.radial", "write only one of linear and radial")
    if (linear == null && radial != null) return radialGradient(radial, "$outer.radial")
    if (linear == null) {
        reportIssue(outer, "expected a color, {linear} or {radial}")
        return null
    }
    val at = "$outer.linear"
    val inner = linear.objectValue ?: run {
        reportIssue(at, "expected {colors, stops, from, to}")
        return null
    }
    reportUnknownKeys(inner, at, setOf("colors", "stops", "from", "to"), "unknown gradient key")
    val colors = gradientColors(inner["colors"], "$at.colors")
    fun point(name: String): SduiStackAlignment? = readAt(inner[name], "$at.$name", POINT_NAMES) { v ->
        v.stringValue?.let { s -> SduiStackAlignment.entries.firstOrNull { it.rawValue == s } }
    }
    // 片方だけ書いたときは、もう片方をその反対の点にする（`from: "bottom"` だけなら下 → 上）。
    val writtenFrom = point("from")
    val writtenTo = point("to")
    var from = writtenFrom ?: writtenTo?.opposite ?: SduiStackAlignment.TOP
    var to = writtenTo ?: writtenFrom?.opposite ?: SduiStackAlignment.BOTTOM
    if (from == to) {
        reportIssue("$at.to", "from and to must differ")
        from = SduiStackAlignment.TOP
        to = SduiStackAlignment.BOTTOM
    }
    if (colors == null) return null
    val locations = gradientStops(inner["stops"], colors.size, "$at.stops")
        ?: colors.indices.map { it.toDouble() / (colors.size - 1) }
    return SduiGradient(colors.zip(locations) { c, l -> SduiGradientStop(c, l) }, from, to)
}

/**
 * 放射状のグラデーション。色・位置の読み方は線形と同じ。`center` は 9 点の名前か `{x, y}`（0〜1）、`radius` は 0 より大きく
 * 10 以下。読めない `center`・`radius` は報告して既定（`center`・0.5）。
 */
private fun PropReader.radialGradient(value: JsonValue, at: String): SduiGradient? {
    val fields = value.objectValue ?: run {
        reportIssue(at, "expected {colors, stops, center, radius}")
        return null
    }
    reportUnknownKeys(fields, at, setOf("colors", "stops", "center", "radius"), "unknown gradient key")
    val colors = gradientColors(fields["colors"], "$at.colors")
    val (x, y) = radialCenter(fields["center"], "$at.center")
    val radius = readAt(fields["radius"], "$at.radius", "a number greater than 0 and at most 10") { v ->
        v.numberValue?.takeIf { it > 0 && it <= SduiRadialGradient.MAX_RADIUS }
    } ?: SduiRadialGradient.DEFAULT_RADIUS
    if (colors == null) return null
    val locations = gradientStops(fields["stops"], colors.size, "$at.stops")
        ?: colors.indices.map { it.toDouble() / (colors.size - 1) }
    return SduiGradient(colors.zip(locations) { c, l -> SduiGradientStop(c, l) }, radial = SduiRadialGradient(x, y, radius))
}

/** 放射状の中心。9 点の名前か `{x, y}`（どちらも 0〜1。省いた方は 0.5）。読めなければ報告して真ん中。 */
private fun PropReader.radialCenter(value: JsonValue?, at: String): Pair<Double, Double> {
    if (value == null || value.isNull) return 0.5 to 0.5
    value.stringValue?.let { name ->
        SduiStackAlignment.entries.firstOrNull { it.rawValue == name }?.let { return it.point(rightToLeft = false) }
        reportIssue(at, "expected $POINT_NAMES or {x, y}")
        return 0.5 to 0.5
    }
    val fields = value.objectValue ?: run {
        reportIssue(at, "expected a point name or {x, y}")
        return 0.5 to 0.5
    }
    reportUnknownKeys(fields, at, setOf("x", "y"), "unknown center key")
    fun fraction(key: String): Double = readAt(fields[key], "$at.$key", "a number from 0 to 1") { v ->
        v.numberValue?.takeIf { it >= 0 && it <= 1 }?.let { n -> unsigned(n) }
    } ?: 0.5
    return fraction("x") to fraction("y")
}

/** 2〜16 個の色。読めない色が 1 つでもあれば、その場所に報告してグラデーションを描かない。 */
private fun PropReader.gradientColors(value: JsonValue?, at: String): List<SduiColor>? {
    val items = value?.arrayValue
    if (items == null || items.size < 2 || items.size > SduiGradient.MAX_COLORS) {
        reportIssue(at, "expected 2 to ${SduiGradient.MAX_COLORS} colors")
        return null
    }
    val colors = items.mapIndexedNotNull { i, item ->
        (if (item.isNull) null else colorOrToken(item)) ?: run {
            reportIssue("$at.$i", "expected ${PropReader.COLOR_OR_TOKEN}")
            null
        }
    }
    return if (colors.size == items.size) colors else null
}

/** 色と同じ数の 0〜1 の数で、小さい順（同じ値は可）。省略・`null` は等間隔。読めなければ報告して等間隔。 */
private fun PropReader.gradientStops(value: JsonValue?, count: Int, at: String): List<Double>? =
    readAt(value, at, "$count numbers from 0 to 1 in ascending order") { v ->
        val items = v.arrayValue?.takeIf { it.size == count } ?: return@readAt null
        val out = mutableListOf<Double>()
        for (item in items) {
            val n = item.numberValue ?: return@readAt null
            // 肯定形で確かめる（NaN はどの比べも偽なので、否定形だと通ってしまう。Swift と同じ）。
            if (!(n >= 0 && n <= 1 && n >= (out.lastOrNull() ?: 0.0))) return@readAt null
            out.add(unsigned(n))
        }
        out
    }
