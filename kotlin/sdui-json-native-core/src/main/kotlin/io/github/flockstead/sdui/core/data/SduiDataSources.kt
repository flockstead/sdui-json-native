package io.github.flockstead.sdui.core.data

import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.SduiIssue
import io.github.flockstead.sdui.core.SduiIssueReporter
import io.github.flockstead.sdui.core.SduiRendererApi
import io.github.flockstead.sdui.core.SduiStore
import io.github.flockstead.sdui.core.action.SduiActionResult
import io.github.flockstead.sdui.core.action.SduiDataFetcher
import io.github.flockstead.sdui.core.action.SduiError
import io.github.flockstead.sdui.core.document.SduiDataSource
import io.github.flockstead.sdui.core.document.SduiLet
import io.github.flockstead.sdui.core.document.SduiNode
import io.github.flockstead.sdui.core.document.SduiNowClock
import io.github.flockstead.sdui.core.expression.SduiBinding
import io.github.flockstead.sdui.core.expression.SduiFunctions
import io.github.flockstead.sdui.core.expression.SduiScope
import io.github.flockstead.sdui.core.expression.SduiStrings
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Job
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.drop
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch

/**
 * 画面のデータソースを読み込み、結果を Store の `data.<名前>` に書きます。
 *
 * 状態の移り変わりは [SduiDataSourceState] が決め、この型はその指示どおりに取得を始める・取り消すだけです。
 * - [start]（画面が表示された）で `onAppear` のデータソースを読み、`reloadOn` のパスの購読を始める。
 * - [stop]（画面が消えた）で、取得と購読をすべて止める。
 * - [reload] を [io.github.flockstead.sdui.core.action.SduiActionRunner] の `reload` に渡すと、`reload` アクションが取得の完了を待つ。
 * - [loadMore] を `loadMore` に渡すと、続きのページ（`paging`）を読んで前の値の後ろにつなぐ。
 * - `refreshInterval` を書いたデータソースは、表示中、前の取得が終わってからその秒数ごとに取得し直す（11.3 節）。
 *
 * 取得と購読は [scope] の中で走らせます。メインスレッドで動く画面のスコープを渡し、どの関数もメインスレッドから呼んでください。
 * 画面を閉じるときは、[scope] を取り消す前に [stop] を呼んでください（待っている `reload` を返すため）。
 * ノードに書いた `data` なら、[owner] にそのノード（[SduiDataScope.entering] と同じ文字列）を、[dataScope] に
 * そのノードの外側の範囲を、[locals] にそのノードの一時スコープ（`item`・`index`）を、[location] に `<ノード>.data` を
 * 渡します。値は `nodeData.<owner>.<名前>` に書かれ、`request` は外側の範囲と一時スコープで評価します
 * （同じノードの兄弟や自分の結果は見えない）。報告の場所は `<location>.<名前>` です。
 * 決まりは `docs/spec/schema-v1.md` の 11 節にあります。
 */
