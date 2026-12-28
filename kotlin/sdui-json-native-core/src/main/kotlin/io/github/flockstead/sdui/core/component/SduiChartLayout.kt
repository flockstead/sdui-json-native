package io.github.flockstead.sdui.core.component

import io.github.flockstead.sdui.core.SduiRendererApi
import io.github.flockstead.sdui.core.expression.SduiNumberFormat
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.atan2
import kotlin.math.ceil
import kotlin.math.floor
import kotlin.math.sqrt

/** グラフの並べ方（仕様 13 節の「グラフ」。共有の表 `schema/samples/chart/layout.json`。Swift の `SduiChartLayout` と同じ）。 */
@SduiRendererApi
public object SduiChartLayout {
    /** 項目の幅のうち、棒（系列が 2 つ以上なら並べた棒の組）が使う割合。 */
    public const val BAR_GROUP_FRACTION: Double = 0.6
    private const val TARGET_INTERVALS = 4.0
    private const val EPSILON = 1e-9

    /**
     * 縦の軸。[values] は描く値（積み上げなら積んだ上端）、[includeZero] なら 0 も入れる（棒・面）。
     * 決め方は Swift の `SduiChartLayout.axis(values:includeZero:min:max:)` と同じ（仕様 13 節）。
     */
    public fun axis(values: List<Double>, includeZero: Boolean, min: Double?, max: Double?): SduiChartAxis {
        val points = values.filter { it.isFinite() } + if (includeZero) listOf(0.0) else emptyList()
        var lo = min ?: points.minOrNull() ?: 0.0
        var hi = max ?: points.maxOrNull() ?: 1.0
        if (hi <= lo) {
            when {
                min != null && max == null -> hi = lo + (if (lo != 0.0) abs(lo) else 1.0)
                max != null && min == null -> lo = hi - (if (hi != 0.0) abs(hi) else 1.0)
                hi == 0.0 -> hi = 1.0
                lo > 0 -> lo = 0.0
                else -> hi = 0.0
            }
        }
        val fallback = SduiChartAxis(0.0, 1.0, listOf(0.0, 0.25, 0.5, 0.75, 1.0), 2)
        val raw = (hi - lo) / TARGET_INTERVALS
        if (!raw.isFinite() || raw <= 0) return fallback
        val (s, e) = niceStep(raw)
        val step = multiple(1.0, s, e)
        val first = if (min != null) ceil(lo / step - EPSILON) else floor(lo / step + EPSILON)
        val last = if (max != null) floor(hi / step + EPSILON) else ceil(hi / step - EPSILON)
        val ticks = ArrayList<Double>()
        var k = first
        while (k <= last && ticks.size < 64) {
            ticks += multiple(k, s, e)
            k += 1
        }
        val lower = min ?: ticks.firstOrNull() ?: lo
        val upper = max ?: ticks.lastOrNull() ?: hi
        // 数が大きすぎる・細かすぎて目盛りを作れない（無限大・同じ値の目盛り・端が逆）なら、0〜1 の軸にする（Swift と同じ）。
        val distinct = ticks.zipWithNext().all { (a, b) -> a < b }
        if (!lower.isFinite() || !upper.isFinite() || lower >= upper || ticks.size < 2 || !distinct || !ticks.all { it.isFinite() }) return fallback
        return SduiChartAxis(lower, upper, ticks, minOf(maxOf(0, -e), SduiNumberFormat.MAX_FRACTION))
    }

