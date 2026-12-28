package io.github.flockstead.sdui.compose

import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.layout

/**
 * 幅の上限が無い所（横の `scroll` の中など）では、中身（文字と印）の幅にする（iOS と同じ。仕様 13.1 節）。`Row` は上限が無いと
 * `weight` の子に幅を渡さず、文字が消える・1 字ずつ縦に折れるため。[hugs]（`width: hug`）なら、上限のある所でも中身の幅にし、
 * 入りきらなければ使ってよい幅で止める。
 */
internal fun Modifier.hugsContentWidth(hugs: Boolean): Modifier =
    layout { measurable, constraints ->
        // とても長い文字の幅は Constraints で表せずに落ちるので、上限で止める。
        val width =
            if (constraints.hasBoundedWidth && !hugs) {
                null
            } else {
                val widest = if (constraints.hasBoundedWidth) constraints.maxWidth else MAX_CONSTRAINT_PX
                measurable.maxIntrinsicWidth(constraints.maxHeight).coerceAtMost(widest).coerceAtLeast(constraints.minWidth)
            }
        val placeable = measurable.measure(if (width == null) constraints else constraints.copy(minWidth = width, maxWidth = width))
        layout(placeable.width, placeable.height) { placeable.placeRelative(0, 0) }
    }

/** 横に広がる入力の幅。[hugs]（`width: hug`）なら広げない（中身の幅は [hugsContentWidth] が決める）。 */
internal fun Modifier.fillsWidth(hugs: Boolean): Modifier = if (hugs) this else fillMaxWidth()
