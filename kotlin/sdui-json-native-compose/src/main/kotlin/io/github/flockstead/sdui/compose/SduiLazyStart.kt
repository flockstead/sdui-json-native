package io.github.flockstead.sdui.compose

import androidx.compose.foundation.clipScrollableContainer
import androidx.compose.foundation.gestures.Orientation
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.layout
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.Dp

/**
 * 始まりの余白の無い Lazy の並び（`scroll`・`list`・`grid`）を、前へ 1 画素広げて枠の外へ出す。並びの始まりの余白を 1 画素
 * （[sduiPixel]）にして組で使う。中身の位置と、スクロールできる長さは変わらない。
 *
 * 始まりの余白が無い Lazy の並びは、先頭の高さ 0 の項目（`visible` が偽の子・中身のまだ無い `async` や画像）を「上へ通り過ぎた」と
 * みなし、次の項目の位置を保つ。そのまま先頭の項目に中身が出ると、画面の上の外に置かれて見えない（SwiftUI では見える）。
 * 余白があれば通り過ぎない。
 *
 * [end] なら後ろへも同じだけ広げる（終わりの余白も 1 画素にする）。余白が無いと、末尾に高さ 0 の項目が残るとき、もう動かせなくても
 * `canScrollForward` が真になる。
 */
internal fun Modifier.sduiLazyStart(orientation: Orientation, end: Boolean = false): Modifier {
    val vertical = orientation == Orientation.Vertical
    val extra = if (end) 2 else 1
    return clipScrollableContainer(orientation).layout { measurable, constraints ->
        val placeable = measurable.measure(if (vertical) constraints.longer(height = extra) else constraints.longer(width = extra))
        val width = placeable.width - if (vertical) 0 else extra
        val height = placeable.height - if (vertical) extra else 0
        layout(width, height) { if (vertical) placeable.place(0, -1) else placeable.placeRelative(-1, 0) }
    }
}

/** 1 画素の長さ。 */
internal val sduiPixel: Dp
    @Composable get() = with(LocalDensity.current) { 1.toDp() }

/** [sduiLazyStart] の並びで貼り付いた見出し（キーが [key]）を、枠の外の 1 画素から枠の端へ戻す長さ（px）。 */
internal fun LazyListState.pinnedShift(key: Any): Float {
    val pinned = layoutInfo.beforeContentPadding == 1 && layoutInfo.visibleItemsInfo.any { it.key == key && it.offset == -1 }
    return if (pinned) 1f else 0f
}

private fun Constraints.longer(
    width: Int = 0,
    height: Int = 0,
): Constraints = Constraints(
    minWidth + width,
    if (hasBoundedWidth) maxWidth + width else maxWidth,
    minHeight + height,
    if (hasBoundedHeight) maxHeight + height else maxHeight,
)