    /**
     * 系列ごと・項目ごとの下端と上端。積み上げなら、項目ごとに正の値は 0 から上へ、負の値は 0 から下へ、系列の順に積む。
     * [groups] は系列ごとの組の番号（同じ組の系列どうしで積む。空・足りない系列は組 0）。
     */
    @JvmOverloads
    public fun segments(values: List<List<Double?>>, stacked: Boolean, groups: List<Int> = emptyList()): List<List<SduiChartSegment?>> {
        val count = values.maxOfOrNull { it.size } ?: 0
        val positive = HashMap<Int, DoubleArray>()
        val negative = HashMap<Int, DoubleArray>()
        return values.mapIndexed { j, row ->
            val group = groups.getOrNull(j) ?: 0
            val up = positive.getOrPut(group) { DoubleArray(count) }
            val down = negative.getOrPut(group) { DoubleArray(count) }
            row.mapIndexed { i, value ->
                when {
                    value == null || !value.isFinite() -> null
                    !stacked -> SduiChartSegment(0.0, value)
                    value >= 0 -> SduiChartSegment(up[i], up[i] + value).also { up[i] += value }
                    else -> SduiChartSegment(down[i], down[i] + value).also { down[i] += value }
                }
            }
        }
    }

    /**
     * なめらかな線（`curve: smooth`）の、続く点の値 [values] の間ごとの制御点（数は点の数 − 1）。決め方は Swift の
     * `SduiChartLayout.smooth(_:)` と同じ（単調な 3 次エルミート曲線、Steffen の方法。曲線は隣り合う 2 点の値の間から出ない）。
     */
    public fun smooth(values: List<Double>): List<SduiChartCubic> {
        if (values.size < 2) return emptyList()
        val d = values.zipWithNext { a, b -> b - a }
        val slopes = DoubleArray(values.size)
        slopes[0] = d[0]
        slopes[values.size - 1] = d[d.size - 1]
        for (i in 1 until values.size - 1) {
            val a = d[i - 1]
            val b = d[i]
            if (!(a * b > 0)) continue
            val sign = if (a > 0) 1.0 else -1.0
            slopes[i] = sign * 2 * minOf(abs(a), abs(b), abs(a + b) / 4)
        }
        // 差が数の範囲を超えた（無限大）所は傾きを 0 にする（制御点を有限に保つ。Swift と同じ）。
        for (i in slopes.indices) if (!slopes[i].isFinite()) slopes[i] = 0.0
        return d.indices.map { i -> SduiChartCubic(values[i] + slopes[i] / 3, values[i + 1] - slopes[i + 1] / 3) }
    }

    /** 円の割合。値の無い項目・0 以下の項目は大きさ 0。正の値が無ければどれも大きさ 0。 */
    public fun slices(values: List<Double?>): List<SduiChartSlice> {
        val sizes = values.map { v -> if (v != null && v.isFinite() && v > 0) v else 0.0 }
        var total = 0.0
        for (size in sizes) total += size
        if (!(total > 0) || !total.isFinite()) return sizes.map { SduiChartSlice(0.0, 0.0) }
        var sum = 0.0
        return sizes.map { size -> SduiChartSlice(sum / total, (sum + size) / total).also { sum += size } }
    }

    /**
     * 項目 [item] の系列 [series] の棒。項目は等しい幅に分け、棒（の組）は項目の幅の [BAR_GROUP_FRACTION] を真ん中に置く。
     * 積み上げでない 2 つ以上の系列は、組を系列の数で等分して並べる。
     */
    public fun bar(item: Int, series: Int, itemCount: Int, seriesCount: Int, stacked: Boolean): SduiChartBar {
        if (itemCount <= 0) return SduiChartBar(0.0, 0.0)
        val band = 1.0 / itemCount
        val group = band * BAR_GROUP_FRACTION
        val groupStart = item * band + (band - group) / 2
        if (stacked || seriesCount <= 1) return SduiChartBar(groupStart, group)
        val width = group / seriesCount
        return SduiChartBar(groupStart + series * width, width)
    }

    /** 項目 [item] の真ん中の、描く幅を 1 とした書き始め側からの位置（線・面の点と、横の軸の名前の位置）。 */
    public fun center(item: Int, itemCount: Int): Double = if (itemCount <= 0) 0.0 else (item + 0.5) / itemCount

    /** 横の軸の名前を何項目おきに出すか（Swift の `labelStride(itemCount:band:labelWidth:)` と同じ）。 */
    public fun labelStride(itemCount: Int, band: Double, labelWidth: Double): Int {
        if (itemCount <= 1 || !band.isFinite() || band <= 0 || !labelWidth.isFinite()) return 1
        var k = 1
        while (k < itemCount && k * band < labelWidth + 4) k++
        return k
    }

