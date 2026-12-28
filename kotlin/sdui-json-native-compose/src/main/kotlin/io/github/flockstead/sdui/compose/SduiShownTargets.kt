package io.github.flockstead.sdui.compose

import androidx.compose.runtime.withFrameNanos
import io.github.flockstead.sdui.core.action.SduiActionResult
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.async
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive

/**
 * アクションが `id` で指す、今出ている部品の表（[SduiScrollTargets]・[SduiSwipeTargets]）。Swift の `SduiShownTargets` と同じ。
 *
 * - 同じ `id` のものが 2 つ以上出ていれば、後に出たものを指す。それが消えたら、まだ出ている中で後に出たものに戻る。
 * - どのメソッドもメインスレッドから呼ぶ。
 */
internal abstract class SduiShownTargets<Handler : Any> {
    private class Entry<Handler>(val token: Any, val handler: Handler)

    /** `id` ごとの、出た順の並び（最後のものを指す）。 */
    private val entries = mutableMapOf<String, MutableList<Entry<Handler>>>()

    /** 見えている画面の、描画の時計を持つ scope（`SduiView` が入れる）。描いていない・選んでいないタブの画面なら `null`。 */
    var frames: CoroutineScope? = null

    /** [id] の部品が出た。いちばん後に出たものにする。 */
    fun register(id: String, token: Any, handler: Handler) {
        val list = entries.getOrPut(id) { mutableListOf() }
        list.removeAll { it.token === token }
        list += Entry(token, handler)
    }

    /** [id] の部品が消えた。ほかのもの（[token] が違う）は残す。 */
    fun unregister(id: String, token: Any) {
        val list = entries[id] ?: return
        list.removeAll { it.token === token }
        if (list.isEmpty()) entries.remove(id)
    }

    /** [id] で指すもの。出ていなければ `null`。 */
    protected fun shown(id: String): Handler? = entries[id]?.lastOrNull()?.handler

    /**
     * 次の描画（書いた state の描き直しと配置）が済むまで待ってから、[act] を [frames] の中で走らせる。
     * 待っている間に画面が消えたら（[frames] が終わったら）`NotHandled`。列そのものが取り消されたら、そのまま取り消す。
     */
    protected suspend fun afterFrame(act: () -> SduiActionResult): SduiActionResult {
        val frames = frames ?: return SduiActionResult.NotHandled
        val acted = frames.async {
            // 1 つ目の描画で描き直し・配置が進み、2 つ目の描画の頭では、その配置が済んでいる。
            withFrameNanos { }
            withFrameNanos { }
            act()
        }
        return try {
            acted.await()
        } catch (e: CancellationException) {
            // 列が取り消されたなら、待っている分も止めて取り消す。画面が消えただけなら、動かす先が無い。
            acted.cancel()
            currentCoroutineContext().ensureActive()
            SduiActionResult.NotHandled
        }
    }
}
