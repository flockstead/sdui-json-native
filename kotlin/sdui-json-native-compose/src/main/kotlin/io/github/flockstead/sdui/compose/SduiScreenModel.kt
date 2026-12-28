package io.github.flockstead.sdui.compose

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.runtime.withFrameNanos
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import io.github.flockstead.sdui.core.JsonPath
import io.github.flockstead.sdui.core.JsonPathException
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.SduiIssue
import io.github.flockstead.sdui.core.SduiIssueReporter
import io.github.flockstead.sdui.core.SduiStore
import io.github.flockstead.sdui.core.SduiStoreException
import io.github.flockstead.sdui.core.action.SduiActionRunner
import io.github.flockstead.sdui.core.action.SduiChainActivity
import io.github.flockstead.sdui.core.action.SduiEndReachedGate
import io.github.flockstead.sdui.core.action.SduiEventGate
import io.github.flockstead.sdui.core.component.SduiHiddenScrollTargets
import io.github.flockstead.sdui.core.component.SduiListEntryCache
import io.github.flockstead.sdui.core.data.SduiDataScope
import io.github.flockstead.sdui.core.data.SduiDataSources
import io.github.flockstead.sdui.core.document.SduiActionList
import io.github.flockstead.sdui.core.document.SduiConcurrency
import io.github.flockstead.sdui.core.document.SduiDocument
import io.github.flockstead.sdui.core.document.SduiExpiry
import io.github.flockstead.sdui.core.document.SduiNowClock
import io.github.flockstead.sdui.core.document.SduiScreenLoadState
import io.github.flockstead.sdui.core.document.SduiStateReads
import io.github.flockstead.sdui.core.expression.SduiFunctions
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.util.UUID

/**
 * 1 画面の Store と、イベントの実行を持つ。Compose の再コンポーズの仕組みはこの型の中に閉じ込める（設計 10.3 節）。
 *
 * - `env` が変わったら、変わったすぐ下のキーを読むノード（[SduiNode.envReads]）の合図（[envRevisions]）だけを進める（アプリが
 *   ログイン状態などを変えるたびに、大きな画面をまるごと評価し直さない。仕様 2.2 節）。`env` の `now` だけが変わったときは
 *   [nowRevision] だけを進め、`env.now` を読むノード（[SduiNode.readsNow]）だけが描き直す（カウントダウンのある大きな画面を、
 *   毎秒まるごと評価し直さない。仕様 5.4 節）。`env` がオブジェクトでなくなったときは [revision] を進め、画面ごと描き直す（SwiftUI と同じ）。`state` が変わったときは、変わったすぐ下のキーを読むノード（[SduiNode.stateReads]）
 *   の合図（[stateRevisions]）だけを進める（スクロールの様子・絞り込みを書くたびに、大きな画面をまるごと評価し直さない。
 *   仕様 2.2 節）。`state` がオブジェクトでなくなったときは画面ごと描き直す。画面の `data` も同じく、変わったデータソースの名前を
 *   読むノード（[SduiNode.dataReads]）の合図（[dataRevisions]）だけを進める（取得のたび・`append` の流し込みのたびに、大きな画面を
 *   まるごと評価し直さない）。ノードの `data`（nodeData）も、変わったデータソースの名前（持ち主をまたいで合わせる）の合図を進める。
 * - 購読は [observe] を呼んだコルーチン（`SduiView` の `LaunchedEffect`）の間だけ張る。
 * - 画面の式が `env.now` を読むなら（[SduiDocument.readsNow]）、[tickNow] を呼んでいる間（画面が出ていてアプリが前面にいる間）、
 *   `env.now` を秒の切れ目ごとに進める（[SduiNowClock]。仕様 5.4 節）。アプリが `env` に `now` を入れていれば進めない。
 * - 画面の `data` のデータソースを持つ。作ったとき（初めて描くとき）に取得前の値（`initial`）を書き、[observe] の間だけ読む
 *   （始まるたびに `start`、終わったら `stop`。回転で外れたときは止めない。仕様 11 節）。データソースはいつも今の
 *   [services] の fetcher・文言の表・報告先を呼ぶ。式から呼べる関数は、作ったときのものを回転をまたいで使い続ける。
 * - 実行中のアクション列とタイマーはモデルの子のスコープで走らせ、[dispose]（別のドキュメントに替わった・
 *   保存されずにコンポジションから外れた・画面の履歴から外れた。[SduiModelHolder]）で取り消す。
 * - 列はコンポジションの外（フレームクロックの無いスコープ）で走る。アプリのハンドラでアニメーションをするときは、
 *   アプリのスコープで行う。
 *
 * どのメソッドもメインスレッド（[scope] のディスパッチャ）から呼ぶ。
 */