    /** 縦の軸の目盛り [index] の文字を出すか（Swift の `tickLabelShown(index:ticks:stride:)` と同じ）。 */
    public fun tickLabelShown(index: Int, ticks: List<Double>, stride: Int): Boolean {
        if (stride <= 1) return true
        val anchor = ticks.indexOfFirst { it == 0.0 }.coerceAtLeast(0)
        return (index - anchor) % stride == 0
    }

    /** 押した所の項目（Swift の `item(at:itemCount:)` と同じ）。[position] は描く所の幅を 1 とした書き始め側からの位置（0〜1。両端を含む）。 */
    public fun item(position: Double, itemCount: Int): Int? {
        if (itemCount <= 0 || !position.isFinite() || position < 0 || position > 1) return null
        return minOf(floor(position * itemCount).toInt(), itemCount - 1)
    }

    /**
     * 円を押した所の項目（Swift の `slice(dx:dy:radius:hole:slices:)` と同じ）。[dx]・[dy] は真ん中からのずれ（右と下が正）、
     * [radius] は外の半径、[hole] は穴の半径（円は 0）。
     */
    public fun slice(dx: Double, dy: Double, radius: Double, hole: Double, slices: List<SduiChartSlice>): Int? {
        if (!dx.isFinite() || !dy.isFinite() || !(radius > 0)) return null
        val distance = sqrt(dx * dx + dy * dy)
        if (distance > radius || distance < hole) return null
        // 0 - dy にする（-dy は dy が 0 のとき -0 になり、atan2(0, -0) が真下の π になる。Swift と同じ）。
        var turn = atan2(dx, 0 - dy) / (2 * PI)
        if (turn < 0) turn += 1
        if (turn >= 1) turn = 0.0
        return slices.indexOfFirst { it.end > it.start && it.start <= turn && turn < it.end }.takeIf { it >= 0 }
    }

    /**
     * 出たときの動きの進み（0〜1。Swift の `reveal(elapsed:duration:)` と同じ）。出てからの [elapsed] ミリ秒を長さ [duration] で割って
     * 0〜1 に収め、1 − (1 − t)³ で終わりにかけてゆるめる。数でない・長さが 0 以下なら 1（動かさない）。
     */
    public fun reveal(elapsed: Double, duration: Double): Double {
        if (!elapsed.isFinite() || !duration.isFinite() || duration <= 0) return 1.0
        val t = (elapsed / duration).coerceIn(0.0, 1.0)
        val rest = 1 - t
        return 1 - rest * rest * rest
    }

    /** 吹き出しの書き始め側の端（Swift の `tooltipStart(center:width:available:)` と同じ）。 */
    public fun tooltipStart(center: Double, width: Double, available: Double): Double {
        if (!center.isFinite() || !width.isFinite() || !available.isFinite()) return 0.0
        return maxOf(0.0, minOf(center - width / 2, available - width))
    }

    /** raw 以上の、1・2・5 × 10^e のいちばん小さい値の (1・2・5, e)。 */
    private fun niceStep(raw: Double): Pair<Int, Int> {
        var e = 0
        if (raw >= 1) {
            while (e < 400 && power10(e + 1) <= raw) e++
        } else {
            while (e > -400 && power10(e) > raw) e--
        }
        val m = raw / power10(e)
        val s = when {
            m <= 1 -> 1
            m <= 2 -> 2
            m <= 5 -> 5
            else -> 10
        }
        return if (s == 10) 1 to e + 1 else s to e
    }

    /** k × s × 10^e（10^e の割り算・掛け算は 1 回にする）。 */
    private fun multiple(k: Double, s: Int, e: Int): Double = if (e >= 0) k * s * power10(e) else k * s / power10(-e)

    /** 10^n（掛け算を n 回くり返す。`pow` を使わない）。 */
    private fun power10(n: Int): Double {
        if (n < 0) return 1 / power10(-n)
        var r = 1.0
        repeat(n) { r *= 10 }
        return r
    }
}
