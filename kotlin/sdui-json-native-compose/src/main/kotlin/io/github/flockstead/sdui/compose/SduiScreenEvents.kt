package io.github.flockstead.sdui.compose

import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.action.SduiActionRunner
import io.github.flockstead.sdui.core.action.SduiChainActivity
import io.github.flockstead.sdui.core.action.SduiEndReachedGate
import io.github.flockstead.sdui.core.action.SduiEventGate
import io.github.flockstead.sdui.core.document.SduiActionList
import io.github.flockstead.sdui.core.document.SduiConcurrency
import io.github.flockstead.sdui.core.document.SduiScreenLoadState
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/**
 * 1 画面のイベントの列を走らせる（[SduiScreenModel.events]）。いつ走らせるか・捨てるかは、コアの [SduiEventGate]（連打・`debounceMs`）と
 * [SduiEndReachedGate]（一覧の端）が決め、ここは決まったことを [scope] で行う。Swift の `SduiScreenEvents` と同じ。
 *
 * どのメソッドもメインスレッド（[scope] のディスパッチャ）から呼ぶ。
 */
internal class SduiScreenEvents(
    /** 列とタイマーを走らせる所。画面を閉じると取り消される。 */
    private val scope: CoroutineScope,
    /** 画面を閉じても取り消さない列を走らせる所（[outlivesScreen]）。 */
    private val lastingScope: CoroutineScope,
    /** 列の `state` への書き込みを残す所。 */
    private val activity: SduiChainActivity,
    /** 利用者の操作のイベントが来たことを伝える。 */
    private val touched: () -> Unit,
) {
    /** 走らせる列と、走らせ方。 */
    private class Chain(
        val list: SduiActionList,
        /** 報告の場所（`body.children.0.onTap`）。 */
        val location: String,
        /** ゲートと実行中の列を見分けるキー（テンプレートの項目ごとに別）。 */
        val key: String,
        val locals: Map<String, JsonValue>,
        val runner: SduiActionRunner,
    )

    /** 一覧の端の判定（`onEndReached`・`onStartReached`）。描いている行がある間だけ持つ。 */
    private class EndReached(
        var gate: SduiEndReachedGate,
        /** 列の一時スコープ。前の列が書いた `state` で評価し直してからやり直すので、列を始めるたびに呼ぶ。 */
        var locals: () -> Map<String, JsonValue>,
    ) {
        /** 添字を今描いている行の印（[slot] → 行）。 */
        val owners = HashMap<Int, Any>()

        /** 端の判定が覚える添字（[SduiEndReachedGate] と同じく、先頭は末尾から数える）。 */
        fun slot(index: Int, count: Int): Int = if (gate.edge == SduiEndReachedGate.Edge.END) index else count - 1 - index
    }

    private val gates = HashMap<String, SduiEventGate>()

    /** 一覧の端の判定（キーは [gates] と同じ）。 */
    private val endReached = HashMap<String, EndReached>()

    /** 実行中の列とタイマー。 */
    private val jobs = HashMap<String, Job>()
    private val origin = System.nanoTime()

    /**
     * イベント（[location] は `body.children.0.onTap`）が来た。`concurrency`・`debounceMs` に従って実行する。
     * [gateKey] はゲートと実行中の列を見分けるキー（テンプレートの項目ごとに別。[location] は報告の場所）。
     */
    fun trigger(
        list: SduiActionList,
        location: String,
        gateKey: String,
        locals: Map<String, JsonValue>,
        runner: SduiActionRunner,
    ) {
        if (SduiScreenLoadState.isUserEvent(location.substringAfterLast('.'))) touched()
        step(Chain(list, location, gateKey, locals, runner), SduiEventGate::trigger)
    }

    /** [trigger] と同じ。今のイベントを受け付けたかを返す（実行中で `concurrency: "drop"` に捨てられたら偽）。 */
    fun triggerAccepted(list: SduiActionList, location: String, gateKey: String, locals: Map<String, JsonValue>, runner: SduiActionRunner): Boolean {
        trigger(list, location, gateKey, locals, runner)
        return gates[gateKey]?.droppedLast != true
    }

    /**
     * 引っ張って更新（`onRefresh`。仕様 14.1 節）。ふつうのイベントと同じゲートで列を実行し、そのゲートが空くまで
     * （実行中の列と debounce の待ちが無くなるまで）待つ。インジケータはこの間出し続ける。実行中にもう一度引っ張っても、
     * `concurrency` に従う（既定の `drop` なら何もせず、今の実行が終わるまで待つ）。
     * 待ちは短い間隔で見に行く（SwiftUI と同じ）。呼んだ側のコルーチンが取り消されたら（画面が閉じた）、またはモデルを破棄したら
     * 待つのをやめる。列は画面のモデルが持つので、呼んだ側が取り消されても続く。
     */
    suspend fun refresh(
        list: SduiActionList,
        location: String,
        gateKey: String,
        locals: Map<String, JsonValue>,
        runner: SduiActionRunner,
    ) {
        trigger(list, location, gateKey, locals, runner)
        awaitRefresh(gateKey)
    }

    /** [refresh] の列がまだ終わっていないか（端末の回転などで作り直した画面が、インジケータを出し直すために見る）。 */
    fun isRefreshing(gateKey: String): Boolean = scope.isActive && gates[gateKey]?.isBusy == true

    /** 走っている [refresh] の列が終わるまで待つ。破棄したモデルでは列が走らず、ゲートも空かないので、そこで待つのをやめる。 */
    suspend fun awaitRefresh(gateKey: String) {
        while (isRefreshing(gateKey)) delay(REFRESH_POLL_MS)
    }

    /**
     * 一覧の項目が描かれた。末尾（[edge] が START なら先頭）に近づいたら（[SduiEndReachedGate]）
     * `onEndReached`（`onStartReached`）の列を実行する（仕様 14.1 節）。
     */
    fun itemAppeared(
        index: Int,
        count: Int,
        threshold: Int,
        edge: SduiEndReachedGate.Edge,
        list: SduiActionList,
        location: String,
        gateKey: String,
        locals: () -> Map<String, JsonValue>,
        runner: SduiActionRunner,
        owner: Any,
    ) {
        val end = endReached.getOrPut(gateKey) { EndReached(SduiEndReachedGate(threshold, edge), locals) }
        end.locals = locals
        if (end.gate.threshold != threshold || end.gate.edge != edge) end.gate = SduiEndReachedGate(threshold, edge)
        end.owners[end.slot(index, count)] = owner
        if (end.gate.appeared(index, count)) step(Chain(list, location, gateKey, locals(), runner), SduiEventGate::trigger)
    }

    /** 作り直し・モーダルで外れていた項目が、別の行（[owner]）として出直した。端の判定はそのままにし、添字の行だけを替える。 */
    fun itemResumed(index: Int, count: Int, gateKey: String, owner: Any) {
        endReached[gateKey]?.run { owners[slot(index, count)] = owner }
    }

    /**
     * 一覧の項目が消えた。その添字を今描いている行（[owner]）が別なら何もしない。行を隠すと残った行の添字がずれ、行は 1 つずつ
     * 「前の添字で消えた・新しい添字で出た」を伝えるので、印が無いと、隣の行が入れたばかりの添字まで消える（Swift のコアの `owner` と同じ）。
     */
    fun itemDisappeared(index: Int, count: Int, gateKey: String, owner: Any) {
        val end = endReached[gateKey] ?: return
        val slot = end.slot(index, count)
        if (end.owners[slot] !== owner) return
        end.owners -= slot
        end.gate.disappeared(index, count)
        // 1 つも描いていなければ、出直したときに初めから判定しても同じ。行が入れ替わる一覧の中の一覧で増え続けないように捨てる。
        if (end.owners.isEmpty()) endReached -= gateKey
    }

    /** 今走っている列とタイマーの数（テスト用）。 */
    val runningCount: Int get() = jobs.size

    /** 覚えているイベントと端の判定の数（テスト用。消えた行の分が増え続けないこと）。 */
    val rememberedEventCount: Int get() = gates.size + endReached.size

    /** 画面を閉じて [scope] を取り消した後に、列とタイマーの表を空にする。 */
    fun clear() {
        jobs.clear()
    }

    /**
     * [chain] のゲートを [advance] で 1 つ進めて、決まったことを行う。一覧の端の列が捨てられたら（前の列がまだ走っている。`debounceMs` が
     * あれば期限のとき）、端の判定に伝えて、列が終わったときに見直させる。
     */
    private fun step(chain: Chain, advance: (SduiEventGate, Long) -> List<SduiEventGate.Effect>) {
        val gate = gates.getOrPut(chain.key) { SduiEventGate(chain.list) }
        val effects = advance(gate, now())
        if (gate.droppedLast) endReached[chain.key]?.gate?.dropped()
        apply(effects, chain)
    }

    private fun apply(effects: List<SduiEventGate.Effect>, chain: Chain) {
        for (effect in effects) {
            when (effect) {
                is SduiEventGate.Effect.Start -> {
                    val name = "${chain.key}#${effect.id}"
                    put(name, lasting = outlivesScreen(chain.key)) {
                        // 入力欄が「ほかのアクションが書いた値か」を見分けるため、この列の書き込みをキーで残す（仕様 13.1 節）。
                        withContext(SduiChainActivity.Writer(activity, chain.key)) { chain.runner.run(chain.list, chain.location, chain.locals) }
                        jobs.remove(name)
                        finished(effect.id, chain)
                    }
                }
                is SduiEventGate.Effect.Cancel -> jobs.remove("${chain.key}#${effect.id}")?.cancel()
                is SduiEventGate.Effect.Schedule -> {
                    val name = "${chain.key}#timer"
                    val wait = maxOf(effect.at - now(), 0L)
                    put(name) {
                        delay(wait)
                        jobs.remove(name)
                        step(chain, SduiEventGate::tick)
                    }
                }
            }
        }
    }

    /** [chain] の列 [id] が終わった。 */
    private fun finished(id: Long, chain: Chain) {
        val key = chain.key
        gates[key]?.let {
            apply(it.finished(id), chain)
            // 覚えることの無いゲートは捨てる（行が入れ替わる一覧で増え続けないように）。`replace` は、取り消した列が後から終わって番号を取り違えるので残す。
            if (!it.isBusy && it.concurrency == SduiConcurrency.DROP) gates -= key
        }
        // 端で捨てられた列があれば、まだ端が描かれているうちに実行し直す。
        val end = endReached[key] ?: return
        if (end.gate.idle()) step(Chain(chain.list, chain.location, key, end.locals(), chain.runner), SduiEventGate::trigger)
    }

    /** [name] で列を走らせる。同じ名前のものがあれば取り消す。表に入れてから始める（すぐ終わっても表に残らない）。 */
    private fun put(name: String, lasting: Boolean = false, body: suspend () -> Unit) {
        val job = (if (lasting) lastingScope else scope).launch(start = CoroutineStart.LAZY) { body() }
        // 捨てた後の画面の列・タイマーは始まらないので、表に残さない。
        if (job.isCancelled) return
        jobs.put(name, job)?.cancel()
        job.start()
    }

    /**
     * 画面を閉じても取り消さない列か（`onDisappear` のゲート。キーの終わりはイベントの名前）。走り出した列だけで、
     * `debounceMs` で待っている間に閉じたものは捨てる。
     */
    private fun outlivesScreen(key: String): Boolean = key.endsWith("#onDisappear")

    /** ゲートに渡す、単調な時計のミリ秒。 */
    private fun now(): Long = (System.nanoTime() - origin) / 1_000_000
}

/** 引っ張って更新で、列が終わったかを見に行く間隔（ミリ秒。SwiftUI と同じ）。 */
private const val REFRESH_POLL_MS = 50L
