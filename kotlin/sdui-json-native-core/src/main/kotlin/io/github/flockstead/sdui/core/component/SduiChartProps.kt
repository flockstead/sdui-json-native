package io.github.flockstead.sdui.core.component

import io.github.flockstead.sdui.core.JsonPath
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.expression.SduiTemplate
import io.github.flockstead.sdui.core.style.PropReader
import io.github.flockstead.sdui.core.valueAt

/** `chart` の `props`。`items`（オブジェクトの配列）の各項目から、`label` のパスで名前を、`series` の各 `value` のパスで値を読む。 */
internal fun PropReader.chart(): SduiComponent.Chart {
    val variant = choice("variant", SduiChartVariant.entries) { it.rawValue } ?: SduiChartVariant.BAR
    val label = read("label", "a dot-separated path such as \"month\"") { v -> v.stringValue?.let { JsonPath.parse(it) } }
    var items = read("items", "an array of objects") { it.arrayValue } ?: emptyList()
    if (items.size > SduiComponent.Chart.MAX_ITEMS) {
        reportAt("items", "only the first ${SduiComponent.Chart.MAX_ITEMS} items are shown")
        items = items.take(SduiComponent.Chart.MAX_ITEMS)
    }
    // オブジェクトでない項目は報告して飛ばす。
    val objects = ArrayList<Pair<Int, JsonValue>>()
    items.forEachIndexed { i, item ->
        if (item is JsonValue.Object) objects += i to item else reportIssue("$propsLocation.items.$i", "expected an object")
    }
    val labels = objects.map { (i, item) ->
        if (label == null) return@map ""
        when (val value = item.valueAt(label)) {
            null, JsonValue.Null -> ""
            is JsonValue.Array, is JsonValue.Object -> {
                reportIssue("$propsLocation.items.$i.$label", "expected a string, number or bool")
                ""
            }
            else -> SduiTemplate.embed(value)
        }
    }
    val series = ArrayList<SduiChartSeries>()
    val seriesAt = "$propsLocation.series"
    when (val raw = props["series"]) {
        null, JsonValue.Null -> reportAt("series", "chart needs series")
        is JsonValue.Array -> {
            if (raw.items.isEmpty() || raw.items.size > SduiComponent.Chart.MAX_SERIES) {
                reportAt("series", "expected 1 to ${SduiComponent.Chart.MAX_SERIES} series")
            }
            if (variant.isCircular && raw.items.size > 1) reportAt("series", "a pie or donut chart uses only the first series")
            raw.items.take(SduiComponent.Chart.MAX_SERIES).forEachIndexed { j, entry ->
                series += chartSeries(entry, "$seriesAt.$j", objects, variant.isCircular && j == 0)
            }
        }
        else -> reportAt("series", "expected an array of series")
    }
    var min = number("min", "a number") { true }
    var max = number("max", "a number") { true }
    if (min != null && max != null && min >= max) {
        reportAt("max", "max must be greater than min")
        min = null
        max = null
    }
    val alt = text("alt")
    val stacked = bool("stacked") ?: false
    // 後ろは 0.3 までの名前。
    val showsLegend = bool("showsLegend") ?: bool("showLegend")
    val showsGrid = bool("showsGrid") ?: bool("showGrid") ?: true
    val valuePrefix = text("valuePrefix")
    val valueSuffix = text("valueSuffix")
    return SduiComponent.Chart(
        variant = variant, labels = labels, series = series, stacked = stacked, min = min, max = max,
        showsLegend = showsLegend ?: (variant.isCircular || series.size > 1), showsGrid = showsGrid,
        valuePrefix = valuePrefix, valueSuffix = valueSuffix, alt = alt.ifEmpty { null },
        gradient = bool("gradient") ?: false,
        curve = choice("curve", SduiChartCurve.entries) { it.rawValue } ?: SduiChartCurve.LINEAR,
        tooltip = bool("tooltip") ?: false,
        animate = bool("animate") ?: false,
    )
}

/** 系列 1 つ（`{name, value, color, variant}`）。読めない系列も位置（既定の色）を保つために、値の無い系列として残す。 */
private fun PropReader.chartSeries(entry: JsonValue, at: String, items: List<Pair<Int, JsonValue>>, circular: Boolean): SduiChartSeries {
    if (entry !is JsonValue.Object) {
        reportIssue(at, "expected {name, value, color, variant}")
        return SduiChartSeries("", items.map { null })
    }
    reportUnknownKeys(entry.fields, at, setOf("name", "value", "color", "variant"), "unknown series key")
    val reader = nested(entry.fields, at)
    val path = reader.read("value", "a dot-separated path such as \"sales\"") { v -> v.stringValue?.let { JsonPath.parse(it) } }
    if (path == null && (entry.fields["value"] == null || entry.fields["value"] == JsonValue.Null)) {
        reportIssue("$at.value", "a series needs value")
    }
    val values = items.map { (i, item) ->
        if (path == null) return@map null
        val valueAt = "$propsLocation.items.$i.$path"
        when (val value = item.valueAt(path)) {
            null, JsonValue.Null -> null
            is JsonValue.Number -> if (circular && value.value < 0) {
                reportIssue(valueAt, "a pie or donut chart needs values of 0 or more")
                null
            } else {
                value.value
            }
            else -> {
                reportIssue(valueAt, "expected a number")
                null
            }
        }
    }
    val kinds = listOf(SduiChartVariant.BAR, SduiChartVariant.LINE, SduiChartVariant.AREA)
    val variant = reader.choice("variant", kinds) { it.rawValue }
    return SduiChartSeries(reader.text("name"), values, reader.color("color"), variant)
}
