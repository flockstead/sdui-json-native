package io.github.flockstead.sdui.core.action

import io.github.flockstead.sdui.core.JsonPath
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.document.SduiAction
import io.github.flockstead.sdui.core.document.SduiActionList
import io.github.flockstead.sdui.core.document.SduiStatePath

/**
 * アクション列の 1 回の実行で数えるもの・今いる所・`state` に書いたもの。
 *
 * [SduiChainActivity.settled] が、保存する `state` から「この列が後で書き直すつもりの、途中の値」（送信中の印など）を外すのに使う
 * （仕様 2.1 節）。[named] は名前付きアクション（`call` の先もこれから書く所に数える）。
 */
internal class SduiRunningChain(private val named: Map<String, SduiActionList>) {
    /** 実行したアクションの数。 */
    var count = 0

    /** 上限に達した。以降は `finally` も含めて何も実行しない（報告は 1 回だけ）。 */
    var exhausted = false

    /** 実行している列と、その何番目にいるか。 */
    class Frame(val list: SduiActionList) {
        var index = -1
        var inFinally = false
    }

    /** `setState` の 1 回。[path] は JSON に書いた書き先、[target] は実際に書いたパス。[before] は、取り消された列の元の値を引き継ぐことがある。 */
    class Write(val sequence: Long, val path: SduiStatePath, val target: JsonPath, var before: JsonValue, val after: JsonValue)

    /** 外側から順の、実行している列（分岐・`onSuccess`・`call` の先に入るたびに積む）。 */
    val frames = ArrayList<Frame>()
    val writes = ArrayList<Write>()

    /** 失敗した：失敗は外側の列に伝わるので、どの列も今の並びの残りはもう実行しない（まだの `finally` は実行する）。 */
    fun skipRest() {
        for (frame in frames) frame.index = if (frame.inFinally) frame.list.finally.size else frame.list.steps.size
    }

    /** まだ書き直す所の残っている書き込み（これからの `setState` が、同じ所に書きうるもの）。 */
    fun unsettled(): List<Write> {
        if (writes.isEmpty()) return emptyList()
        val pending = pending()
        return writes.filter { write -> pending.any { reaches(it, write) } }
    }

    private fun reaches(path: SduiStatePath, write: Write): Boolean = path == write.path ||
        (path is SduiStatePath.Fixed && SduiChainActivity.overlaps(path.path, JsonPath(write.target.segments.drop(1))))

    /** これから実行しうる `setState` の書き先。 */
    private fun pending(): List<SduiStatePath> {
        val found = ArrayList<SduiStatePath>()
        val called = HashSet<String>()

        fun collect(list: SduiActionList) {
            for (action in list.steps + list.finally) {
                if (action is SduiAction.SetState) found += action.path
                branches(action).forEach(::collect)
                if (action is SduiAction.Call && called.add(action.name)) named[action.name]?.let(::collect)
            }
        }
        for (frame in frames) {
            val rest = if (frame.inFinally) frame.list.finally.drop(frame.index + 1) else frame.list.steps.drop(frame.index + 1)
            collect(SduiActionList(steps = rest, finally = if (frame.inFinally) emptyList() else frame.list.finally))
        }
        // 返事を待っているアクションは、どちらの分岐にも進みうる（進んだら、その列が上に積まれる）。
        val top = frames.lastOrNull()
        val waiting = top?.let { if (it.inFinally) it.list.finally else it.list.steps }?.getOrNull(top.index)
        if (waiting != null) branches(waiting).forEach(::collect)
        return found
    }

    private fun branches(action: SduiAction): List<SduiActionList> = when (action) {
        is SduiAction.If -> listOf(action.then, action.otherwise)
        is SduiAction.Request -> listOf(action.onSuccess, action.onFailure)
        is SduiAction.Custom -> listOf(action.onSuccess, action.onFailure)
        is SduiAction.Alert -> action.buttons.map { it.onTap }
        else -> emptyList()
    }
}
