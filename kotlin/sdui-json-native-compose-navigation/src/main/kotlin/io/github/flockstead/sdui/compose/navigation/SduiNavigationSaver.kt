package io.github.flockstead.sdui.compose.navigation

import android.util.Log
import androidx.compose.runtime.saveable.Saver
import androidx.compose.runtime.saveable.rememberSaveable
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.SduiStateSnapshot
import io.github.flockstead.sdui.core.document.SduiNavigationStack
import io.github.flockstead.sdui.core.document.SduiNavigationTransition
import io.github.flockstead.sdui.core.document.SduiPresentation
import io.github.flockstead.sdui.core.document.SduiSheet

/**
 * 履歴の保存の形。1 項目を `[id, route, params の正規化した JSON, 開き方, シートの高さ, 開いた側が結果を待つか, 移り方]` の 7 つの値で
 * 持つ（開き方は `presentation` の書き方。シートの高さは `medium,large` のような並びで、シートでなければ空文字。移り方は `transition` の書き方）。待っている `onResult` そのものは保存しない
 * （戻した後にその画面が値を返したら、捨てたことを報告する。仕様 1.5 節）。
 * `params` はサーバの JSON が決めるので、`route` と `params` の UTF-8 の合計が [SduiStateSnapshot.MAX_BYTES] を超えるときは
 * `params` を `null` にして保存する（保存の大きさの上限で落ちないように。ログに残す）。
 * 読めない・形の悪いものは、ログに残して最初の画面だけの履歴に戻す（`null` を返すと rememberSaveable が初めの値を使う）。
 */
internal val STACK_SAVER: Saver<SduiNavigationStack, ArrayList<Any>> = Saver(
    save = { stack -> saveStack(stack) },
    restore = { saved -> restoreStack(saved) ?: null.also { Log.w(LOG_TAG, "could not restore the navigation stack; starting from the root") } },
)

/** [STACK_SAVER] の保存。 */
internal fun saveStack(stack: SduiNavigationStack, maxBytes: Int = SduiStateSnapshot.MAX_BYTES): ArrayList<Any> {
    val params = stack.entries.map { it.params.canonicalJson }
    val size = stack.entries.sumOf { it.route.toByteArray(Charsets.UTF_8).size } + params.sumOf { it.toByteArray(Charsets.UTF_8).size }
    val keepParams = size <= maxBytes
    if (!keepParams) Log.w(LOG_TAG, "navigation params are too large to save ($size bytes); saving them as null")
    val awaiting = stack.awaitingResults
    return ArrayList<Any>().apply {
        for ((i, e) in stack.entries.withIndex()) {
            add(e.id)
            add(e.route)
            add(if (keepParams) params[i] else JsonValue.Null.canonicalJson)
            add(e.presentation.rawValue)
            add(e.sheet?.detents?.joinToString(",") { it.rawValue } ?: "")
            add(e.id in awaiting)
            add(e.transition.rawValue)
        }
    }
}

/** [STACK_SAVER] の読み戻し。形が違えば `null`。 */
internal fun restoreStack(saved: List<Any>): SduiNavigationStack? {
    if (saved.size % ENTRY_FIELDS != 0) return null
    val awaiting = HashSet<Long>()
    val entries = saved.chunked(ENTRY_FIELDS).map { item ->
        val id = item[0] as? Long ?: return null
        val route = item[1] as? String ?: return null
        val params = (item[2] as? String)?.let { text ->
            try {
                JsonValue.parse(text)
            } catch (e: Exception) {
                Log.w(LOG_TAG, "saved navigation params are unreadable", e)
                null
            }
        } ?: return null
        val opening = SduiPresentation.of(item[3] as? String ?: return null) ?: return null
        val detents = (item[4] as? String ?: return null).split(",").filter { it.isNotEmpty() }.map { SduiSheet.Detent.of(it) ?: return null }
        val awaits = item[5] as? Boolean ?: return null
        val transition = SduiNavigationTransition.of(item[6] as? String ?: return null) ?: return null
        val presentation = when (opening) {
            is SduiPresentation.Push -> SduiPresentation.Push(transition)
            is SduiPresentation.Modal -> SduiPresentation.Modal(transition)
            is SduiPresentation.Sheet -> SduiPresentation.Sheet(SduiSheet.of(detents))
            SduiPresentation.Root -> SduiPresentation.Root
        }
        if (awaits) awaiting += id
        SduiNavigationStack.Entry(id, route, params, presentation)
    }
    return SduiNavigationStack.restore(entries, awaiting)
}

/** 保存の形の 1 項目の値の数。 */
private const val ENTRY_FIELDS = 7
