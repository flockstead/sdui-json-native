package io.github.flockstead.sdui.core.action

import io.github.flockstead.sdui.core.JsonPath
import io.github.flockstead.sdui.core.JsonPathException
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.SduiRendererApi
import io.github.flockstead.sdui.core.document.SduiStatePath
import io.github.flockstead.sdui.core.setting
import io.github.flockstead.sdui.core.valueAt
import kotlin.coroutines.AbstractCoroutineContextElement
import kotlin.coroutines.CoroutineContext

/**
 * 入力欄の値を書いたのが「その欄の入力の流れ」か「ほかのアクション」かを見分けるための、書き込みの記録（仕様 13.1 節）。
 *
 * アクションの列が `setState` で `state` に書くたびに、その列のゲートのキー（`onChange` なら欄ごとのキー）と書いたパスを [record] する。
 * レンダラは列を [Writer] を付けたコルーチンで実行し、ランナーが書いたときにその [Writer.chain] で記録する。
 * 欄は自分の入力を書く直前に [mark] を取っておき、`bind` の値が変わったときに [outside] で「その後に、自分の `onChange` 以外の
 * 列が `bind` に書いたか」を聞く。真なら、その値はほかのアクション（送信のボタンの `setState` など）が書いたものとみなし、変換中でも
 * 表示を合わせる（`SduiComponent.TextField.syncsDisplay`）。
 *
 * 実行中の列が書いた途中の値（送信中の印など）も覚え、保存する `state` から外す（[settled]。仕様 2.1 節。表は `schema/samples/events/unfinished.json`）。
 *
 * 見分けに覚えるのは最近の [CAPACITY] 個の書き込みだけ。表は `schema/samples/events/activity.json`。
 * メインスレッドから使う（`SduiStore` と同じ前提）。
 */
@SduiRendererApi
public class SduiChainActivity {
    /** 列を実行するコルーチンに付ける、書き込みの記録先と列のキー。 */
    public class Writer(public val activity: SduiChainActivity, public val chain: String) : AbstractCoroutineContextElement(Writer) {
        /** コンテキストから [Writer] を引くキー。 */
        public companion object Key : CoroutineContext.Key<Writer>
    }

    /** 今までに記録した書き込みの数（[mark] が返す）。 */
    private var sequence = 0L

    /** 新しい順に並べた、最近の書き込み。 */
    private val recent = ArrayDeque<Write>()

    /** 実行中の列。 */
    private val running = ArrayList<SduiRunningChain>()

    /** 取り消された列が書き残した、書き直すつもりだった値（古い順）。 */
    private val abandoned = ArrayList<SduiRunningChain.Write>()

    private class Write(val sequence: Long, val key: String, val path: JsonPath)

    /** キー [key] の列（またはその欄の入力）が `state` の [path] に書いた。 */
    public fun record(key: String, path: JsonPath) {
        sequence += 1
        // 前の列が書き残した所に書いた。同じ所を続きの列が書いたなら、[wrote] が元の値を引き継ぐ。
        replaced = abandoned.filter { overlaps(it.target, path) }
        abandoned.removeAll(replaced)
        recent.addFirst(Write(sequence, key, path))
        if (recent.size > CAPACITY) recent.removeLast()
    }

    /** 今の位置。欄が入力を書く直前に取っておく。 */
    public val mark: Long get() = sequence

    /**
     * [since] の後に、キーが [own] でない列が [path] に書いたか（[path] の中・[path] を含む所に書いたものも数える）。
     * 覚えている数を超えて書かれていたら、真（確かめられないので、合わせる側に倒す）。
     */
    public fun outside(since: Long, own: String, path: JsonPath): Boolean {
        for (write in recent) {
            if (write.sequence <= since) break
            if (write.key != own && overlaps(write.path, path)) return true
        }
        val oldest = recent.lastOrNull()?.sequence ?: (sequence + 1)
        return sequence > since && oldest > since + 1
    }

