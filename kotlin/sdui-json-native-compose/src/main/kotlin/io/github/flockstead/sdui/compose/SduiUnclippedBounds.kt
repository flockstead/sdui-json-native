package io.github.flockstead.sdui.compose

import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.layout.LayoutCoordinates

/**
 * 描いた枠を囲む四角（描く木の根の座標。親の枠で切り抜かない）。傾けた・縮めた枠（`rotation` など）の中では、左上の点と元の大きさを
 * 組み合わせると実際に描いた所からずれるので、4 つの角から作る（SwiftUI の `frame(in: .global)` と同じ）。
 * `localBoundingBoxOf` は、幅か高さが 0 の枠（`row` の中の `spacer` など）の位置を捨てて 0 を返すので使わない。
 */
internal fun LayoutCoordinates.unclippedBoundsInRoot(): Rect = cornersBounds(::localToRoot)

/** [unclippedBoundsInRoot] を窓の座標にしたもの。 */
internal fun LayoutCoordinates.unclippedBoundsInWindow(): Rect = cornersBounds(::localToWindow)

private inline fun LayoutCoordinates.cornersBounds(map: (Offset) -> Offset): Rect {
    val right = size.width.toFloat()
    val bottom = size.height.toFloat()
    val a = map(Offset.Zero)
    val b = map(Offset(right, 0f))
    val c = map(Offset(0f, bottom))
    val d = map(Offset(right, bottom))
    return Rect(minOf(a.x, b.x, minOf(c.x, d.x)), minOf(a.y, b.y, minOf(c.y, d.y)), maxOf(a.x, b.x, maxOf(c.x, d.x)), maxOf(a.y, b.y, maxOf(c.y, d.y)))
}
