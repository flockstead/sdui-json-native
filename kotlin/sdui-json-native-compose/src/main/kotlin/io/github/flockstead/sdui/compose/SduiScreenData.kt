package io.github.flockstead.sdui.compose

import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.SduiIssueReporter
import io.github.flockstead.sdui.core.SduiStore
import io.github.flockstead.sdui.core.action.SduiActionResult
import io.github.flockstead.sdui.core.action.SduiDataFetcher
import io.github.flockstead.sdui.core.data.SduiDataScope
import io.github.flockstead.sdui.core.data.SduiDataSources
import io.github.flockstead.sdui.core.document.SduiDataSource
import io.github.flockstead.sdui.core.expression.SduiFunctions
import io.github.flockstead.sdui.core.expression.SduiStrings
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch

/**
 * 1 画面のデータソース（[SduiScreenModel.data]）。画面の `data` のものと、ノードに書いた `data` のもの（仕様 11.1 節）を持つ。
 * いつ読むか・どう書くかはコアの [SduiDataSources] が決める。Swift の `SduiScreenData` と同じ。
 */
internal class SduiScreenData(
    private val store: SduiStore,
    /** 画面の `data`。作ったときに取得前の値（`initial`）を [store] に書く。 */
    screen: Map<String, SduiDataSource>,
    private val scope: CoroutineScope,
    /** データソースの `request` を評価する関数（作ったときのものを使い続ける）。 */
    private val functions: SduiFunctions,
    /** 今の、アプリの fetcher・文言の表・報告先。 */
    private val services: () -> SduiDataServices,
    /** 画面の `data` の、1 ページ目が別の `request` の結果に替わった（[SduiDataSources.onReplaced]）。 */
    onReplaced: (String) -> Unit,
) {
    /** データソースの報告。作るのは描画の流れの中なので、次の順番で今の報告先に流す。 */
    private val report: SduiIssueReporter = { issue -> scope.launch { services().issueReporter?.invoke(issue) } }

    /** データソースが引く、今の文言の表。 */
    private val strings = SduiStrings { key -> services().strings.string(key) }

    /** 画面の `data` のデータソース（`data` が無ければ作らない）。 */
    private val screen: SduiDataSources? = if (screen.isEmpty()) null else create(screen).also { it.onReplaced = onReplaced }

    /** ノードの `data` のデータソースと、作ったときの一時スコープ。 */
    private class Node(val sources: SduiDataSources, val locals: Map<String, JsonValue>)

    /** ノードに書いた `data` のデータソース（持ち主のノードごと。初めて描くときに作る）。 */
    private val nodes = HashMap<String, Node>()

    /** 出ているノード（[startNode] から [stopNode] まで）。 */
    private val shown = HashSet<String>()

    /** 出ていないノード（まだ出ていないものも。古い順）。[MAX_HIDDEN_NODE_DATA] 個を超えた分は、新しいノードを作るときに捨てる（行が入れ替わり続ける一覧で増え続けないように）。 */
    private val hidden = LinkedHashSet<String>()

    /** 構成の変更（回転など）で外れたノード。新しいコンポジションで出直さなければ、最初のフレームの後に止める。 */
    private val paused = HashSet<String>()

    /** `refreshInterval` の取得し直しを止めているか（仕様 11.3 節。後から作るノードのデータソースにも渡す）。 */
    var refreshPaused: Boolean = false
        set(value) {
            field = value
            screen?.refreshPaused = value
            nodes.values.toList().forEach { it.sources.refreshPaused = value }
        }

    private fun create(
        sources: Map<String, SduiDataSource>,
        owner: String? = null,
        outer: SduiDataScope = SduiDataScope(),
        locals: Map<String, JsonValue> = emptyMap(),
        location: String = "data",
    ) = SduiDataSources(
        store = store,
        sources = sources,
        currentFetcher = { services().dataFetcher },
        scope = scope,
        functions = functions,
        report = report,
        owner = owner,
        dataScope = outer,
        locals = locals,
        location = location,
        strings = strings,
    )

    /** 画面が出た。画面の `data` を読む（ノードの `data` は [startNode] で読む）。 */
    fun start() {
        screen?.start()
    }

    /** 画面が隠れた。画面の `data` の取得を止める（ノードの `data` は [stopNode] で止める）。 */
    fun stop() {
        screen?.stop()
    }

    /** 画面を閉じた。取得を取り消し、待っているアクションには失敗を返す。 */
    fun close() {
        screen?.close()
        nodes.values.forEach { it.sources.close() }
    }

    /** アクションの `source` の [name] を、その場所から見える `data` の範囲で引く。見つからない・隠された名前なら `null`。 */
    private fun target(name: String, dataScope: SduiDataScope): Pair<SduiDataSources, String>? = when (val target = dataScope.target(name)) {
        null -> null
        is SduiDataScope.Target.Screen -> screen?.to(name)
        is SduiDataScope.Target.Node -> nodes[target.owner]?.sources?.to(target.name)
    }

    /** `reload` アクションを、その場所から見える `data` の範囲（[dataScope]）で引く。見つからない・隠された名前なら `NotHandled`。 */
    suspend fun reload(name: String, dataScope: SduiDataScope): SduiActionResult =
        target(name, dataScope)?.let { (sources, source) -> sources.reload(source) } ?: SduiActionResult.NotHandled

    /** `loadMore` アクション（引き方は [reload] と同じ。仕様 11.2 節）。 */
    suspend fun loadMore(name: String, dataScope: SduiDataScope): SduiActionResult =
        target(name, dataScope)?.let { (sources, source) -> sources.loadMore(source) } ?: SduiActionResult.NotHandled

    /** `setData` アクション（引き方は [reload] と同じ。仕様 11.5 節）。 */
    fun write(name: String, value: JsonValue, dataScope: SduiDataScope): SduiActionResult =
        target(name, dataScope)?.let { (sources, source) -> sources.write(source, value) } ?: SduiActionResult.NotHandled

    /** 既定のプレースホルダの「もう一度」。[reload] を画面のスコープで走らせ、結果は待たない（失敗はデータソースの `error` に出る）。 */
    fun retry(name: String, dataScope: SduiDataScope) {
        scope.launch { reload(name, dataScope) }
    }

    /**
     * [owner] のノードの `data` のデータソースを作り、取得前の値を書く。`request` はそのノードの外側の範囲（[outer]）と
     * 一時スコープ（[locals]）で評価する。報告の場所は `<location>.<名前>`。
     * 同じ [locals] なら 2 回目からは何もしない。項目（`item`・`index`）が替わったら作り直し、出ていればすぐ読む。式に付けた名前（`let`）の
     * 値だけが変わったときは作り直さず、次の取得から [currentLocals] で評価し直した値を使う（仕様 11.1 節）。
     * 購読を始めた後に初めて描いたノードは、取得前の値を書いたことで、その名前を読むノードを 1 回描き直す（同じノードでは繰り返さない）。
     */
    fun prepareNode(owner: String, sources: Map<String, SduiDataSource>, outer: SduiDataScope, locals: Map<String, JsonValue>, location: String, currentLocals: ((Map<String, JsonValue>) -> Map<String, JsonValue>)? = null) {
        if (sources.isEmpty()) return
        if (owner !in shown) hide(owner)
        val current = nodes[owner]
        if (current != null) {
            if (JsonValue.Object(current.locals - "let").strictlyEquals(JsonValue.Object(locals - "let"))) {
                current.sources.locals = locals
                current.sources.currentLocals = currentLocals
                return
            }
            current.sources.close()
        }
        val created = create(sources, owner, outer, locals, location)
        created.currentLocals = currentLocals
        created.refreshPaused = refreshPaused
        nodes[owner] = Node(created, locals)
        repeat(hidden.size - MAX_HIDDEN_NODE_DATA) {
            val oldest = hidden.first()
            hidden -= oldest
            // アクションが結果を待っているものは残し、次の機会に見直す。
            if (nodes[oldest]?.sources?.discard() == false) hidden += oldest else nodes -= oldest
        }
        if (owner in shown) created.start()
    }

    /** 出ていないノードの一番新しいものにする。 */
    private fun hide(owner: String) {
        hidden -= owner
        hidden += owner
    }

    /** [owner] のノードが出た。 */
    fun startNode(owner: String) {
        paused -= owner
        hidden -= owner
        shown += owner
        nodes[owner]?.sources?.start()
    }

    /** [owner] のノードが消えた（読み終えた結果は残す）。 */
    fun stopNode(owner: String) {
        paused -= owner
        shown -= owner
        hide(owner)
        nodes[owner]?.sources?.stop()
    }

    /** [owner] のノードが構成の変更・上に開いたモーダルで外れた。取得は続け、新しいコンポジションで出直さなければ止める（[stopPausedNodes]）。 */
    fun pauseNode(owner: String) {
        if (owner in shown) paused += owner
    }

    /** [pauseNode] で預かったままのノードがあるか。 */
    val hasPausedNodes: Boolean get() = paused.isNotEmpty()

    /** [pauseNode] で預かったまま出直していないノードを止める（[waits] のものは預かったままにする）。 */
    fun stopPausedNodes(waits: (String) -> Boolean = { false }) {
        for (owner in paused.filterNot(waits)) stopNode(owner)
    }
}

/** 画面のデータソースが呼ぶアプリの設定（[SduiSettings] のうち、データソースが使うものだけ）。 */
internal data class SduiDataServices(
    val dataFetcher: SduiDataFetcher? = null,
    val strings: SduiStrings = SduiStrings(),
    val issueReporter: SduiIssueReporter? = null,
)

/** 覚えておく、消えたノードの `data` の数の上限（仕様 11.1 節。SwiftUI と同じ）。 */
internal const val MAX_HIDDEN_NODE_DATA = 1_000
