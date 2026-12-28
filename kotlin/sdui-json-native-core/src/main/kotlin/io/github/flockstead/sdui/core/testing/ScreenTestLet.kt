package io.github.flockstead.sdui.core.testing

import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.SduiStore
import io.github.flockstead.sdui.core.document.SduiNode
import io.github.flockstead.sdui.core.expression.SduiScope

/**
 * ルートからノードまで辿ったときの `args`・`let`。入力の値を `bind` に書いた後のイベントで、今の `state` で評価し直すために覚える
 * （仕様 1.1 節。レンダラの文脈の `currentLocals` と同じ）。`item` は辿ったときの値のまま。
 */
internal class ScreenTestLet {
    private var current: ((Map<String, JsonValue>, SduiScope) -> Map<String, JsonValue>)? = null

    /** [node] に入った。[outside] は [node] の外側の一時スコープ（ノードの `data` が隠した `data` があれば、それも入る）。 */
    fun enter(node: SduiNode, outside: Map<String, JsonValue>) {
        if (!node.changesLocals) return
        val outer = current
        current = { given, base ->
            // そのノードから見える data で評価する（内側のノードの data は見えない）。
            val visible = outside[SduiStore.DATA_SCOPE]?.let { base.adding(mapOf(SduiStore.DATA_SCOPE to it)) } ?: base
            node.currentLocals(given, visible, outer?.invoke(outside, base) ?: outside)
        }
    }

    /** [locals] の `args`・`let` を、[base]（一時スコープを含まない今のスコープ）で評価し直した値に替える。 */
    fun refreshed(locals: Map<String, JsonValue>, base: SduiScope): Map<String, JsonValue> = current?.invoke(locals, base) ?: locals
}