    /** 直前の [record] が書き替えた、[abandoned] の値。 */
    private var replaced: List<SduiRunningChain.Write> = emptyList()

    internal fun begin(chain: SduiRunningChain) {
        running += chain
    }

    /** 列が終わった。取り消されたなら、書き直すつもりだった値を覚えておく（[CAPACITY] 個まで）。 */
    internal fun end(chain: SduiRunningChain, cancelled: Boolean) {
        running -= chain
        if (!cancelled) return
        // 取り消した列は、次の列が書いた後に終わることがある（返事を待つ処理が取り消しにすぐ応えない）。
        // 続きの列に元の値を引き継がせるので、新しい順に見る（同じ所に何度か書いていても、最初に書く前まで戻れる）。
        abandoned += chain.unsettled().reversed().filter { !passed(it, chain) }
        abandoned.sortBy { it.sequence }
        while (abandoned.size > CAPACITY) abandoned.removeAt(0)
    }

    /**
     * 列 [chain] の書いた [write] の上に、ほかの列・入力がもう書いたか。書いた列がまだ途中なら、元の値を引き継がせる。
     * 覚えている数より前の書き込みは確かめられないので、書いたとみなす（今の値のまま保存する）。
     */
    private fun passed(write: SduiRunningChain.Write, chain: SduiRunningChain): Boolean {
        val own = chain.writes.mapTo(HashSet()) { it.sequence }
        val later = (running.flatMap { it.writes } + abandoned)
            .filter { it.sequence > write.sequence && it.target == write.target }.minByOrNull { it.sequence }
        if (later != null && later.before == write.after) later.before = write.before
        val oldest = recent.lastOrNull()?.sequence ?: return false
        return oldest > write.sequence ||
            recent.any { it.sequence > write.sequence && it.sequence !in own && overlaps(it.path, write.target) }
    }

    /** 列 [chain] の `setState` が [target] に書いた（[record] のすぐ後に呼ぶ）。 */
    internal fun wrote(chain: SduiRunningChain, path: SduiStatePath, target: JsonPath, before: JsonValue, after: JsonValue) {
        // 取り消された列（連打で始め直したなど）が残した値の上に書いたなら、その列が書く前の値を元の値にする。
        // 同じ所に何度か書いた列なら、新しい順にたどって、最初に書く前まで戻る。
        val origin = replaced.foldRight(before) { left, value -> if (left.target == target && left.after == value) left.before else value }
        chain.writes += SduiRunningChain.Write(sequence, path, target, origin, after)
    }

    /**
     * 保存する `state`。実行中（か、途中で取り消された）列が書いた値のうち、その列がこれから書き直しうるもの（`busy: true` を書いて
     * 返事を待っているなど）を、書く前の値に戻す。プロセスが作り直されると列は続かないので、そのまま保存すると戻す人がいなくなるため。
     * その後にほかの列・入力が別の値を書いていれば、触らない（仕様 2.1 節）。
     */
    public fun settled(state: JsonValue): JsonValue {
        var settled = state
        val writes = running.flatMap { it.unsettled() } + abandoned
        for (write in writes.sortedByDescending { it.sequence }) {
            val path = JsonPath(write.target.segments.drop(1))
            if (settled.valueAt(path) != write.after) continue
            settled = try {
                settled.setting(write.before, path)
            } catch (_: JsonPathException) {
                // 値が同じなら書ける所なので、ここには来ない想定。来たら今の値のまま保存する。
                settled
            }
        }
        return settled
    }

    public companion object {
        /** 片方がもう片方の前の部分（同じも含む）か。 */
        internal fun overlaps(a: JsonPath, b: JsonPath): Boolean = a.segments.zip(b.segments).all { (x, y) -> x == y }

        /** 覚えておく書き込みの数。これより古い書き込みは、聞かれたら「ほかの列が書いた」とみなす（合わせる側に倒す）。 */
        public const val CAPACITY: Int = 32
    }
}
