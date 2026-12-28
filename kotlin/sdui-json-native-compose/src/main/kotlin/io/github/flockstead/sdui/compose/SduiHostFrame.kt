package io.github.flockstead.sdui.compose

import androidx.compose.ui.layout.IntrinsicMeasurable
import androidx.compose.ui.layout.IntrinsicMeasureScope
import androidx.compose.ui.layout.LayoutModifier
import androidx.compose.ui.layout.Measurable
import androidx.compose.ui.layout.MeasureResult
import androidx.compose.ui.layout.MeasureScope
import androidx.compose.ui.unit.Constraints

/**
 * 画面の中身のいちばん外に掛け、アプリの置き場所との間を取り持つ。
 *
 * - 測るときに、アプリがくれた大きさの上限を [onMeasured] に渡す（描くときは分からない）。
 * - アプリが固有の大きさ（`IntrinsicSize`）を問うたとき、中に `list`・`scroll` などがあると Compose は答えられず例外を投げる。サーバの
 *   JSON を替えただけでアプリが落ちないように、0 と答えて [onUnknownSize] に知らせる。画面の中に入れ子にした画面では null にして、
 *   例外をそのまま通す（外の画面の `row`・`column` が「見積もれない」の合図に使う。`SduiHuggingLinear.kt`）。
 */
internal class SduiHostFrame(
    private val onMeasured: (Constraints) -> Unit,
    private val onUnknownSize: (() -> Unit)?,
) : LayoutModifier {
    override fun MeasureScope.measure(measurable: Measurable, constraints: Constraints): MeasureResult {
        onMeasured(constraints)
        val placeable = measurable.measure(constraints)
        return layout(placeable.width, placeable.height) { placeable.place(0, 0) }
    }

    override fun IntrinsicMeasureScope.minIntrinsicWidth(measurable: IntrinsicMeasurable, height: Int): Int =
        known { measurable.minIntrinsicWidth(height) }

    override fun IntrinsicMeasureScope.maxIntrinsicWidth(measurable: IntrinsicMeasurable, height: Int): Int =
        known { measurable.maxIntrinsicWidth(height) }

    override fun IntrinsicMeasureScope.minIntrinsicHeight(measurable: IntrinsicMeasurable, width: Int): Int =
        known { measurable.minIntrinsicHeight(width) }

    override fun IntrinsicMeasureScope.maxIntrinsicHeight(measurable: IntrinsicMeasurable, width: Int): Int =
        known { measurable.maxIntrinsicHeight(width) }

    private inline fun known(size: () -> Int): Int = try {
        size()
    } catch (unknown: IllegalStateException) {
        if (onUnknownSize == null) throw unknown
        onUnknownSize()
        0
    }
}
