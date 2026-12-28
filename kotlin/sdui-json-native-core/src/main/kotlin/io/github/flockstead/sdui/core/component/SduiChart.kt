package io.github.flockstead.sdui.core.component

import io.github.flockstead.sdui.core.SduiRendererApi
import io.github.flockstead.sdui.core.expression.SduiNumberFormat
import io.github.flockstead.sdui.core.style.SduiColor

internal val CHART_PALETTE: List<SduiColor> = listOf(
    SduiColor(0x4E, 0x79, 0xA7), SduiColor(0xF2, 0x8E, 0x2B), SduiColor(0xE1, 0x57, 0x59), SduiColor(0x76, 0xB7, 0xB2),
    SduiColor(0x59, 0xA1, 0x4F), SduiColor(0xED, 0xC9, 0x48), SduiColor(0xB0, 0x7A, 0xA1), SduiColor(0xFF, 0x9D, 0xA7),
)

/** 系列 [index] の色（書いていなければ [SduiComponent.Chart.PALETTE] から）。 */
@SduiRendererApi
public fun SduiComponent.Chart.seriesColor(index: Int): SduiColor =
    series.getOrNull(index)?.color ?: CHART_PALETTE[maxOf(index, 0) % CHART_PALETTE.size]

/** 円の項目 [index] の色（[SduiComponent.Chart.PALETTE] から）。 */
@SduiRendererApi
public fun SduiComponent.Chart.sliceColor(index: Int): SduiColor = CHART_PALETTE[maxOf(index, 0) % CHART_PALETTE.size]

/** 系列 [index] の描き方（棒・線・面）。系列の `variant` が無ければグラフの `variant`。円ではグラフの `variant`。 */
@SduiRendererApi
public fun SduiComponent.Chart.seriesVariant(index: Int): SduiChartVariant =
    if (variant.isCircular) variant else series.getOrNull(index)?.variant ?: variant

/** 項目 [item] の系列 [index] の棒（棒の系列でなければ `null`）。棒の系列だけを数えて並べる（線・面の系列は場所を取らない）。 */
@SduiRendererApi
public fun SduiComponent.Chart.bar(item: Int, index: Int): SduiChartBar? {
    if (seriesVariant(index) != SduiChartVariant.BAR) return null
    val bars = series.indices.filter { seriesVariant(it) == SduiChartVariant.BAR }
    val position = bars.indexOf(index).takeIf { it >= 0 } ?: return null
    return SduiChartLayout.bar(item, position, labels.size, bars.size, stacked)
}

private val STACK_KINDS = listOf(SduiChartVariant.BAR, SduiChartVariant.LINE, SduiChartVariant.AREA)

/** 系列ごと・項目ごとの棒（線・面の点）の下端と上端。値の無い項目は `null`。積み上げは同じ描き方の系列どうしで積む。 */
@SduiRendererApi
public val SduiComponent.Chart.segments: List<List<SduiChartSegment?>>
    get() = SduiChartLayout.segments(
        series.map { it.values },
        stacked,
        series.indices.map { STACK_KINDS.indexOf(seriesVariant(it)).coerceAtLeast(0) },
    )

/** 縦の軸（範囲と目盛り）。棒・面の系列が 1 つでもあれば 0 を入れる（線だけなら入れない）。 */
@SduiRendererApi
public val SduiComponent.Chart.axis: SduiChartAxis
    get() {
        val includeZero = if (series.isEmpty()) variant != SduiChartVariant.LINE else series.indices.any { seriesVariant(it) != SduiChartVariant.LINE }
        return SduiChartLayout.axis(segments.flatMap { row -> row.mapNotNull { it?.value } }, includeZero, min, max)
    }

/** 円の項目ごとの割合（1 つ目の系列の値から）。 */
@SduiRendererApi
public val SduiComponent.Chart.slices: List<SduiChartSlice>
    get() = SduiChartLayout.slices(series.firstOrNull()?.values ?: labels.map { null })

/** 凡例（円は項目の名前、ほかは系列の名前）。 */
@SduiRendererApi
public val SduiComponent.Chart.legend: List<SduiChartLegendItem>
    get() = if (variant.isCircular) {
        labels.indices.map { SduiChartLegendItem(labels[it], sliceColor(it)) }
    } else {
        series.indices.map { SduiChartLegendItem(series[it].name, seriesColor(it)) }
    }

