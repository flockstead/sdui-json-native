package io.github.flockstead.sdui.compose

import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.IntrinsicMeasurable
import androidx.compose.ui.layout.IntrinsicMeasureScope
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.layout.Measurable
import androidx.compose.ui.layout.MeasurePolicy
import androidx.compose.ui.layout.MeasureResult
import androidx.compose.ui.layout.MeasureScope
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.Dp
import io.github.flockstead.sdui.core.component.SduiAlignment
import io.github.flockstead.sdui.core.component.SduiFlowLayout
import kotlin.math.ceil
import kotlin.math.roundToInt

/**
 * `row` の `wrap: true`（折り返しの並び。仕様 13 節）の並べ方。子を行の幅を上限として測り、置き方はコアの
 * [SduiFlowLayout.place] で決める（SwiftUI の `SduiWrapLayout` と同じ）。位置は dp で決め、置くときに px に丸める。
 * [minColumnWidth]（dp）があれば同じ幅の列に並べ、子は列の幅を上限として測る（`grid` が自分でスクロールしないときもこれで並べる）。
 * [limitsColumnsToChildren] は、列の数を子の数までにする（少ない子が行を分け合う。`row`）。
 * 右から左の画面では `placeRelative` が左右を入れ替える。`spacer` は描く側が渡さない。
 */
@Composable
internal fun SduiWrapLayout(
    modifier: Modifier,
    spacing: Dp,
    lineSpacing: Dp,
    alignment: SduiAlignment,
    lineAlignment: SduiAlignment = SduiAlignment.START,
    minColumnWidth: Double? = null,
    limitsColumnsToChildren: Boolean = true,
    content: @Composable () -> Unit,
) {
    Layout(content, modifier, rememberWrapPolicy(spacing, lineSpacing, alignment, lineAlignment, minColumnWidth, limitsColumnsToChildren))
}

/** [SduiWrapLayout] の並べ方。 */
@Composable
internal fun rememberWrapPolicy(
    spacing: Dp,
    lineSpacing: Dp,
    alignment: SduiAlignment,
    lineAlignment: SduiAlignment,
    minColumnWidth: Double?,
    limitsColumnsToChildren: Boolean = true,
): MeasurePolicy = remember(spacing, lineSpacing, alignment, lineAlignment, minColumnWidth, limitsColumnsToChildren) {
    WrapPolicy(spacing, lineSpacing, alignment, lineAlignment, minColumnWidth, limitsColumnsToChildren)
}

private class WrapPolicy(
    private val spacing: Dp,
    private val lineSpacing: Dp,
    private val alignment: SduiAlignment,
    private val lineAlignment: SduiAlignment,
    private val minColumnWidth: Double?,
    private val limitsColumnsToChildren: Boolean,
) : MeasurePolicy {
    override fun MeasureScope.measure(measurables: List<Measurable>, constraints: Constraints): MeasureResult {
        val columns = columns(constraints.maxWidth, measurables.size)
        val placeables = measurables.mapIndexed { index, measurable -> measurable.measure(Constraints(maxWidth = childWidth(constraints.maxWidth, columns, index))) }
        val placement = place(constraints.maxWidth, columns, placeables.map { it.width to it.height })
        val width = if (constraints.hasBoundedWidth) constraints.maxWidth else ceil(Dp(placement.size.width.toFloat()).toPx()).toInt()
        val height = ceil(Dp(placement.size.height.toFloat()).toPx()).toInt()
        val frame = height.coerceIn(constraints.minHeight, constraints.maxHeight)
        // 枠（`aspectRatio`）が行の高さの合計より高ければ、行のかたまりを自分の alignment で置く（仕様 13 節。`height` の枠は枠の側が置く）。
        val top = when (alignment) {
            SduiAlignment.START -> 0
            SduiAlignment.CENTER -> maxOf(0, frame - height) / 2
            SduiAlignment.END -> maxOf(0, frame - height)
        }
        return layout(width.coerceIn(constraints.minWidth, constraints.maxWidth), frame) {
            placeables.forEachIndexed { index, placeable ->
                val point = placement.positions.getOrNull(index) ?: return@forEachIndexed
                placeable.placeRelative(Dp(point.x.toFloat()).toPx().roundToInt(), top + Dp(point.y.toFloat()).toPx().roundToInt())
            }
        }
    }

    // 決めないと、どの子も行を 1 つずつ取るとみなした高さになり、外の並びが場所を取りすぎる。
    override fun IntrinsicMeasureScope.minIntrinsicHeight(measurables: List<IntrinsicMeasurable>, width: Int): Int =
        height(measurables, width) { measurable, own -> measurable.minIntrinsicHeight(own) }

    override fun IntrinsicMeasureScope.maxIntrinsicHeight(measurables: List<IntrinsicMeasurable>, width: Int): Int =
        height(measurables, width) { measurable, own -> measurable.maxIntrinsicHeight(own) }

    private fun Density.height(measurables: List<IntrinsicMeasurable>, width: Int, of: (IntrinsicMeasurable, Int) -> Int): Int {
        val columns = columns(width, measurables.size)
        val sizes = measurables.mapIndexed { index, measurable ->
            val own = measurable.maxIntrinsicWidth(Constraints.Infinity).coerceAtMost(childWidth(width, columns, index))
            own to of(measurable, own)
        }
        return ceil(Dp(place(width, columns, sizes).size.height.toFloat()).toPx()).toInt()
    }

    /** 行の幅（dp。上限が無ければ `null`）。 */
    private fun Density.available(width: Int): Double? = if (width == Constraints.Infinity) null else width.toDp().value.toDouble()

    private fun Density.columns(width: Int, count: Int): SduiFlowLayout.Columns? = minColumnWidth?.let {
        SduiFlowLayout.columns(available(width), spacing.value.toDouble(), it, count.takeIf { limitsColumnsToChildren })
    }

    /** [index] 番目の子を測る幅の上限（px）。 */
    private fun Density.childWidth(width: Int, columns: SduiFlowLayout.Columns?, index: Int): Int {
        if (columns == null) return width
        // 列の左右の端を画素に丸めてから引く（最後の列の右の端が、行の右の端にそろう）。
        val start = (columns.width + spacing.value) * (index % columns.count)
        return maxOf(0, Dp((start + columns.width).toFloat()).toPx().roundToInt() - Dp(start.toFloat()).toPx().roundToInt())
    }

    /** [sizes]（px）の子を並べる。 */
    private fun Density.place(width: Int, columns: SduiFlowLayout.Columns?, sizes: List<Pair<Int, Int>>) = SduiFlowLayout.place(
        sizes.map { (w, h) -> SduiFlowLayout.Size(w.toDp().value.toDouble(), h.toDp().value.toDouble()) },
        available(width),
        spacing.value.toDouble(),
        lineSpacing.value.toDouble(),
        alignment,
        lineAlignment,
        columns,
    )
}
