package io.github.flockstead.sdui.compose.navigation

import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.action.SduiActionHandler
import io.github.flockstead.sdui.core.action.SduiActionResult
import io.github.flockstead.sdui.core.action.SduiError
import io.github.flockstead.sdui.core.document.SduiAction
import io.github.flockstead.sdui.core.document.SduiPresentation

/**
 * 標準の遷移が引き受けるアクション（仕様 1.5 節）。[from] は送った画面の `id`（分からなければ `null`）。
 *
 * - `navigate`: `route` が文字列で開けるなら移る。上限なら失敗。それ以外は外側へ。
 * - `back`: [from] の画面から上を閉じる（もう閉じていれば何もしない）。最初の画面なら外側へ。[from] が無ければいちばん上を閉じる。
 *   `result` があれば、閉じた画面を `onResult` 付きで開いた画面に返す。
 * - ほかは外側へ。外側が無ければ処理しない。
 */
internal class SduiNavigationHandler(
    private val navigator: SduiNavigator,
    private val canOpen: () -> (String) -> Boolean,
    private val outer: () -> SduiActionHandler?,
    private val from: Long?,
    private val intercept: SduiNavigateIntercept? = null,
) : SduiActionHandler {
    override suspend fun handle(action: SduiAction): SduiActionResult = when (action) {
        is SduiAction.Navigate -> {
            val route = action.route.stringValue
            val intercepted = if (route != null && canOpen()(route)) intercept?.invoke(route, action.params, action.presentation) else null
            when {
                route == null || !canOpen()(route) -> forward(action)
                intercepted != null -> SduiActionResult.Handled()
                navigator.navigateInStack(route, action.params, action.presentation, action.onResult, from) -> SduiActionResult.Handled()
                else -> SduiActionResult.Failed(SduiError("navigation stack is full"))
            }
        }
        is SduiAction.Back -> {
            val entries = navigator.stack.entries
            val index = if (from == null) entries.lastIndex else entries.indexOfFirst { it.id == from }
            when {
                // もう閉じた画面から（列が残っていた）。下の画面は閉じない。
                index < 0 -> SduiActionResult.Handled()
                index == 0 -> forward(action)
                else -> {
                    val id = entries[index].id
                    // 保存からの読み戻しで onResult を失った画面が値を返したら、閉じたうえで捨てたことを報告する（仕様 1.5 節）。
                    val lost = action.result != null && navigator.stack.losesResult(id)
                    navigator.close(id, action.result)
                    if (lost) SduiActionResult.Failed(SduiError(RESULT_LOST_MESSAGE)) else SduiActionResult.Handled()
                }
            }
        }
        else -> forward(action)
    }

    private suspend fun forward(action: SduiAction): SduiActionResult = outer()?.handle(action) ?: SduiActionResult.NotHandled
}

/**
 * `navigate` を履歴に当てる前に見るもの。引き受けたら `true`（変わらなかったときも）、引き受けなければ `null`
 * （いつもどおり今の履歴に当てる）。
 */
internal typealias SduiNavigateIntercept = (route: String, params: JsonValue, presentation: SduiPresentation) -> Boolean?

/** 保存からの読み戻しで `onResult` を失った画面が値を返したときの、失敗の文言。 */
internal const val RESULT_LOST_MESSAGE: String = "the screen waiting for this result was restored; its onResult was discarded"
