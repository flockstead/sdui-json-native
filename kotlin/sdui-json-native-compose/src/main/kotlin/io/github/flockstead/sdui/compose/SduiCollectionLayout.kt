package io.github.flockstead.sdui.compose

import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.dp
import io.github.flockstead.sdui.core.component.SduiAxis
import io.github.flockstead.sdui.core.component.SduiFlowLayout
import io.github.flockstead.sdui.core.component.SduiListAnchor

/** `list` / `grid` の並べ方。 */
internal sealed interface SduiCollectionLayout {
    /** [anchor] は並べ始める端（コアが横なら `top` にする）。 */
    data class List(val axis: SduiAxis, val spacing: Double, val anchor: SduiListAnchor = SduiListAnchor.TOP) : SduiCollectionLayout

    /** [minColumnWidth] があれば、列の数を幅から決める（幅が決まらない所では [columns]）。 */
    data class Grid(val columns: Int, val spacing: Double, val minColumnWidth: Double? = null) : SduiCollectionLayout {
        /** 決め打ちの列の数。[columns] はコアが 1〜12 に収めるが、0 列の並びを作らないよう念のため 1 以上にする。 */
        val fixedColumns: Int get() = maxOf(columns, 1)
    }
}

/** 項目どうしの間隔（頭・末尾と項目の間も同じ。仕様 14.1 節）。 */
internal val SduiCollectionLayout.spacing: Double
    get() = when (this) {
        is SduiCollectionLayout.List -> spacing
        is SduiCollectionLayout.Grid -> spacing
    }

/**
 * Lazy の並びで描けるか。Lazy の並びは、スクロールする向き（grid は列を割る幅も）に大きさの上限が無いと例外を投げる。
 * 描けないとき（`scroll` の中・横の `list` の項目の中など。仕様では置かないもの）は、スクロールさせずに全部を並べる（壊れても落ちない）。
 */
internal fun SduiCollectionLayout.canBeLazy(boundedWidth: Boolean, boundedHeight: Boolean): Boolean = when (this) {
    is SduiCollectionLayout.List -> if (axis == SduiAxis.HORIZONTAL) boundedWidth else boundedHeight
    is SduiCollectionLayout.Grid -> boundedWidth && boundedHeight
}

/** 自分でスクロールする `grid` の列。`minColumnWidth` があれば、幅からコアが決めた数にする（仕様 14.1 節）。 */
internal fun SduiCollectionLayout.Grid.cells(): GridCells = minColumnWidth?.let { SduiMinWidthCells(it, spacing) } ?: GridCells.Fixed(fixedColumns)

/** [minColumnWidth]（dp）以上の同じ幅の列。列の数は、画素に丸める前の間隔 [gap]（dp）で決める（スクロールしない `grid`・`row` と同じ数にする）。余りの画素は前の列から 1 つずつ配る（`GridCells.Fixed` と同じ）。 */
internal data class SduiMinWidthCells(val minColumnWidth: Double, val gap: Double) : GridCells {
    override fun Density.calculateCrossAxisCellSizes(
        availableSize: Int,
        spacing: Int,
    ): List<Int> {
        val width = availableSize.toDp().value.toDouble()
        val count = SduiFlowLayout.columns(width, gap, minColumnWidth)?.count ?: 1
        val cells = maxOf(0, availableSize - spacing * (count - 1))
        return List(count) { cells / count + if (it < cells % count) 1 else 0 }
    }
}