/** 目盛りの文字（`formatNumber` と同じ書き方で、小数は目盛りの刻みの桁。負の数は `-` を前に付ける）。 */
@SduiRendererApi
public fun SduiComponent.Chart.tickLabel(value: Double, axis: SduiChartAxis): String =
    if (value.isFinite()) valueText(value, axis.fractionDigits) else "-"

/**
 * 読み上げの説明。[SduiComponent.Chart.alt] があればそれ。無ければ「名前: 値」を `; ` でつなぐ（系列が 2 つ以上なら
 * 「名前: 系列 値, 系列 値」、円は「名前: 値 (割合%)」。値が割合と同じ文字なら割合を重ねない。値の無いものは `-`）。Swift の `spokenSummary` と同じ。
 */
@SduiRendererApi
public val SduiComponent.Chart.spokenSummary: String
    get() {
        alt?.let { return it }
        if (variant.isCircular) {
            val slices = slices
            return labels.indices.joinToString("; ") { i -> "${labels[i]}: ${sliceText(i, slices)}" }
        }
        return labels.indices.joinToString("; ") { i ->
            val parts = series.map { s ->
                val text = s.values.getOrNull(i)?.let { valueText(it, null) } ?: "-"
                if (series.size > 1) "${s.name} $text" else text
            }
            "${labels[i]}: ${parts.joinToString(", ")}"
        }
    }

/**
 * 項目 [item] の吹き出しの中身（項目が無ければ `null`）。見出しは項目の名前。棒・線・面は系列ごとに 1 行（名前・値・色。値の無いものは `-`）、
 * 円は 1 行（「値 (割合%)」と切れの色。値が割合と同じ文字なら値だけ）。値の書き方は読み上げと同じ。Swift の `tooltipContent(item:)` と同じ。
 */
@SduiRendererApi
public fun SduiComponent.Chart.tooltipContent(item: Int): SduiChartTooltip? {
    if (item !in labels.indices) return null
    if (variant.isCircular) {
        val text = sliceText(item, slices)
        return SduiChartTooltip(labels[item], listOf(SduiChartTooltipRow("", text, sliceColor(item))))
    }
    val rows = series.indices.map { j ->
        val text = series[j].values.getOrNull(item)?.let { valueText(it, null) } ?: "-"
        SduiChartTooltipRow(series[j].name, text, seriesColor(j))
    }
    return SduiChartTooltip(labels[item], rows)
}

private fun SduiComponent.Chart.valueText(value: Double, fraction: Int?): String {
    if (!value.isFinite()) return "-"
    val (negative, body) = SduiNumberFormat.format(value, fraction)
    return (if (negative) "-" else "") + valuePrefix + body + valueSuffix
}

/** 項目（`items`）の数の上限。 */
@SduiRendererApi
public val SduiComponent.Chart.Companion.MAX_ITEMS: Int get() = 200

/** 系列（`series`）の数の上限。 */
@SduiRendererApi
public val SduiComponent.Chart.Companion.MAX_SERIES: Int get() = 8

/** 出たときの動きの長さ（ミリ秒）。 */
@SduiRendererApi
public val SduiComponent.Chart.Companion.ANIMATION_DURATION: Double get() = 700.0

/** 高さを書かないときの高さ（pt / dp）。 */
@SduiRendererApi
public val SduiComponent.Chart.Companion.DEFAULT_HEIGHT: Double get() = 200.0

/** 系列（円では項目）の既定の色。9 番目からは頭に戻る。 */
@SduiRendererApi
public val SduiComponent.Chart.Companion.PALETTE: List<SduiColor> get() = CHART_PALETTE

/** 円の切れ [item] の「値 (割合%)」。値の書き方が割合と同じ文字（割合を値に書いたグラフの「46%」など）なら、割合を重ねずに値だけ。Swift と同じ。 */
private fun SduiComponent.Chart.sliceText(item: Int, slices: List<SduiChartSlice>): String {
    val value = series.firstOrNull()?.values?.getOrNull(item)
    val share = slices.getOrNull(item)?.let { (it.end - it.start) * 100 } ?: 0.0
    val percent = SduiNumberFormat.format(share, 0).second + "%"
    val text = value?.let { valueText(it, null) } ?: "-"
    return if (text == percent) text else "$text ($percent)"
}
