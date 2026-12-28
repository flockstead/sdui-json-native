package io.github.flockstead.sdui.core.component

import io.github.flockstead.sdui.core.SduiRendererApi
import io.github.flockstead.sdui.core.style.SduiColor

/** グラフの種類（`variant`。Swift の `SduiChartVariant` と同じ）。 */
@SduiRendererApi
public enum class SduiChartVariant(
    /** JSON での書き方。 */
    public val rawValue: String,
) {
    /** 棒（既定）。系列が 2 つ以上なら項目の中で横に並べる（`stacked` なら積む）。 */
    BAR("bar"),

    /** 折れ線。 */
    LINE("line"),

    /** 折れ線の下を塗ったもの。 */
    AREA("area"),

    /** 円。 */
    PIE("pie"),

    /** 真ん中の空いた円。 */
    DONUT("donut"),
    ;

    /** 円（`pie`・`donut`）か。 */
    public val isCircular: Boolean get() = this == PIE || this == DONUT
}

/** 線・面の線のつなぎ方（`curve`。Swift の `SduiChartCurve` と同じ）。 */
@SduiRendererApi
public enum class SduiChartCurve(
    /** JSON での書き方。 */
    public val rawValue: String,
) {
    /** 点と点を直線でつなぐ（既定）。 */
    LINEAR("linear"),

    /** なめらかな曲線でつなぐ。点の値を飛び越えない（隣り合う 2 点の間で、両端の値の外へ出ない）。 */
    SMOOTH("smooth"),
}

/**
 * グラフの系列。[values] は項目ごとの値（値の無い項目は `null`）。[color] が `null` なら [SduiComponent.Chart.PALETTE] から。
 * [variant] は描き方（`bar`・`line`・`area`。`null` ならグラフの `variant`。棒と線を 1 つのグラフに重ねるときに書く）。
 */
@SduiRendererApi
public data class SduiChartSeries(
    val name: String,
    val values: List<Double?>,
    val color: SduiColor? = null,
    val variant: SduiChartVariant? = null,
)

/** なめらかな線の、点 i から点 i + 1 への 3 次ベジェ曲線の 2 つの制御点の値。横の位置は点 i から項目の幅の 1/3 と 2/3。 */
@SduiRendererApi
public data class SduiChartCubic(val control1: Double, val control2: Double)

/** 縦の軸。[lower] < [upper]。[ticks] は目盛りの値（小さい順）、[fractionDigits] は目盛りの文字の小数の桁数。 */
@SduiRendererApi
public data class SduiChartAxis(val lower: Double, val upper: Double, val ticks: List<Double>, val fractionDigits: Int) {
    /** 値 [value] の高さの割合（下端 0・上端 1。範囲の外は 0〜1 の外になり、描く側が切る）。 */
    public fun fraction(value: Double): Double = (value - lower) / (upper - lower)
}

/** 棒（線・面の点）の下端 [base] と上端 [value]（積み上げなら前の系列の上に積んだ位置）。 */
@SduiRendererApi
public data class SduiChartSegment(val base: Double, val value: Double)

/** 円の 1 項目。真上から時計回りに、1 周を 1 とした割合の始まりと終わり。 */
@SduiRendererApi
public data class SduiChartSlice(val start: Double, val end: Double)

/** 凡例の 1 つ。 */
@SduiRendererApi
public data class SduiChartLegendItem(val name: String, val color: SduiColor)

/** 吹き出し（`tooltip`）の中身。[title] は見出し（項目の名前）、[rows] は系列ごとの行（円は 1 行）。 */
@SduiRendererApi
public data class SduiChartTooltip(val title: String, val rows: List<SduiChartTooltipRow>)

/** 吹き出しの 1 行（色の丸・名前・値）。名前が空なら値だけを出す。 */
@SduiRendererApi
public data class SduiChartTooltipRow(val name: String, val text: String, val color: SduiColor)

/** 棒の、描く幅を 1 とした書き始め側からの位置と幅。 */
@SduiRendererApi
public data class SduiChartBar(val start: Double, val width: Double)
