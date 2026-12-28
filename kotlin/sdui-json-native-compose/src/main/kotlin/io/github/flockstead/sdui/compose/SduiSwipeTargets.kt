package io.github.flockstead.sdui.compose

import io.github.flockstead.sdui.core.action.SduiActionResult
import io.github.flockstead.sdui.core.component.SduiSwipeDirection

/**
 * 画面の中で `swipeCard`（仕様 14.4 節）が払える、重ねたカード（`swipeCards`）。出ている間 `id` で入る。
 * 画面のモデル（[SduiScreenModel]）が持つ。Swift の `SduiSwipeTargets` と同じ。
 *
 * - 次の描画を待ってから払う（同じ列の前の `setState` で戻したカードも払えるように）。
 * - 飛ばし始めたら `Handled`。カードが無い・残りが無い・飛ばしている途中・画面が見えていないなら `NotHandled`。
 */
internal class SduiSwipeTargets : SduiShownTargets<SduiSwipeTargets.Swiper>() {
    /** 飛ばし始めたら `true`。 */
    fun interface Swiper {
        fun swipe(direction: SduiSwipeDirection): Boolean
    }

    /** 次の描画を待ってから、今出ている [target] のいちばん上のカードを [direction] へ飛ばす。 */
    suspend fun swipe(target: String, direction: SduiSwipeDirection): SduiActionResult = afterFrame {
        if (shown(target)?.swipe(direction) == true) SduiActionResult.Handled() else SduiActionResult.NotHandled
    }
}