@SduiRendererApi
public class SduiDataSources(
    private val store: SduiStore,
    private val sources: Map<String, SduiDataSource>,
    /**
     * 取得のたびに呼んで、その時の fetcher を使う（レンダラが、アプリが今渡しているものを使うため）。`null` を返したら、
     * その取得は `no fetcher` の失敗と `dataSourceFailed` の報告になる（仕様 11 節）。
     */
    private val currentFetcher: () -> SduiDataFetcher?,
    private val scope: CoroutineScope,
    private val functions: SduiFunctions = SduiFunctions(),
    private val report: SduiIssueReporter? = null,
    /** ノードの `data` なら、そのノード（[SduiDataScope] の owner）。画面の `data` なら `null`。 */
    private val owner: String? = null,
    /** `request` を評価する範囲（ノードの `data` なら、そのノードの外側の範囲）。 */
    private val dataScope: SduiDataScope = SduiDataScope(),
    locals: Map<String, JsonValue> = emptyMap(),
    /** 報告の場所の前置き（画面なら `data`、ノードなら `<ノード>.data`）。 */
    private val location: String = "data",
    /** `t(key, 値…)` が引く文言の表（16 節）。 */
    private val strings: SduiStrings = SduiStrings(),
) {
    /** いつも [fetcher] を使う（`null` なら `no fetcher` の失敗）。ほかの引数は主のコンストラクタと同じ。 */
    public constructor(
        store: SduiStore,
        sources: Map<String, SduiDataSource>,
        fetcher: SduiDataFetcher?,
        scope: CoroutineScope,
        functions: SduiFunctions = SduiFunctions(),
        report: SduiIssueReporter? = null,
        owner: String? = null,
        dataScope: SduiDataScope = SduiDataScope(),
        locals: Map<String, JsonValue> = emptyMap(),
        location: String = "data",
        strings: SduiStrings = SduiStrings(),
    ) : this(
        store = store,
        sources = sources,
        currentFetcher = { fetcher },
        scope = scope,
        functions = functions,
        report = report,
        owner = owner,
        dataScope = dataScope,
        locals = locals,
        location = location,
        strings = strings,
    )

    /**
     * `request` を評価するときの一時スコープ（`list` の `template` の中なら `item`・`index`、囲むノードと自分の `let`）。
     * 替えただけでは取得し直さず、次の取得から使う（`let` の名前の値だけが変わったとき。仕様 11.1 節）。
     */
    public var locals: Map<String, JsonValue> = locals

    /** [locals] の `args`・`let` を今の値にしたものを返す（[SduiNode.currentLocals]）。取得のたびに呼ぶ。`null` なら [locals] のまま。 */
    public var currentLocals: ((Map<String, JsonValue>) -> Map<String, JsonValue>)? = null

    private val names = sources.keys.sorted()
    private val states = sources.mapValues { (_, source) -> SduiDataSourceState(source) }

    /** `request` を一度だけ構文解析したもの。 */
    private val requests = sources.mapValues { (name, source) ->
        SduiBinding.compile(source.request, "$location.$name.request", report)
    }

    /** 式の `refreshInterval` を一度だけ構文解析したもの（式で書いたデータソースだけ）。 */
    private val refreshIntervals = sources.mapNotNull { (name, source) ->
        source.refreshIntervalExpression?.let { name to SduiBinding.compile(it, "$location.$name.refreshInterval", report) }
    }.toMap()
    private var started = false

    /** [close] した。もう何も読まない。 */
    private var closed = false
    private val fetches = mutableMapOf<String, Pair<Long, Job>>()

    /**
     * 1 ページ目の値が、前に出していた値と違う `request` の結果に替わった（並べ替え・絞り込みを変えて取り直したなど）ときに、
     * そのデータソースの名前で呼ぶ。値を Store に書いた後に呼ぶ。同じ `request` の取り直し（`reload`・引っ張って更新・
     * `refreshInterval`）、続きのページ、最初の値では呼ばない。レンダラは、その値を読む `list`・`grid` を先頭に戻す（仕様 14.1 節）。
     */
    public var onReplaced: ((name: String) -> Unit)? = null

    /** 1 ページ目の最新の取得の番号（古い取得の結果で [onReplaced] を呼ばないため）。 */
    private val latestFetch = mutableMapOf<String, Long>()

    /** 最新の 1 ページ目の取得が `refreshInterval` で始めたものか（`request` が `env.now` などで毎回変わっても、先頭に戻さない）。 */
    private val refreshFetches = mutableSetOf<String>()

    /** `refreshInterval` の取得し直しを始めている間だけ真（その間に始まった取得を [refreshFetches] に入れる）。 */
    private var refreshing = false

    /** 今出している 1 ページ目の値を取ったときの `request`（評価した値）。 */
    private val shownRequests = mutableMapOf<String, JsonValue>()

    /** 続きのページの取得（11.2 節）。1 ページ目の取得とは別に持つ。 */
    private val moreFetches = mutableMapOf<String, Pair<Long, Job>>()
    private val watches = mutableListOf<Job>()

    /** 最後の取得を始めた時点の `reloadOn` の各パスの値。 */
    private val fetchedWatched = mutableMapOf<String, List<JsonValue>>()

    /** 今出している値を取り始めた（読む前に `setData` が書いた）時点の `reloadOn` の各パスの値（[hasOldConditions]）。 */
    private val shownWatched = mutableMapOf<String, List<JsonValue>>()

    /** `reload` アクションの待ち。データソースの次の結果（成功・失敗・停止）か、待つ側の取り消しで外れる。 */
    private val waiters = mutableMapOf<String, MutableList<CompletableDeferred<SduiActionResult>>>()

    /** `loadMore` アクションの待ち。続きのページの結果（成功・失敗・取り消し）か、待つ側の取り消しで外れる。 */
    private val moreWaiters = mutableMapOf<String, MutableList<CompletableDeferred<SduiActionResult>>>()

    /** 続きの取得中に、1 ページ目から読み直した回数。 */
    private val moreRestarts = mutableMapOf<String, Int>()

    /**
     * アプリが前面にいないなどで、`refreshInterval` の取得し直しを止めておくか（仕様 11.3 節）。レンダラが決める。
     * 真の間は時が来ても取得せず、偽に戻すと、前の取得が終わった時から測った残りを待つ（もう時が来ていればすぐ取得し直す）。
     * 実行中の取得・購読と `reload`・`reloadOn` は止めない。
     */
    public var refreshPaused: Boolean = false
        set(value) {
            if (field == value) return
            field = value
            for (name in names) scheduleRefresh(name, states.getValue(name))
        }

    /** `refreshInterval` の時を測る時計（テストで差し替える）。 */
    internal var refreshClock: SduiRefreshClock = SduiSystemRefreshClock()

    /** 1 ページ目の取得が最後に終わった時刻（[refreshClock] の秒）。 */
    private val settledAt = mutableMapOf<String, Double>()

    /** 最後に見た [SduiDataSourceState.settledCount]（入れ子の apply でも、終わりを 1 回だけ数える）。 */
    private val seenSettled = mutableMapOf<String, Int>()

    /** 取得し直すまで待っている `Job`。 */
    private val refreshTimers = mutableMapOf<String, Job>()

    /** 取得し直すのを待っているデータソースの数（テスト用）。 */
    internal val refreshWaitingCount: Int get() = refreshTimers.size

    /** 待っている `reload`・`loadMore` の数。 */
    internal val waitingCount: Int get() = waiters.values.sumOf { it.size } + moreWaiters.values.sumOf { it.size }

    /** 購読している `reloadOn` のパスの数（テスト用）。 */
    internal val watchingCount: Int get() = watches.size

    init {
        // 作った時点で、各データソースの data.<名前> に取得前の値（status: idle・initial）を書く。
        store.batch { for (name in names) store.setData(states.getValue(name).published, name, owner) }
    }

    /** 画面が表示された。`onAppear` のデータソースを読み、`reloadOn` の購読を始める。[stop] を挟まない 2 回目は何もしない。 */
    public fun start() {
        if (started || closed) return
        started = true
        for (name in names) {
            val changed = hasOldConditions(name)
            apply(name) { it.start(changedWhileStopped = changed) }
            watch(name)
        }
    }

    /**
     * もう使わない（画面を閉じた・ノードの項目が替わって作り直した）。[stop] に加えて、アクションが待っている取得も取り消し、
     * 待ちを失敗で返す。この後の [start]・[reload]・[loadMore] は何も読まない（[reload]・[loadMore] は `Failed`（stopped）を返す）。
     */
    public fun close() {
        stop()
        closed = true
        (fetches.values + moreFetches.values).forEach { (_, job) -> job.cancel() }
        fetches.clear()
        moreFetches.clear()
        for (name in names) {
            settle(name, SduiActionResult.Failed(SduiError("stopped")))
            settleMore(name, SduiActionResult.Failed(SduiError("stopped")))
        }
    }

    /** ノードごと捨てる（[close] に加えて、Store に書いた結果も消す）。アクションが結果を待っていれば何もせず偽を返す（仕様 11 節）。 */
    public fun discard(): Boolean {
        if (waitingCount > 0) return false
        close()
        owner?.let(store::removeNodeData)
        return true
    }

    /**
     * 画面が消えた。取得と購読を止める。`reload`・`loadMore` アクションが待っている取得だけは、結果が届くまで続ける
     * （待つ列は止まらない。仕様 11 節）。
     */
    public fun stop() {
        started = false
        watches.forEach { it.cancel() }
        watches.clear()
        // 待ちは apply(stop) でもやめるが、どの状態でも残さない。
        refreshTimers.values.forEach { it.cancel() }
        refreshTimers.clear()
        for (name in names) apply(name) { it.stop() }
    }

    /**
     * `reload` アクション。取得し直し、その結果を待ちます。知らない名前なら `NotHandled`。
     * 待つ側（アクションの実行）が取り消されたら、取得は続けたまま、待ちだけを外して `CancellationException` で抜ける。
     * 画面のスコープが取り消し済み（画面を捨てた後）なら、待たずに `Failed`（stopped）を返す。
     */
    public suspend fun reload(name: String): SduiActionResult {
        if (name !in states) return SduiActionResult.NotHandled
        // 画面のスコープが取り消し済みなら、取得は始まらず結果も来ない。待たずに失敗で返す（仕様 11 節。閉じた画面の onDisappear）。
        if (closed || !scope.isActive) return SduiActionResult.Failed(SduiError("stopped"))
        val waiter = CompletableDeferred<SduiActionResult>()
        waiters.getOrPut(name) { mutableListOf() } += waiter
        apply(name) { it.reload() }
        try {
            return waiter.await()
        } finally {
            waiters[name]?.remove(waiter)
        }
    }

    /**
     * `loadMore` アクション（一覧の `onEndReached` から呼ぶもの）。続きのページを取得し、その結果を待ちます。
     *
     * 続きのページを取得中なら、新しく読まずにその結果を待つ（2 回押しても 1 回だけ読み、どちらも同じ結果で続く）。
     * 取得中に 1 ページ目から読み直すことになったら、読み直した後の続きを読む（失敗したらその結果で終わる）。
     * 読まない（`paging` が無い・表示されていない・1 ページ目を取得中・続きが無い）ときは、待たずに `Handled`（今の値）を返す。
     * 知らない名前なら `NotHandled`。続きのページの失敗は `Failed`。待つ側が取り消されたら、取得は続けたまま抜ける。
     */
    public suspend fun loadMore(name: String): SduiActionResult {
        while (true) {
            val restarts = moreRestarts[name]
            val result = loadMoreOnce(name)
            if (moreRestarts[name] == restarts || result !is SduiActionResult.Handled) return result
        }
    }

    private suspend fun loadMoreOnce(name: String): SduiActionResult {
        val state = states[name] ?: return SduiActionResult.NotHandled
        if (closed) return SduiActionResult.Failed(SduiError("stopped"))
        // 待ちを先に登録してから取得を始める（reload と同じ）。その場で走るディスパッチャ（Dispatchers.Main.immediate）だと、
        // 取得が apply の中で終わる（すぐ失敗する）ことがあり、後から登録した待ちには結果が返らない（仕様 11.2 節）。
        val waiter = CompletableDeferred<SduiActionResult>()
        moreWaiters.getOrPut(name) { mutableListOf() } += waiter
        try {
            if (!state.loadingMore) {
                apply(name) { it.loadMore() }
                // 読まなかった（続きが無いなど）。読んで、その場で終わったなら待ちに結果が入っている。
                if (!state.loadingMore && !waiter.isCompleted) return SduiActionResult.Handled(state.value)
            }
            return waiter.await()
        } finally {
            moreWaiters[name]?.remove(waiter)
            // 1 ページ目から読み直すことになって、`reload` の待ちに移っていることがある。
            waiters[name]?.remove(waiter)
        }
    }

    /** `setData` アクション。値を替えて `data.<名前>` に書く（仕様 11.5 節）。知らない名前なら `NotHandled`。 */
    public fun write(name: String, value: JsonValue): SduiActionResult {
        if (states[name] == null) return SduiActionResult.NotHandled
        if (closed) return SduiActionResult.Failed(SduiError("stopped"))
        shownWatched.getOrPut(name) { watchedValues(name) }
        val refetches = states[name]?.status == SduiDataSourceState.Status.ERROR && hasOldConditions(name)
        // 取り直す `request` が書いた値を読めるように、取得を始める前に値を置く。
        apply(name, publishesFirst = true) { it.write(value) }
        if (refetches) apply(name) { it.changed() }
        return SduiActionResult.Handled(value)
    }

    /** 今出している値（取得中か、まだ値が無ければ最後の取得）を取り始めた後に、`reloadOn` のどれかが変わったか（仕様 11 節）。 */
    private fun hasOldConditions(name: String): Boolean {
        val loading = states[name]?.status == SduiDataSourceState.Status.LOADING
        val from = shownWatched[name].takeUnless { loading } ?: fetchedWatched[name] ?: return false
        return !JsonValue.Array(from).strictlyEquals(JsonValue.Array(watchedValues(name)))
    }

    private fun apply(name: String, publishesFirst: Boolean = false, transition: (SduiDataSourceState) -> List<SduiDataSourceState.Effect>) {
        val state = states[name] ?: return
        // 取り消しを聞かない取得の返事が、閉じた後に来ても捨てる（作り直したデータソースの値に上書きしない）。
        if (closed) return
        val before = state.status
        val wasLoadingMore = state.loadingMore
        val effects = transition(state)
        if (publishesFirst) store.setData(state.published, name, owner)
        // 1 ページ目から読み直すので、続きのページの取得を取り消した。待ちは読み直した結果で返す。その場で走るディスパッチャでは
        // 下の Fetch の中で読み直しが終わるので、始める前に移す。
        val restarted = wasLoadingMore && !state.loadingMore && effects.any { it is SduiDataSourceState.Effect.Cancel }
        if (restarted) {
            moreRestarts[name] = (moreRestarts[name] ?: 0) + 1
            moreWaiters.remove(name)?.let { waiters.getOrPut(name) { mutableListOf() } += it }
        }
        for (effect in effects) {
            when (effect) {
                is SduiDataSourceState.Effect.Cancel -> {
                    fetches[name]?.let { (id, job) ->
                        if (id == effect.id) {
                            job.cancel()
                            fetches.remove(name)
                        }
                    }
                    moreFetches[name]?.let { (id, job) ->
                        if (id == effect.id) {
                            job.cancel()
                            moreFetches.remove(name)
                        }
                    }
                }
                is SduiDataSourceState.Effect.Fetch ->
                    if (state.isLoadingMore(effect.id)) {
                        moreFetches[name] = effect.id to startMoreFetch(name, effect.id, state.page(effect.id))
                    } else {
                        fetches[name] = effect.id to startFetch(name, effect.id)
                    }
            }
        }
        store.setData(state.published, name, owner)
        if (wasLoadingMore && !state.loadingMore && !restarted) {
            val error = state.moreError
            when {
                error != null -> {
                    if (state.pageInvalid) {
                        report?.invoke(
                            SduiIssue(
                                SduiIssue.Code.DATA_SOURCE_FAILED,
                                "${this.location}.$name.paging.items",
                                "the page has no items array at the paging.items path",
                            ),
                        )
                    }
                    settleMore(name, SduiActionResult.Failed(error))
                }
                else -> settleMore(name, SduiActionResult.Handled(state.value))
            }
        }
        // 取得が終わったとき（loading から抜けたとき）だけ、待っている reload に返す。
        if (before == SduiDataSourceState.Status.LOADING) {
            when (state.status) {
                SduiDataSourceState.Status.SUCCESS -> settle(name, SduiActionResult.Handled(state.value))
                SduiDataSourceState.Status.ERROR ->
                    settle(name, SduiActionResult.Failed(state.error ?: SduiError("failed")))
                else -> Unit
            }
        }
        // 待ちに結果を返してから、次の読み直しを待つ（すぐ動くディスパッチャで、時が来ていた refresh が
        // この出来事の結果より先に走らない）。
        scheduleRefresh(name, state)
    }

    /**
     * `refreshInterval` の待ちを合わせる。取得が終わったら測り直し、待つ条件から外れたら（取得を始めた・消えた）やめる。
     * 表示し直したときは、前の取得が終わった時から測るので、もう時が来ていればすぐ取得し直す。
     */
    private fun scheduleRefresh(name: String, state: SduiDataSourceState) {
        if (state.settledCount != (seenSettled[name] ?: 0)) {
            seenSettled[name] = state.settledCount
            settledAt[name] = refreshClock.now()
            refreshTimers.remove(name)?.cancel()
            evaluateRefreshInterval(name, state)
        }
        val delay = state.refreshDelay.takeUnless { refreshPaused } ?: run {
            refreshTimers.remove(name)?.cancel()
            return
        }
        if (name in refreshTimers) return
        val clock = refreshClock
        val wait = ((settledAt[name] ?: clock.now()) + delay - clock.now()).coerceAtLeast(0.0)
        // 登録してから動かす（すぐ動くディスパッチャでも、待ちを外してから refresh する順を保つ）。
        val job = scope.launch(start = CoroutineStart.LAZY) {
            clock.sleep(wait)
            // 差し替えられていたら（取り消しを見ない時計でも）何もしない。
            if (refreshTimers[name] !== coroutineContext[Job]) return@launch
            refreshTimers.remove(name)
            // 待っている間に式の読む値が変わっていれば（届いた・止める条件になった）、その間隔で決め直す。
            states[name]?.let { evaluateRefreshInterval(name, it) }
            refreshing = true
            try {
                apply(name) { it.refresh() }
            } finally {
                refreshing = false
            }
        }
        refreshTimers[name] = job
        job.start()
    }

    /**
     * 式の `refreshInterval` を今の Store で評価し直し、[SduiDataSourceState.currentRefreshInterval] に書く（仕様 11.3 節）。
     * `null`・0 以下なら止める。数で書いたデータソースは何もしない。
     */
    private fun evaluateRefreshInterval(name: String, state: SduiDataSourceState) {
        val binding = refreshIntervals[name] ?: return
        val evaluation = currentScope()
        val issues = mutableListOf<SduiIssue>()
        state.currentRefreshInterval = SduiDataSource.resolveRefreshInterval(
            binding.evaluate(evaluation, report),
            "${this.location}.$name.refreshInterval",
            issues,
        )
        issues.forEach { report?.invoke(it) }
    }

    /** 今の Store と一時スコープで `request`・`refreshInterval` を評価する範囲。 */
    private fun currentScope(): SduiScope = store.scope(functions, dataScope, strings).adding(currentLocals?.invoke(locals) ?: locals)

    /** fetcher の無い取得を失敗にする（仕様 11 節）。 */
    private fun failWithoutFetcher(name: String, id: Long, location: String): Job {
        report?.invoke(SduiIssue(SduiIssue.Code.DATA_SOURCE_FAILED, location, "no fetcher for data source"))
        return scope.launch { apply(name) { it.failed(id, SduiError("no fetcher")) } }
    }

    /**
     * 取得の失敗を JSON に出すエラーにする。[SduiError] でなければ、プラットフォームで文言が変わるので固定の文言にし、中身は報告する。
     */
    private fun failure(e: Exception, location: String): SduiError = e as? SduiError ?: SduiError("request failed").also {
        report?.invoke(SduiIssue(SduiIssue.Code.DATA_SOURCE_FAILED, location, "fetch failed: $e"))
    }

    /** 続きのページの取得。`request` を `page` を足した範囲で評価し、1 回きりの `fetch` で読む（購読はしない）。 */
    private fun startMoreFetch(name: String, id: Long, page: JsonValue): Job {
        val location = "${this.location}.$name"
        val evaluation = currentScope().adding(mapOf("page" to page))
        val request = requests[name]?.evaluate(evaluation, report) ?: JsonValue.Null
        val fetcher = currentFetcher() ?: return failWithoutFetcher(name, id, location)
        return scope.launch {
            val value = try {
                fetcher.fetch(request)
            } catch (e: Exception) {
                // 取り消し（stop・取得し直し）なら CancellationException で抜ける。
                currentCoroutineContext().ensureActive()
                val error = failure(e, location)
                apply(name) { it.failed(id, error) }
                return@launch
            }
            // 取り消しに応じない fetch（コールバックを suspendCoroutine で包んだものなど）が、止めた後に返しても捨てる（仕様 11 節）。
            currentCoroutineContext().ensureActive()
            apply(name) { it.succeeded(id, value) }
        }
    }

    private fun startFetch(name: String, id: Long): Job {
        val location = "${this.location}.$name"
        var evaluation = currentScope()
        // ページ送りの 1 ページ目。`${page.cursor}` は null、`${page.index}` は 0。
        states[name]?.takeIf { it.paging != null }?.let { evaluation = evaluation.adding(mapOf("page" to it.page(id))) }
        val request = requests[name]?.evaluate(evaluation, report) ?: JsonValue.Null
        latestFetch[name] = id
        fetchedWatched[name] = watchedValues(name)
        if (refreshing) refreshFetches += name else refreshFetches -= name
        val fetcher = currentFetcher() ?: return failWithoutFetcher(name, id, location)
        return scope.launch {
            var received = false
            try {
                val stream = fetcher.values(request)
                if (stream == null) {
                    val value = fetcher.fetch(request)
                    // 取り消しに応じない fetch が、止めた・取得し直した後に返しても捨てる（仕様 11 節。Swift と同じ）。
                    currentCoroutineContext().ensureActive()
                    apply(name) { it.succeeded(id, value) }
                    shown(name, id, request)
                    return@launch
                }
                stream.collect { value ->
                    val first = !received
                    received = true
                    apply(name) { it.received(id, value) }
                    // 続けて流れる値は同じ request なので比べない。
                    if (first) shown(name, id, request)
                    // 足せなかった値（mode が append。仕様 11.4 節）は報告して、足し直した値で続ける。
                    states[name]?.appendProblem?.let { problem ->
                        report?.invoke(SduiIssue(SduiIssue.Code.DATA_SOURCE_FAILED, location, problem))
                    }
                }
            } catch (e: Exception) {
                // 取り消し（stop・取得し直し）なら CancellationException で抜ける。
                currentCoroutineContext().ensureActive()
                val error = failure(e, location)
                apply(name) { it.failed(id, error) }
                return@launch
            }
            // 取り消しの後に終わった列は、何も報告しない（Swift と同じ）。
            currentCoroutineContext().ensureActive()
            if (!received) {
                report?.invoke(SduiIssue(SduiIssue.Code.DATA_SOURCE_FAILED, location, "fetcher finished without a value"))
            }
            apply(name) { it.finished(id) }
        }
    }

    /** 番号 [id] の取得の値を出した。前に出していた値と `request` が違えば [onReplaced] を呼ぶ。 */
    private fun shown(name: String, id: Long, request: JsonValue) {
        if (latestFetch[name] != id) return
        fetchedWatched[name]?.let { shownWatched[name] = it }
        val fromRefresh = name in refreshFetches
        val before = shownRequests.put(name, request)
        if (!fromRefresh && before != null && !before.strictlyEquals(request)) onReplaced?.invoke(name)
    }

    /** `reloadOn` の各パスの今の値（`env` を丸ごと見張るときは、進む `env.now` を除く）。 */
    private fun watchedValues(name: String): List<JsonValue> =
        sources[name]?.reloadOn.orEmpty().map { SduiNowClock.watched(store.value(it), it) }

    /** `reloadOn` のパスを購読し、変わったら `changed` を送る（最初に流れる今の値は変化ではないので飛ばす）。 */
    private fun watch(name: String) {
        for (path in sources[name]?.reloadOn.orEmpty()) {
            // すぐに購読を始める（start の直後の変化を取りこぼさない）。
            watches += scope.launch(start = CoroutineStart.UNDISPATCHED) {
                // env を丸ごと見張るときは、進む env.now を除いて比べる（SduiNowClock.watched）。
                store.values(path).map { SduiNowClock.watched(it, path) }.distinctUntilChanged { a, b -> a.strictlyEquals(b) }.drop(1)
                    .collect { apply(name) { it.changed() } }
            }
        }
    }

    private fun settleMore(name: String, result: SduiActionResult) {
        moreWaiters.remove(name)?.forEach { it.complete(result) }
    }

    private fun settle(name: String, result: SduiActionResult) {
        waiters.remove(name)?.forEach { it.complete(result) }
    }
}
