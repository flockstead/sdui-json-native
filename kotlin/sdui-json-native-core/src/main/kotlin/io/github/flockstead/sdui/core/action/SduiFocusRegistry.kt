package io.github.flockstead.sdui.core.action

import io.github.flockstead.sdui.core.SduiRendererApi

/**
 * 画面に描いている `textField` を、ノードの `id` で引く表（`focus` アクション。仕様 9 節）。Swift の `SduiFocusRegistry` と同じ。
 *
 * レンダラは欄を描いたときに [register] で番号を受け取り、欄が消えたら [unregister] で返す。`focus` を実行するときは [target] で
 * 番号を引き、その番号の欄にフォーカスを移す。部品の中の欄は、使う側の `id` とつないだ名前（[io.github.flockstead.sdui.core.document.SduiNode.scopedId]）でも引ける。同じ `id` の欄が 2 つ以上描かれていれば、どれにも移さない（どれが選ばれるかを
 * 描いた順で決めない。`list` などの `template` の中の欄は、どの項目も同じ `id` なので選べない）。メインスレッドから使う。
 */
@SduiRendererApi
public class SduiFocusRegistry {
    /** [target] の答え。 */
    public sealed interface Target {
        /** その `id` の欄が 1 つだけある（番号）。 */
        public data class Field(val token: Int) : Target

        /** その `id` の欄が描かれていない。 */
        public data object None : Target

        /** その `id` の欄が 2 つ以上ある（数）。 */
        public data class Ambiguous(val count: Int) : Target
    }

    private var next = 1

    /** 番号 → `id` と、つないだ名前。番号は 1 から振り、返されても使い回さない。 */
    private val ids = LinkedHashMap<Int, List<String>>()

    /** [id]（部品の中なら、つないだ名前 [scopedId] も）の欄を描いた。返した番号で、消えたときに [unregister] を呼ぶ。 */
    public fun register(id: String, scopedId: String? = null): Int {
        val token = next++
        ids[token] = listOfNotNull(id, scopedId)
        return token
    }

    /** 番号 [token] の欄が消えた。知らない番号は何もしない。 */
    public fun unregister(token: Int) {
        ids.remove(token)
    }

    /** [id] という `id` かつないだ名前の欄。コードポイントの並びで比べる（正規化しない）。 */
    public fun target(id: String): Target {
        val matches = ids.filterValues { id in it }.keys
        return when (matches.size) {
            0 -> Target.None
            1 -> Target.Field(matches.first())
            else -> Target.Ambiguous(matches.size)
        }
    }

    /** 描いている欄の番号（小さい順）。フォーカスを外すときに、どの欄から外すかを見る。 */
    public val tokens: List<Int> get() = ids.keys.sorted()
}