internal class SduiScreenModel(
    val document: SduiDocument,
    env: JsonValue,
    parent: CoroutineScope,
    /** プロセスの作り直しの後に戻す `state`（仕様 2.1 節）。`null` なら文書の初めの `state`。 */
    restoredState: JsonValue? = null,
    /** プロセスの作り直しの後に戻す [contentId]。`null` なら新しい中身。 */
    restoredContentId: String? = null,
    /** データソースの `request` を評価する関数（作ったときのものを使い続ける）。 */
    private val functions: SduiFunctions = SduiFunctions(),
    /** 作ったときのデータソースのためのアプリの設定。 */
    services: SduiDataServices = SduiDataServices(),
) {
    /**
     * この画面の中身の印。中身を作り直すと替わる（別の画面から戻った・回転したときはモデルが残るので同じ。プロセスの作り直しで
     * `state` を戻すときも同じ印を戻す）。スクロールの位置など、保存した値がどの中身のものかを決める。
     */
    val contentId: String = restoredContentId ?: UUID.randomUUID().toString()

    /** [document] の指紋（保存するときに初めて計算する）。 */
    val fingerprint: String by lazy(LazyThreadSafetyMode.NONE) { document.fingerprint() }

    /** 画面を閉じても取り消さない列（`onDisappear`。仕様 1.1 節）。閉じた画面の計測（`track`）を最後まで送るため。 */
    private val lastingScope = CoroutineScope(parent.coroutineContext.minusKey(Job) + SupervisorJob())

    /** この画面の列とタイマー。[dispose] で取り消す。1 本が失敗しても、ほかの列は止めない。 */
    private val job = SupervisorJob(parent.coroutineContext[Job])
    private val scope = CoroutineScope(parent.coroutineContext + job)

    /** アプリが渡した `env`（`env.now` を足す前）。 */
    private var appEnv: JsonValue = env

    // 最初の描画から env.now が見えるよう、作るときに入れる。
    val store: SduiStore = SduiStore(restoredState ?: document.state, SduiNowClock.env(env, document.readsNow, wallClock()))

    /** 列が呼ぶアプリのハンドラ。描くたびに今のものに差し替える（回転の後も続く列が、前の画面のハンドラを呼ばない）。 */
    val handler: SduiCurrentHandler = SduiCurrentHandler()

    /** `list`・`grid`・`pager` の項目を、`items`・`key` が変わらない間使い回す表（仕様 14.1 節）。 */
    val listEntries: SduiListEntryCache = SduiListEntryCache()

    /**
     * `appear` の動きを済ませたノード（[io.github.flockstead.sdui.core.data.SduiDataScope.owner] の名前）。同じ画面では一度動いたら
     * 繰り返さない（遅延描画の項目を作り直しても動かさない。仕様 1.1 節「出現の動き」）。描くのは主スレッドだけなので、読み書きもそこだけ。
     */
    val appeared: MutableSet<String> = mutableSetOf()

    /** `scrollTo` が動かせる、画面の中の並び（仕様 9 節）。並びは描いている間だけ入る。回転の後も続く列が、作り直した画面の並びを引く。 */
    val scrollTargets: SduiScrollTargets = SduiScrollTargets { SduiHiddenScrollTargets.contains(document.body, it) }

    /** `swipeCard` で払える、画面の重ねたカード。 */
    val swipeTargets: SduiSwipeTargets = SduiSwipeTargets()

    /** `focus` アクションで選べる、画面に描いている `textField`（仕様 9 節）。欄は描いている間だけ載る。 */
    val focusTargets: SduiFocusTargets = SduiFocusTargets()

    /** 画面の中の `video` のどれを再生するか（仕様 13 節「動画の再生」）。 */
    val videos: SduiVideoCoordinator = SduiVideoCoordinator()

    /** 列と入力欄の `state` への書き込み（キーはゲートのキー）。入力欄が変換中に値を合わせるかを決めるのに使う（仕様 13.1 節）。 */
    val activity: SduiChainActivity = SduiChainActivity()

    /** イベントの列を走らせる所。 */
    val events: SduiScreenEvents = SduiScreenEvents(scope, lastingScope, activity) { screenTouch?.touched() }

    /**
     * この画面を読んだ [SduiScreenView] の読み込み役に、利用者が触ったことを伝える（触った画面を、後から届いた版で作り直さないため）。
     * プロセスの作り直しの後に、初めの値と違う `state` を戻した画面は、触った後の画面として始める。
     */
    var screenTouch: SduiScreenTouch? = null
        set(value) {
            field = value
            if (value != null && restoredTouch) {
                restoredTouch = false
                value.touched()
            }
        }
    private var restoredTouch = restoredState != null && restoredState != document.state

    /**
     * データソースが呼ぶアプリの fetcher・文言の表・報告先。描くたびに今のものに差し替える。ViewModel に残るので、
     * Activity に結び付きうるほかの設定（ハンドラ以外）は持たない。
     */
    var services: SduiDataServices = services

    /**
     * 画面の `data` のキーごとの、1 ページ目が別の `request` の結果に替わった合図（[SduiDataSources.onReplaced]）。
     * その値を読む `list`・`grid` が読み、先頭に戻す（仕様 14.1 節）。
     */
    val dataResets: SduiStateRevisions = SduiStateRevisions()

    /** 画面とノードの `data` のデータソース。 */
    val data: SduiScreenData = SduiScreenData(store, document.data, scope, functions, { this.services }) { name -> dataResets.advance(listOf(name)) }

    /** 前面にいるかを見るのをやめる関数（見ていなければ `null`）。 */
    private var stopFollowing: (() -> Unit)? = null

    /** `animation` のあるノードの外枠の大きさの動きの覚え（場所ごと。[sduiSizeKindAnimation]）。 */
    private val sizeMemories = HashMap<String, SduiSizeKindMemory>()

    /** [owner] のノードの外枠の大きさの動きの覚え。描き直しや親の並べ方の作り直しをまたいで同じものを返す。 */
    fun sizeMemory(owner: String): SduiSizeKindMemory = sizeMemories.getOrPut(owner) { SduiSizeKindMemory() }

    /**
     * 構成の変更・上に開いたモーダルで外れた、`onAppear`・`onDisappear` を書いたノードと、その `onDisappear`（無ければ `null`）。新しいコンポジションで
     * 出直したら取り除き（`onAppear` を飛ばす）、出直さなければ最初のフレームの後に `onDisappear` を走らせる（仕様 1.1 節）。
     */
    private val pausedAppearances = LinkedHashMap<String, PausedAppearance>()

    private class PausedAppearance(val owner: String, val disappear: (() -> Unit)?)

    /**
     * 描いた画面に出ている Store の値（場所ごと。`state`・`data`・`env`・`nodeData`）。[markDrawn] で覚え、購読が合図を出すたびに
     * その値に置き換える。購読を張るときに比べる（[catchUp]）。
     */
    private var drawn: Map<String, JsonValue>? = null

    /** 描き直しの合図。Composable が読むと、変わったときに再コンポーズされる。 */
    var revision: Int by mutableIntStateOf(0)
        private set

    /** `env` の `now` だけが変わった合図。`env.now` を読むノードだけが読む（[SduiRenderContext.refreshing]）。 */
    var nowRevision: Int by mutableIntStateOf(0)
        private set

    /** `env` のキーごとの描き直しの合図。`env` を読むノードだけが読む（[SduiRenderContext.refreshing]）。`now` だけが進んだときは進めない（[nowRevision]）。 */
    val envRevisions: SduiStateRevisions = SduiStateRevisions()

    /** `state` のキーごとの描き直しの合図。`state` を読むノードだけが読む（[SduiRenderContext.refreshing]）。 */
    val stateRevisions: SduiStateRevisions = SduiStateRevisions()

    /** 画面の `data` のキー（データソースの名前）ごとの描き直しの合図。`data` を読むノードだけが読む（[SduiRenderContext.refreshing]）。 */
    val dataRevisions: SduiStateRevisions = SduiStateRevisions()

    /** 締め切りのイベントの判定の印（ノード・項目ごと。[checkExpiry]）。 */
    private val expiryMarks = HashMap<String, SduiExpiry.Mark>()
    private val reported = SduiIssueBuffer()
    private var parseIssuesReported = false

    /**
     * 画面が出ている間、Store の変化で描き直し、データソースを読む。呼んだコルーチンが取り消されるまで返らない。
     * 取り消されたとき [staysShown] が true なら（回転などでコンポジションを作り直す・上に開いたモーダルに覆われた）、データソースを止めない
     * （iOS ではどちらでも画面は消えないので、取得中の読み込みや待っている `reload` をそのまま続ける）。
     */
    suspend fun observe(staysShown: () -> Boolean = { false }) {
        try {
            observeStore()
        } finally {
            // 画面から外れた・別のタブの下に隠れた（呼んだコルーチンが取り消された）。取得と購読を止め、作り直しで預かったまま
            // 出直していないノードは、消えたことにする。
            if (!staysShown()) {
                data.stop()
                data.stopPausedNodes()
                disappearPaused()
                videos.settleRecreation()
            }
        }
    }

    private suspend fun observeStore() {
        coroutineScope {
            // UNDISPATCHED で、下の revision を進める前に購読を張り終える。
            for (watched in OBSERVED_SCOPES) launch(start = CoroutineStart.UNDISPATCHED) { observe(watched) }
            // 購読していなかった間（描いてから購読を張るまで）の変化を描く。描いたときの値と比べ、変わった所の合図だけを進める
            // （何も変わっていなければ描き直さない。最初のフレームの直後に画面をまるごと組み立て直さないため）。
            catchUp()
            data.start()
            // 回転の前に出ていて、新しいコンポジションに出てこなかったノード（リストの外に出た項目など）を止める。
            // 遅延リストの項目は配置の段で描くので、2 フレーム待ってから見る。
            if (data.hasPausedNodes || pausedAppearances.isNotEmpty() || videos.hasRecreating) {
                launch {
                    withFrameNanos { }
                    withFrameNanos { }
                    // 開いたパネルの中身は別の窓に、窓が付いてから組み立てる。遅い端末では 2 フレームに間に合わない。
                    // シートの下で出し直すのを待つパネルの中身だけは、出し直すか、閉じるまで預かっておく。
                    snapshotFlow { waitingPanels.takeIf { openingWindows == 0 } }.filterNotNull().first { panels ->
                        // 窓の中の遅延リストの項目も、配置の段で描く。
                        withFrameNanos { }
                        withFrameNanos { }
                        val waits = { owner: String -> panels.any { isInside(owner, it) } }
                        data.stopPausedNodes(waits)
                        disappearPaused(waits)
                        videos.settleRecreation(waits)
                        panels.isEmpty()
                    }
                }
            }
        }
    }

    /**
     * 画面を描いた（[revision] を読んだ）ときの Store の値を覚える。購読を張るときに、ここから変わった所だけを描き直す（[catchUp]）。
     * 描くたびに呼ぶ。下のノードは、これより後に描くので、ここで覚えた値と同じか新しい値で描いている。
     */
    fun markDrawn() {
        drawn = currentObserved()
    }

    private fun currentObserved(): Map<String, JsonValue> = OBSERVED_SCOPES.associateWith { store.value(JsonPath.of(it)) }

    /**
     * 購読が [scope] の合図を出した（画面はこの値を描く）。購読を止めた後に値が戻ったとき、描いた値（[drawn]）が古いままだと
     * 「変わっていない」と取り違えるので、合図を出した値に置き換える。
     */
    private fun signaled(scope: String, value: JsonValue) {
        drawn = drawn?.plus(scope to value)
    }

    /**
     * 描いたときの値（[markDrawn]）から変わった所の合図だけを進める。`state`・画面の `data`・ノードの `data`・`env` は変わったキー（名前）の合図
     * （`env` の `now` だけなら [nowRevision]）、オブジェクトでなくなったら [revision]。描いたときの値が無ければ（まだ描いていない）、念のため画面ごと描き直す。
     */
    private fun catchUp() {
        val now = currentObserved()
        val before = drawn
        // この後は、今の値を描いた（合図を出した）ことになる。
        drawn = now
        if (before == null) {
            revision += 1
            return
        }
        for (watched in OBSERVED_SCOPES) {
            val old = before[watched] ?: JsonValue.Null
            val new = now[watched] ?: JsonValue.Null
            if (old === new || old.strictlyEquals(new)) continue
            // 画面ごと描き直すなら、残りの合図は要らない。
            if (!advance(watched, old, new)) return
        }
    }

    /**
     * [scope] の値が [old] から [new] に変わったときの合図を進める。変わったキー（データソースの名前）を読むノードだけを描き直し、
     * どちらかがオブジェクトでなければ画面ごと描き直して（[revision]）`false` を返す。SwiftUI と同じ。
     */
    private fun advance(scope: String, old: JsonValue, new: JsonValue): Boolean {
        val partial = when (scope) {
            // 時刻だけが進んだなら nowRevision だけ。ほかのキーと一緒に変わったときも進める（env.now を読むノードには、式の外で読むもの（締め切りのイベント）がある）。
            SduiStore.ENV_SCOPE -> SduiStateReads.envChange(old, new)?.also { change ->
                envRevisions.advance(change.keys)
                if (change.now) nowRevision += 1
            }
            // nodeData は式からは見えないが、ノードの data の値の置き場所なので、変わった名前（持ち主をまたいで合わせる）の合図を進める（仕様 11.1 節）。
            SduiStore.NODE_DATA_SCOPE -> SduiStateReads.changedNodeDataNames(old, new)?.also(dataRevisions::advance)
            SduiStore.DATA_SCOPE -> SduiStateReads.changedKeys(old, new)?.also(dataRevisions::advance)
            else -> SduiStateReads.changedKeys(old, new)?.also(stateRevisions::advance)
        }
        if (partial == null) revision += 1
        return partial != null
    }

    /**
     * 締め切りのイベント（`onExpire`。仕様 1.1 節）を今走らせるか。[owner] のノード（項目）の前の判定の印を渡して判定し、
     * 返った印を覚える。印は画面を閉じるまで持つ（隠れて出直しても、同じ締め切りではもう走らない。SwiftUI と同じ）。印は保存しないので、状態を復元して作り直した画面では、過ぎた締め切りでもう一度走る（仕様 1.1 節）。
     */
    fun checkExpiry(owner: String, expiresAt: JsonValue, now: JsonValue, location: String, report: SduiIssueReporter?): Boolean {
        val decision = SduiExpiry.decide(expiresAt, now, expiryMarks[owner], location, report)
        expiryMarks[owner] = decision.mark
        return decision.fires
    }

    /** [owner] のノード（`onAppear`・`onDisappear` を書いたもの）が構成の変更・上に開いたモーダルで外れた。[disappear] はその `onDisappear`、[key] は預かりの鍵（同じノードの別の預かりを分ける）。 */
    fun pauseAppearance(owner: String, disappear: (() -> Unit)?, key: String = owner) {
        pausedAppearances[key] = PausedAppearance(owner, disappear)
    }

    /** [key] で預けたノードが出た。構成の変更の前から出ていたなら預かりを解いて真（`onAppear` は走らせない）。 */
    fun resumeAppearance(key: String): Boolean = pausedAppearances.remove(key) != null

    /** 出したが、まだ中身を組み立てていない窓（開いたパネル）の数。 */
    var openingWindows: Int by mutableIntStateOf(0)

    /** 作り直しの前から出ていて、上のシートが閉じるのを待っているパネルの場所（[SduiDataScope.owner]）。 */
    var waitingPanels: Set<String> by mutableStateOf(emptySet())

    /** この画面の `SduiView` がコンポジションにあるか。 */
    var attached: Boolean = false
    private var settling = false

    /**
     * 上のモーダルに覆われるために外れたとみなして預かった。画面ごと外れたのか、ノードだけが消えたのか（モーダルが開く動きの間に
     * `visible` が偽になったなど）は、外れる処理が終わるまで分からないので、次の順番で見て、画面が残っていれば消えたことにする。
     */
    fun settleCovered() {
        if (settling) return
        settling = true
        scope.launch {
            settling = false
            if (attached) {
                data.stopPausedNodes()
                disappearPaused()
            }
        }
    }

    /** 覆われて外れている間に、履歴の表示ごと外れた。預かったノードを消えたことにし、データソースを止める（`state` は残す）。 */
    fun leaveCovered() {
        data.stop()
        data.stopPausedNodes()
        disappearPaused()
    }

    /** 作り直しの後に出直さなかったノードの `onDisappear` を走らせる（[waits] のものは預かったままにする）。 */
    private fun disappearPaused(waits: (String) -> Boolean = { false }) {
        val gone = pausedAppearances.filterValues { !waits(it.owner) }
        pausedAppearances -= gone.keys
        gone.values.forEach { it.disappear?.invoke() }
    }

    /** [owner] のノードが [panel] のパネルか、その中にあるか（どちらも [SduiDataScope.owner] の値：場所の後に、項目のキーを `/` で足したもの）。 */
    private fun isInside(owner: String, panel: String): Boolean {
        val at = owner.substringBefore('/')
        val root = panel.substringBefore('/')
        val keys = owner.removePrefix(at) + "/"
        return (at == root || at.startsWith("$root.")) && keys.startsWith(panel.removePrefix(root) + "/")
    }

    /**
     * 描画中の報告を受ける関数。同じ報告（`code@location` と説明）は画面ごとに 1 回だけにし、
     * 描画の外（[scope] の次の順番）でアプリの報告先に流す（描画中に呼ぶと、アプリが状態を書き換えられない）。
     */
    fun reporter(forward: SduiIssueReporter?): SduiIssueReporter? {
        forward ?: return null
        return { issue: SduiIssue ->
            if (reported.insert(issue)) {
                scope.launch { forward(issue) }
            }
        }
    }

    /** パースの問題を報告に流すのは、画面ごとに 1 回だけ。初めて呼んだときだけ true。 */
    fun takeParseIssues(): Boolean {
        val first = !parseIssuesReported
        parseIssuesReported = true
        return first
    }

    /** 実行中の列とタイマーを取り消す。以後の列は始まらない。 */
    fun dispose() {
        unfollowForeground()
        // 覆われて外れたまま（回転・モーダル）もう戻らないなら、ここで消えたことにする（onDisappear の列は取り消さない）。
        disappearPaused()
        // 待っている reload を返してから取り消す（SduiDataSources の決まり）。
        data.close()
        job.cancel()
        events.clear()
    }

    /**
     * [scope] の変化を見て、変わった所の合図を進める（[advance]）。最初に届く今の値は、比べる元にするだけ。流れは最新の 1 つだけを
     * 残すので、前に届いた値と比べる。
     */
    private suspend fun observe(scope: String) {
        var last: JsonValue? = null
        store.values(JsonPath.of(scope)).collect { value ->
            val previous = last
            last = value
            if (previous == null) return@collect
            advance(scope, previous, value)
            signaled(scope, value)
        }
    }

    fun updateEnv(env: JsonValue) {
        appEnv = env
        store.updateEnv(SduiNowClock.env(env, document.readsNow, wallClock()))
    }

    /**
     * [lifecycle]（画面の Activity）が前面（STARTED 以上）にいない間は、`refreshInterval` の取得し直しを止める（仕様 11.3 節）。
     * 前に見ていたものは外す。[unfollowForeground] か [dispose]、Activity が捨てられるまで見続ける。
     */
    fun followForeground(lifecycle: Lifecycle) {
        unfollowForeground()
        val observer = LifecycleEventObserver { source, event ->
            data.refreshPaused = !source.lifecycle.currentState.isAtLeast(Lifecycle.State.STARTED)
            // 覆われたまま回転すると、出直すまで付け替わらない。捨てた Activity を握り続けないよう、ここで外す。
            if (event == Lifecycle.Event.ON_DESTROY) unfollowForeground()
        }
        data.refreshPaused = !lifecycle.currentState.isAtLeast(Lifecycle.State.STARTED)
        lifecycle.addObserver(observer)
        stopFollowing = { lifecycle.removeObserver(observer) }
    }

    /** 前面にいるかを見るのをやめる（止めたかどうかは、次に [followForeground] を呼ぶまでそのまま）。 */
    fun unfollowForeground() {
        stopFollowing?.invoke()
        stopFollowing = null
    }

    /**
     * `env.now` を秒の切れ目ごとに進める。呼んだコルーチンが取り消されるまで戻らない（画面が `env.now` を読まなければすぐ戻る）。
     * 始めたときに、止まっていた間の分をすぐに入れる。アプリが `env` に `now` を入れている間は書かない。
     */
    suspend fun tickNow() {
        if (!document.readsNow) return
        var first = true
        while (true) {
            if (SduiNowClock.ticks(true, appEnv)) {
                // 刻みの値は秒の切れ目にそろえる（起きる遅れで表示の秒が飛ばないように。SduiNowClock.tick）。始めた直後はそのまま。
                val wall = wallClock()
                val now = if (first) wall else SduiNowClock.tick(store.value(NOW_PATH), wall)
                store.updateEnv(SduiNowClock.env(appEnv, true, now))
            }
            first = false
            delay(SduiNowClock.delay(wallClock()).toLong())
        }
    }

    /**
     * 入力を `bind`（[path]）に書き、その後で `onChange` を実行する（仕様 13.1 節。受け付けるかは呼ぶ前にコアで決める）。
     * [location] はノードの場所。書けなければ `<propsLocation>.bind` に報告し、`onChange` は実行しない。書けたかを返す。
     * [locals] は列が読む一時スコープ（書いた後に読む）。
     */
    fun commitInput(
        value: JsonValue,
        path: JsonPath,
        onChange: SduiActionList?,
        location: String,
        gateKey: String,
        propsLocation: String,
        locals: () -> Map<String, JsonValue>,
        runner: SduiActionRunner,
        report: SduiIssueReporter?,
    ): Boolean {
        val failure = try {
            store.set(value, path)
            null
        } catch (e: SduiStoreException) {
            e
        } catch (e: JsonPathException) {
            e
        }
        if (failure != null) {
            // bind は state の下のパスに読むので、ふつうは来ない（途中が配列・値のときなど）。来たら報告する（壊れても落ちない）。
            report?.invoke(SduiIssue(SduiIssue.Code.INVALID_PROP, "$propsLocation.bind", "could not write the input: ${failure.message}"))
            return false
        }
        // 欄の入力は、その欄の onChange と同じキーで残す（自分の入力の流れの書き込み）。
        activity.record(gateKey, path)
        screenTouch?.touched()
        if (onChange == null || onChange.isEmpty) return true
        events.trigger(onChange, "$location.onChange", gateKey, locals(), runner)
        return true
    }

    /** 今の時刻（エポックからのミリ秒）。 */
    private fun wallClock(): Double = System.currentTimeMillis().toDouble()
}

/** 画面が出ている間に購読し、描いたときの値（[SduiScreenModel.markDrawn]）と比べる Store の場所。 */
private val OBSERVED_SCOPES = listOf(SduiStore.NODE_DATA_SCOPE, SduiStore.DATA_SCOPE, SduiStore.ENV_SCOPE, SduiStore.STATE_SCOPE)

/** Store の `env.now`（[SduiScreenModel.tickNow] が前の値として読む）。 */
private val NOW_PATH = JsonPath.of(SduiStore.ENV_SCOPE, SduiNowClock.KEY)
