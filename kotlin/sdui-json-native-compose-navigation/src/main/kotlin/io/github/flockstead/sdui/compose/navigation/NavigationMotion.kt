package io.github.flockstead.sdui.compose.navigation

import androidx.compose.animation.AnimatedContentTransitionScope
import androidx.compose.animation.ContentTransform
import androidx.compose.animation.EnterTransition
import androidx.compose.animation.ExitTransition
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.animation.togetherWith
import androidx.navigation3.ui.NavDisplay
import io.github.flockstead.sdui.core.document.SduiNavigationStack
import io.github.flockstead.sdui.core.document.SduiNavigationTransition

/**
 * 履歴の動き（`navigate` の `transition`。仕様 1.3 節）。履歴が変わるたびに、動かす画面（コアの `movingEntry`）を覚える。
 * NavDisplay は積むとき上の項目の transitionSpec、戻るとき閉じる項目の popTransitionSpec を読むので、どの項目にも
 * 覚えた画面の動きを返す同じ spec を付ける（何画面かまとめて閉じても、いちばん下の閉じた画面の動きにそろう）。
 * 予測型の戻るジェスチャーは指に付いて動く OS の動きのまま（`push` は NavDisplay の標準、`modal` は下へ払う）にする。
 * 書くのは描く途中（NavDisplay より前）なので、状態（snapshot）にしない。
 */
internal class NavigationMotion(private var last: SduiNavigationStack) {
    private var mover: SduiNavigationStack.Entry? = null

    fun update(next: SduiNavigationStack) {
        if (next == last) return
        mover = last.movingEntry(next)
        last = next
    }

    fun metadata(entry: SduiNavigationStack.Entry): Map<String, Any> =
        NavDisplay.transitionSpec { openMotion(mover ?: entry) } +
            NavDisplay.popTransitionSpec { closeMotion(mover ?: entry) } +
            (if (entry.modal) MODAL_PREDICTIVE else emptyMap())
}

/** [entry] を開くときの動き。 */
private fun AnimatedContentTransitionScope<*>.openMotion(entry: SduiNavigationStack.Entry): ContentTransform = when (entry.transition) {
    // モーダルの画面は下から出す（下の画面は動かさない）。push は NavDisplay の標準（薄れて入れ替わる）。
    SduiNavigationTransition.STANDARD -> if (entry.modal) slideInVertically(initialOffsetY = { it }) togetherWith ExitTransition.KeepUntilTransitionsFinished else crossFade(STANDARD_FADE_MS)
    SduiNavigationTransition.NONE -> EnterTransition.None togetherWith ExitTransition.None
    SduiNavigationTransition.FADE -> crossFade(FADE_MS)
}

/** [entry] を閉じるときの動き（開いたときの逆）。 */
private fun AnimatedContentTransitionScope<*>.closeMotion(entry: SduiNavigationStack.Entry): ContentTransform = when (entry.transition) {
    SduiNavigationTransition.STANDARD -> if (entry.modal) modalClose() else crossFade(STANDARD_FADE_MS)
    SduiNavigationTransition.NONE -> EnterTransition.None togetherWith ExitTransition.None
    SduiNavigationTransition.FADE -> crossFade(FADE_MS)
}

/** NavDisplay の標準の push・pop の長さ（Navigation 3 の既定の fade と同じ）。 */
private const val STANDARD_FADE_MS = 700

/** `fade` の長さ（iOS のクロスフェードと同じ 0.22 秒）。 */
private const val FADE_MS = 220

/** 薄れて入れ替わる。 */
private fun crossFade(ms: Int): ContentTransform = fadeIn(tween(ms)) togetherWith fadeOut(tween(ms))

/** モーダルを、上に残したまま下へ動かして閉じる。 */
private fun modalClose(): ContentTransform = (EnterTransition.None togetherWith slideOutVertically(targetOffsetY = { it })).apply { targetContentZIndex = -1f }

/** 予測型の戻るジェスチャーで、モーダルを下へ払う。 */
private val MODAL_PREDICTIVE: Map<String, Any> = NavDisplay.predictivePopTransitionSpec { modalClose() }
