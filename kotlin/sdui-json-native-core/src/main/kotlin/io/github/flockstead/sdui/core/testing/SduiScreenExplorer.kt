package io.github.flockstead.sdui.core.testing

import io.github.flockstead.sdui.core.JsonPath
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.SduiIssue
import io.github.flockstead.sdui.core.SduiStore
import io.github.flockstead.sdui.core.action.SduiActionResult
import io.github.flockstead.sdui.core.action.SduiActionRunner
import io.github.flockstead.sdui.core.component.SduiEnteredValue
import io.github.flockstead.sdui.core.component.SduiSwipeDeck
import io.github.flockstead.sdui.core.component.parseStatePath
import io.github.flockstead.sdui.core.component.shownInputValue
import io.github.flockstead.sdui.core.data.SduiDataSourceState
import io.github.flockstead.sdui.core.document.SduiDocument
import io.github.flockstead.sdui.core.document.SduiLet
import io.github.flockstead.sdui.core.document.SduiNode
import io.github.flockstead.sdui.core.expression.SduiBinding
import io.github.flockstead.sdui.core.expression.SduiEvaluationNote
import io.github.flockstead.sdui.core.expression.SduiEvaluationProbe
import io.github.flockstead.sdui.core.expression.SduiFunctions
import io.github.flockstead.sdui.core.expression.SduiScope
import io.github.flockstead.sdui.core.expression.SduiStrings
import io.github.flockstead.sdui.core.expression.isSwitch
import io.github.flockstead.sdui.core.expression.readPaths
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive

/**
 * 画面の状態をたどる上限（仕様 `docs/spec/screen-explore.md`）。
 *
 * @property maxDepth 初めの状態から数えた手数の上限。
 * @property maxStates たどる状態（state・data・env の値の組）の数の上限。
 * @property maxRuns 1 つの状態で 1 つのイベントを、アプリの返事（成功・失敗・ボタン）を変えて走らせる回数の上限。
 *
 * 段 2 以降で上限が増えるので、作るときは名前付きの引数で書く。
 */
public data class SduiScreenExploreLimits(
    val maxDepth: Int = 6,
    val maxStates: Int = 500,
    val maxRuns: Int = 16,
)

/**
 * 1 手。[node] はノードの `id`（無ければ `null`）、[location] はノードの場所（`body.children.0`。データの応答なら `data.<名前>`）、
 * [event] はイベントの名前（入力は `input`、データの応答は `data`）、[outcomes] はその手の中でアプリに渡ったアクションへの返事を順に
 * （`success`・`failure`・`button:<番号>`・`dismiss`）、[value] は入れた値・届いたデータソースの値（ほかは `null`）。
 */
public data class SduiScreenExploreStep(
    val node: String?,
    val location: String,
    val event: String,
    val outcomes: List<String>,
    val value: JsonValue? = null,
)

/**
 * 画面ドキュメントの状態を、押す・アプリの返事を変えるの組で幅優先にたどり、どこかで報告・無いキーの読み・型の合わない演算が
 * 出ないかを確かめる（仕様 `docs/spec/screen-explore.md`）。描画はしない（[SduiScreenTest] と同じくコアだけ）。
 */
public object SduiScreenExplorer {
    /**
     * @param given 初めの様子（`{state?, data?, env?}`。画面のユニットテストの `given` と同じ重ね方）。
     * @param responses データソースの名前 → 届きうる値（`value` の中身）の見本。データの契約（`schema/data-contract.schema.json`）の
     *   見本の応答を渡す。ここに無い画面のデータソースは、読み込み中・失敗と、`given.data` に書いた値だけをたどる。
     * @param requests `request` アクションの応答の見本（`{"match": {…}, "sample": 値}` の列。データの契約の `responses` と同じ形）。
     *   `match` のキーがどれも request にあって値が同じ見本を、成功の値の候補にする（書いた順、同じ値は 1 つ）。当たる見本が無ければ成功の値は `null`。
     *   行の `errors`（`{"message", "data"?}` の列。データの契約の失敗の見本）は、当たる `request` アクションとデータソースの失敗の候補にする
     *   （無ければ決まった失敗 1 つ）。
     * @param results 行き先の名前 → 開いた画面が `back` で返しうる値（その画面の探索の [SduiScreenExploreResult.returns]）。`root` でない
     *   `navigate` の `onResult` を、結果なし（戻るだけ）と、行き先のそれぞれの値で走らせる。ここに無い行き先の `onResult` は走らせない。
     */
    public suspend fun explore(
        document: SduiDocument,
        given: JsonValue? = null,
        limits: SduiScreenExploreLimits = SduiScreenExploreLimits(),
        functions: SduiFunctions = SduiFunctions(),
        strings: SduiStrings = SduiStrings(),
        responses: Map<String, List<JsonValue>> = emptyMap(),
        requests: List<JsonValue> = emptyList(),
        results: Map<String, List<JsonValue>> = emptyMap(),
    ): SduiScreenExploreResult = Exploration(document, given, limits, functions, strings, responses, requests, results).run()

    /** [SduiScreenExploreResult.returns] の数の上限。 */
    public const val MAX_RETURNS: Int = 8
}

/** 1 回の探索。 */
private class Exploration(
    val document: SduiDocument,
    val given: JsonValue?,
    val limits: SduiScreenExploreLimits,
    val functions: SduiFunctions,
    val strings: SduiStrings,
    val responses: Map<String, List<JsonValue>>,
    val requests: List<JsonValue>,
    val results: Map<String, List<JsonValue>>,
) {
    private val findings = LinkedHashMap<String, SduiScreenExploreFinding>()
    private val nodes = ExploreNode.collect(document.body, given?.get("data")?.objectValue?.keys.orEmpty() - document.data.keys)

    /**
     * 押す手順で指せるノードの場所 → テストに書く名前。`id` が木に 1 つだけならその `id`、重なっていれば囲む部品の使う側の
     * `id` を `/` でつないだ名前（画面のユニットテストの指し方）が 1 つだけならそれ。項目（`template`）の中のノードは、探索が
     * 1 件目で評価するので、名前の後ろに囲む項目の段の数だけ `[0]` を付ける（付けた名前がそのままの `id` と重なれば書かない）。
     * `sectionHeader` の中と、項目の中で `id` が `[数字]` で終わるノード（実行器が番号と読む）は画面のユニットテストで指せないので
     * 書かない。重なりは、画面のユニットテストと同じくナビゲーションのバーのボタンの `id` と検索欄の名前も数える。
     */
    private val testIds: Map<String, String> = run {
        val counts = HashMap<String, Int>()
        for (entry in nodes) for (name in listOfNotNull(entry.node.id, entry.scopedId)) counts[name] = (counts[name] ?: 0) + 1
        document.navigation?.let { nav ->
            for (action in nav.buttons) counts[action.id] = (counts[action.id] ?: 0) + 1
            if (nav.search != null) counts[ExploreHands.SEARCH] = (counts[ExploreHands.SEARCH] ?: 0) + 1
        }
        buildMap {
            for (entry in nodes) {
                if (entry.inSectionHeader) continue
                val name = listOfNotNull(entry.node.id, entry.scopedId).firstOrNull { counts[it] == 1 } ?: continue
                if (entry.templateDepth > 0 && INDEX_SUFFIX.containsMatchIn(name)) continue
                val indexed = name + "[0]".repeat(entry.templateDepth)
                if (entry.templateDepth > 0 && indexed in counts) continue
                put(entry.location, indexed)
            }
        }
    }

    /**
     * データソースの失敗の候補（`{"message", "data"}`。名前 → 列）。[requests] の行の `errors`（データの契約の失敗の見本）のうち、
     * データソースの `request` に当たるもの。無ければ探索の決まった失敗 1 つ。
     */
    private val dataFailures: Map<String, List<JsonValue>> = document.data.mapValues { (_, source) ->
        ExploreInputs.requestErrors(requests, source.request).ifEmpty { listOf(DEFAULT_FAILURE) }
    }

    /** データソースの値の候補（名前の UTF-16 の順）。成功の値は `given.data` に書いた値と [responses] の見本。 */
    private val dataCandidates: List<Pair<String, List<JsonValue>>> = document.data.keys.sorted().map { source ->
        val successes = mutableListOf<JsonValue>()
        given?.get("data")?.get(source)?.let { v -> if (v["status"]?.stringValue == "success") v["value"]?.let { successes += it } }
        for (v in responses[source].orEmpty()) {
            successes += v
            // 配列の見本は、0 件の応答も試す（空のときの表示）。
            if (v is JsonValue.Array && v.items.isNotEmpty()) successes += JsonValue.Array(emptyList())
        }
        source to successes.distinctBy { it.canonicalJson }
    }

    private var truncated = false

    /** `back` が返した値（正準の JSON → 値）。 */
    private val returns = LinkedHashMap<String, JsonValue>()

    /** 当たった上限の名前。 */
    private val truncatedBy = HashSet<SduiScreenExploreResult.Limit>()
    private val skippedInputs = ExploreSkippedInputs()

    /** 画面の式が `==`・`!=` で比べた文字の定数（見つけた順、[ExploreInputs.MAX_COMPARED] まで）。文字の入力の候補に足す。 */
    private val compared = LinkedHashSet<String>()

    /** レンダラがスクロールの様子を書く state のキー（ノードの `props.scrollState` の定数）。描くまで無いので、無くても数えない。 */
    private val scrollStates: Set<String> = nodes.mapNotNullTo(HashSet()) { entry ->
        constantProp(entry.node, "scrollState")?.stringValue
    }

    /** 最後の [operable] で、出ていて disabled でない、人が押す・入れるノードの数。 */
    private var lastUserOperable = 0

    /** どこかの状態で出ていて押せた（disabled でない）ノードの場所。 */
    private val everOperable = HashSet<String>()

    /** 同じ値を読む `visible` で出し分けている兄弟の組（2 つ以上）。 */
    private val groups: List<VisibleGroup> = run {
        val byLocation = nodes.associateBy { it.location }
        nodes.flatMap { parent ->
            parent.node.children.indices
                .mapNotNull { i -> byLocation["${parent.location}.children.$i"]?.let { i to it } }
                .filter { (_, child) -> child.node.visible?.isSwitch() == true }
                .groupBy { (_, child) -> child.node.visible?.readPaths().orEmpty() }
                .filter { (paths, members) -> paths.isNotEmpty() && members.size >= 2 }
                .map { (_, members) -> VisibleGroup(parent, members) }
        }
    }

    private class VisibleGroup(val parent: ExploreNode, val members: List<Pair<Int, ExploreNode>>) {
        /** 親が出ていた状態ごとの、兄弟の出た・出ない（たどった順）。 */
        val rows = mutableListOf<BooleanArray>()

        /** 2 つ以上が出た状態の手順と値（[rows] の添字 → 手順・状態）。 */
        val samples = LinkedHashMap<Int, Pair<List<Trace>, JsonValue>>()
    }

    suspend fun run(): SduiScreenExploreResult {
        val initial = initialSnapshot()
        val seen = HashSet<String>()
        seen += initial.canonicalJson
        val queue = ArrayDeque<Pair<JsonValue, List<Trace>>>()
        queue.addLast(initial to emptyList())
        inspect(initial, emptyList())
        var initialHadOps = false
        while (queue.isNotEmpty()) {
            val (snapshot, path) = queue.removeFirst()
            // 手数の上限の状態でも手を走らせ、まだ見ていない状態が出たときだけ「打ち切った」とする（見つけたものは数えない）。
            val atLimit = path.size >= limits.maxDepth
            val ops = operable(snapshot)
            // 押せる・入れられるノード（出ていて disabled でない）の数。入れる候補が尽きた入力部品も数える。
            val userOps = lastUserOperable
            if (path.isEmpty()) initialHadOps = userOps > 0
            // 読み込み中は時間がたてば抜けるので、行き止まりとみなさない。
            if (userOps == 0 && path.isNotEmpty() && initialHadOps && !isLoading(snapshot)) {
                add(SduiScreenExploreFinding(SduiScreenExploreFinding.Kind.DEAD_END, "", "body", "no node can be operated", path.map { it.step() }, testFor(path, snapshot, Check(SduiScreenExploreFinding.Kind.DEAD_END, "", "body"))))
            }
            for (op in ops) {
                // 時間切れ（呼ぶ側の withTimeout）で止まれるように、手ごとに取り消しを確かめる。
                currentCoroutineContext().ensureActive()
                // アプリの返事の選び方（choices）を変えて走らせる。最初は全部 0（成功・1 つ目のボタン）。
                val pending = ArrayDeque<List<Int>>()
                pending.addLast(emptyList())
                var runs = 0
                while (pending.isNotEmpty()) {
                    if (runs >= limits.maxRuns) {
                        truncated = true
                        truncatedBy += SduiScreenExploreResult.Limit.MAX_RUNS
                        break
                    }
                    runs++
                    val forced = pending.removeFirst()
                    val outcome = step(snapshot, op, forced)
                    for (i in forced.size until outcome.choices.size) {
                        val prefix = outcome.choices.subList(0, i).map { it.index }
                        // 走らせるのは maxRuns 回までなので、それより多くは積まない（ボタンの多い alert でも待ち行列が増えすぎない）。
                        for (alt in 1 until outcome.choices[i].arity) if (pending.size < limits.maxRuns) pending.addLast(prefix + alt)
                    }
                    if (op.free) taint(snapshot, outcome.snapshot)
                    val key = outcome.snapshot.canonicalJson
                    if (atLimit) {
                        if (key !in seen) {
                            truncated = true
                            truncatedBy += SduiScreenExploreResult.Limit.MAX_DEPTH
                        }
                        continue
                    }
                    val next = path + Trace(op, outcome.choices, outcome.testCodes, outcome.overflow)
                    val earlier = path.sumOf { it.testCodes.size }
                    for ((k, issue) in outcome.issues.withIndex()) addIssue(issue, next, outcome.snapshot, stepIssueAt = earlier + outcome.slots[k])
                    addNotes(outcome.notes, next, outcome.snapshot)
                    if (key in seen) continue
                    if (seen.size >= limits.maxStates) {
                        truncated = true
                        truncatedBy += SduiScreenExploreResult.Limit.MAX_STATES
                        continue
                    }
                    seen += key
                    inspect(outcome.snapshot, next)
                    queue.addLast(outcome.snapshot to next)
                }
            }
        }
        overlaps()
        if (!truncated) {
            // 打ち切らずに全部たどれたときだけ、どの状態でも押せなかったノードを出す（項目の中は、項目が来ないこともあるので見ない）。
            // たどらない値（env・成功の見本の無いデータソース）で出し分ける・押せなくするノードは、確かめられないので出さない。
            for (entry in nodes) {
                if (entry.inTemplate || entry.location in everOperable || !isTappable(entry.node) || readsUnexplored(entry) || isFixedDisabled(entry.node)) continue
                add(SduiScreenExploreFinding(SduiScreenExploreFinding.Kind.NEVER_OPERABLE, entry.node.id ?: "", entry.location, "どの状態でも出ていて押せることが無かった", emptyList(), null))
            }
        }
        val ordered = findings.values.sortedWith(compareBy({ it.steps.size }, { it.kind.rawValue }, { it.location }, { it.code }))
        return SduiScreenExploreResult(ordered, seen.size, truncated, SduiScreenExploreResult.Limit.entries.filter { it in truncatedBy }, skippedInputs.result(), returns.values.toList())
    }

    /** 画面の state に given.state を重ね、data は読み込む前の値に given.data を重ねた、初めの Store の値。 */
    private fun initialSnapshot(): JsonValue {
        val fields = given?.objectValue.orEmpty()
        val state = mergeGivenState(document.state, fields["state"]?.objectValue.orEmpty())
        val store = SduiStore(state, fields["env"] ?: JsonValue.Object(emptyMap()))
        for ((source, declared) in document.data) store.setData(SduiDataSourceState(declared).published, source)
        for ((source, value) in fields["data"]?.objectValue.orEmpty()) store.setData(value, source)
        return store.value(ROOT)
    }

    private fun restore(snapshot: JsonValue, data: JsonValue? = snapshot["data"]): SduiStore {
        val store = SduiStore(snapshot["state"] ?: JsonValue.Object(emptyMap()), snapshot["env"] ?: JsonValue.Object(emptyMap()))
        for ((source, value) in data?.objectValue.orEmpty()) store.setData(value, source)
        return store
    }

    /** その状態で起こせる手（木の順、同じノードはイベントの名前の UTF-16 の順。ノードの後にバー、最後にデータの応答）。 */
    private fun operable(snapshot: JsonValue): List<Operation> {
        val store = restore(snapshot)
        val scope = store.scope(functions, strings = strings)
        lastUserOperable = 0
        val out = nodes.flatMapTo(mutableListOf()) { nodeOperations(it, store, scope, snapshot) }
        document.navigation?.let { nav ->
            lastUserOperable += nav.buttons.size + if (nav.search != null) 1 else 0
            out += ExploreHands.bar(nav, store, compared)
        }
        for ((source, successes) in dataCandidates) {
            out += ExploreHands.data(source, document.data[source]?.paging, successes, dataFailures[source].orEmpty(), store)
        }
        return out
    }

    /** ノード 1 つで起こせる手。出ていなければ空、disabled なら行を払って出すボタンだけ。 */
    private fun nodeOperations(entry: ExploreNode, store: SduiStore, scope: SduiScope, snapshot: JsonValue): List<Operation> {
        val lets = ScreenTestLet()
        val locals = entry.locals(scope, lets = lets) ?: return emptyList()
        val props = entry.node.propsBinding.evaluate(scope.adding(locals), null).objectValue.orEmpty()
        // 行を払って出すボタンは disabled を見ない（画面のユニットテストの swipeAction と同じ）。
        val swipes = ExploreHands.swipeActions(entry, scope)
        if (props["disabled"] == JsonValue.Bool(true)) {
            if (swipes.isNotEmpty()) lastUserOperable++
            return swipes
        }
        everOperable += entry.location
        val input = ExploreInputs.of(entry.node.type, props, "${entry.location}.props", compared)
        skippedInputs.note(entry.node.id, entry.location, entry.node.type, props, input)
        val own = input?.let { ExploreHands.inputs(entry, it, props, locals, store) }.orEmpty() +
            ExploreHands.events(entry, props, locals, store, snapshot) +
            // 行を並べ替える手（仕様 14.1 節の reorder。onReorder が無くても、並びが変わるので起こす）。
            listOfNotNull(ExploreHands.reorder(entry, props, locals, store)) +
            // menu の項目を選ぶ手（仕様 13 節）。
            entry.node.menu.mapIndexed { i, item -> Operation(entry, "menu.$i.onTap", item.onTap, locals, pick = i) }
        for (op in own) op.lets = lets
        // swipeCards は払える（残りのカードがある）とき、list は行を並べ替えられるときだけ、押せるものに数える。
        val canMove = own.any { it.deck != null || it.reorders }
        if (isUserOperable(entry.node, canMove) || swipes.isNotEmpty()) lastUserOperable++
        return own + swipes
    }

    private class StepOutcome(
        val snapshot: JsonValue,
        val choices: List<Choice>,
        val issues: List<SduiIssue>,
        val notes: List<SduiEvaluationNote>,
        /** 画面のテストの実行器が同じ手で報告する `code` の列と、[issues] のそれぞれのその中の位置。 */
        val testCodes: List<String>,
        val slots: List<Int>,
        val overflow: Boolean,
    )

    private suspend fun step(snapshot: JsonValue, op: Operation, forced: List<Int>): StepOutcome {
        // ノードの data を隠した data は、call の先からも見える（11.1 節）。
        val nodeData = op.locals[SduiStore.DATA_SCOPE]
        // data は Store から読む（setData で書いた値が、同じ列の後ろから見えるように）。
        val locals = op.locals - SduiStore.DATA_SCOPE
        var store = restore(snapshot, nodeData ?: snapshot[SduiStore.DATA_SCOPE])
        var own: Set<String> = if (nodeData == null) emptySet() else op.entry?.nodeData?.lastOrNull()?.keys.orEmpty()
        // この手の setData が書いた、画面の data（仕様 11.5 節）。
        val written = LinkedHashMap<String, JsonValue>()
        fun screenData() = JsonValue.Object(snapshot[SduiStore.DATA_SCOPE]?.objectValue.orEmpty() + written)
        val issues = mutableListOf<SduiIssue>()
        // 画面のテストの実行器がこの手で報告する code の列と、issues のそれぞれのその中の位置。
        val testCodes = mutableListOf<String>()
        val slots = mutableListOf<Int>()
        val report = { issue: SduiIssue ->
            slots += testCodes.size
            testCodes += issue.code.rawValue
            issues += issue
        }
        // 実行器ではレンダラが無いので actionNotHandled の報告になる（テストの expect.issues に入れる）。
        val rendererOnly = { testCodes += SduiIssue.Code.ACTION_NOT_HANDLED.rawValue }
        val notes = mutableListOf<SduiEvaluationNote>()
        val chooser = Chooser(forced)
        val handler = ExploreHandler(chooser, results, onBack = { v ->
            if (returns.size < SduiScreenExplorer.MAX_RETURNS) returns.putIfAbsent(v.canonicalJson, v)
        }) { resultWritten += ExploreResults.stateWrites(it.onResult, document.actions) }
        fun makeRunner(store: SduiStore) = SduiActionRunner(
            store = store,
            actions = document.actions,
            handler = handler,
            fetcher = ExploreFetcher(chooser, requests),
            functions = functions,
            report = report,
            strings = strings,
            // レンダラが受け持つアクションは、走ったものとして続ける（たどる先は画面の外）。
            reload = { SduiActionResult.Handled() },
            loadMore = { SduiActionResult.Handled() },
            // 画面の data に書く。ノードの data（たどらない）が隠した名前なら、書かずに続ける。
            setData = { source, value ->
                if (source in own) {
                    SduiActionResult.Handled(value)
                } else if (store.value(JsonPath.of(SduiStore.DATA_SCOPE)).objectValue?.containsKey(source) != true) {
                    // 画面と同じく、どこにも無い名前は書かずに報告する。
                    SduiActionResult.NotHandled
                } else {
                    val next = SduiDataSourceState.written(value, store.value(JsonPath.of(SduiStore.DATA_SCOPE, source)))
                    store.setData(next, source)
                    written[source] = next
                    SduiActionResult.Handled(value)
                }
            },
            scroll = {
                rendererOnly()
                SduiActionResult.Handled()
            },
            focus = {
                rendererOnly()
                true
            },
            swipe = { _, _ ->
                rendererOnly()
                SduiActionResult.Handled()
            },
        ).also { it.probe = SduiEvaluationProbe { note -> notes += note } }
        var runner = makeRunner(store)

        // bind に書いた後の列は、args・let を今の state で評価し直す（仕様 1.1 節）。data はそれぞれのノードから見えるもの（無ければ画面の data）。
        fun afterWriting() = op.lets?.refreshed(locals, store.scope(functions, strings = strings).adding(mapOf(SduiStore.DATA_SCOPE to screenData()))) ?: locals
        when {
            op.source != null -> op.value?.let { store.setData(it, op.source) }
            op.deck != null -> {
                op.deck.issues.forEach(report)
                val written = op.bind == null || op.value == null ||
                    store.writeBound(op.value, op.bind, "${op.at}.props.bind", "swipeCards index", report)
                if (written) op.list?.let { runner.run(it, "${op.at}.${op.event}", afterWriting()) }
            }
            op.bind != null -> {
                val at = op.at
                val bindAt = if (op.reorders) {
                    "$at.props.reorder.bind"
                } else if (op.entry != null) {
                    "$at.props.bind"
                } else {
                    "$at.bind"
                }
                val event = if (op.reorders) op.event else "onChange"
                val written = op.value == null || store.writeBound(op.value, op.bind, bindAt, "input", report)
                if (written) op.list?.let { runner.run(it, "$at.$event", afterWriting()) }
            }
            else -> op.list?.let { runner.run(it, "${op.at}.${if (op.event == ExploreHands.INPUT) "onChange" else op.event}", locals) }
        }
        // 開いた画面が返した値で onResult を走らせる（画面のユニットテストの実行器と同じ順・場所・上限）。
        // onResult は画面の data で走る（送ったノードの data は、call の先からも見えない。仕様 1.5 節・11.1 節）。
        if (nodeData != null && handler.delivered.isNotEmpty()) {
            val current = LinkedHashMap(snapshot.objectValue.orEmpty())
            current["state"] = store.value(JsonPath(listOf("state")))
            current[SduiStore.DATA_SCOPE] = screenData()
            own = emptySet()
            store = restore(JsonValue.Object(current))
            runner = makeRunner(store)
        }
        var delivered = 0
        while (++delivered <= MAX_RESULTS_PER_STEP) {
            val (onResult, result) = handler.delivered.removeFirstOrNull() ?: break
            runner.run(onResult, "onResult", mapOf("result" to result))
        }
        val overflow = handler.delivered.isNotEmpty()
        // bind の無い swipeCards は、払った数を探索の状態に持つ（次の手はその次のカードを払う）。
        val decks = LinkedHashMap(snapshot[ExploreHands.DECKS]?.objectValue.orEmpty())
        if (op.deck != null && !op.deck.bound && op.entry != null) op.value?.let { decks[op.entry.location] = it }
        val fields = LinkedHashMap(store.value(ROOT).objectValue.orEmpty())
        // 重ねたノードの data は探索の状態に残さない。
        if (nodeData != null) fields[SduiStore.DATA_SCOPE] = screenData()
        if (decks.isNotEmpty()) fields[ExploreHands.DECKS] = JsonValue.Object(decks)
        val next = JsonValue.Object(fields)
        return StepOutcome(next, chooser.made, issues, notes, testCodes, slots, overflow)
    }

    /** たどり着いた状態で、出ているノードの visible・props を評価して、報告と黙って null にしたものを集める。 */
    private fun inspect(snapshot: JsonValue, path: List<Trace>) {
        val issues = mutableListOf<SduiIssue>()
        val notes = mutableListOf<SduiEvaluationNote>()
        val scope = restore(snapshot).scope(functions, strings = strings).probing { notes += it }
        for (entry in nodes) {
            val locals = entry.locals(scope, report = { issues += it }) ?: continue
            entry.node.propsBinding.evaluate(scope.adding(locals)) { issues += it }
        }
        for (issue in issues) addIssue(issue, path, snapshot, stepIssueAt = null)
        addNotes(notes, path, snapshot)
        val plain = restore(snapshot).scope(functions, strings = strings)
        for (group in groups) {
            val parentLocals = group.parent.locals(plain) ?: continue
            // 兄弟からは、親に書いた data も見える（親自身からは見えない）。
            val data = group.members.firstOrNull()?.second?.let { it.dataVisibleAt(it.path.size - 1, plain) }
            val here = plain.adding(if (data == null) parentLocals else parentLocals + (SduiStore.DATA_SCOPE to data))
            val shown = BooleanArray(group.members.size) { i -> group.members[i].second.node.visible?.evaluate(here, null)?.isTruthy != false }
            if (shown.count { it } >= 2) group.samples[group.rows.size] = path to snapshot
            group.rows += shown
        }
    }

    /**
     * たどった状態の上で、出し分けている兄弟が 2 つ以上同時に出たものを出す。check-screens の出し分けの検査にならい、たどった
     * どの状態でも一緒に出る・一緒に消える兄弟は 1 つのかたまりにし、いつも出るかたまりは外す。残りのかたまりの全部が出るのは
     * 「すべて」の選択（絞り込みの「すべて」など）とみなして数えない。
     */
    private fun overlaps() {
        for (group in groups) {
            val units = group.members.indices
                .groupBy { i -> group.rows.joinToString("") { if (it[i]) "1" else "0" } }
                .values.filter { members -> !group.rows.all { row -> row[members.first()] } }
            if (units.size < 2) continue
            for ((row, sample) in group.samples) {
                val shown = units.filter { group.rows[row][it.first()] }
                if (shown.size < 2 || shown.size == units.size) continue
                val indices = shown.flatten().sorted().map { group.members[it] }
                val code = indices.joinToString(",") { it.first.toString() }
                val message = "shown together: ${indices.joinToString { it.second.node.id ?: it.second.location }}"
                val (path, snapshot) = sample
                val at = "${group.parent.location}.children"
                add(SduiScreenExploreFinding(SduiScreenExploreFinding.Kind.VISIBLE_OVERLAP, code, at, message, path.map { it.step() }, testFor(path, snapshot, Check(SduiScreenExploreFinding.Kind.VISIBLE_OVERLAP, code, at))))
            }
        }
    }

    /** 文字・数・日付の入力から書かれた `state` の 1 段目のキー（`state.recent`）。少数の候補でしか試していない値。 */
    private val freeWritten = HashSet<String>()

    /**
     * たどった `navigate` の `onResult` の中の `setState` が書く `state` の 1 段目のキー（`state.coupon`）。開いた画面が返す値は
     * `results` の見本（無ければ走らせない）でしか試さないので、ここで出し分けるノードは `neverOperable` を確かめられない。
     */
    private val resultWritten = HashSet<String>()

    /** [before] から [after] で変わった `state` の 1 段目のキーを [freeWritten] に足す。 */
    private fun taint(before: JsonValue, after: JsonValue) {
        val old = before["state"]?.objectValue.orEmpty()
        val new = after["state"]?.objectValue.orEmpty()
        for (key in old.keys + new.keys) {
            val a = old[key]
            val b = new[key]
            if (a == null || b == null || !a.strictlyEquals(b)) freeWritten += "state.$key"
        }
    }

    /** どれかのデータソースが読み込み中か。 */
    private fun isLoading(snapshot: JsonValue): Boolean =
        snapshot["data"]?.objectValue.orEmpty().values.any { it["status"]?.stringValue == "loading" }

    /** 人が押す・入れるノードか（`neverOperable` で見るもの：`onTap`・`onLongPress`・`onSubmit` を持つか、入力部品）。 */
    private fun isTappable(node: SduiNode): Boolean =
        node.type in ExploreInputs.INPUT_TYPES || USER_EVENTS.any { it in node.events && ScreenTestEvents.runs(it, node.type) && !(node.menu.isNotEmpty() && it != "onSubmit") }

    /**
     * 押せるものに数えるノードか（`deadEnd` で見るもの：[isTappable] に、メニュー・地図のピン・払える `swipeCards` を足す）。
     * `swipeCards` は払う向きのイベントを持つかでなく、今払えるか・行を並べ替えられるか（[canMove]：その手がある）で数える。
     */
    private fun isUserOperable(node: SduiNode, canMove: Boolean): Boolean =
        isTappable(node) || node.menu.isNotEmpty() || canMove ||
            OTHER_USER_EVENTS.any { it in node.events && ScreenTestEvents.runs(it, node.type) && !(node.type == "swipeCards" && it in ExploreHands.SWIPE_EVENTS) }

    /** `props.disabled` を定数の `true` で書いた（押せないことを見せる見本など、わざと押せなくした）ノードか。 */
    private fun isFixedDisabled(node: SduiNode): Boolean =
        constantProp(node, "disabled") == JsonValue.Bool(true)

    /**
     * 自分か先祖の `visible`・自分の `disabled`・囲む `async` の `source`（描くスロットを決める）・囲む `panel` の `bind` の先が、
     * たどらない値（`env`・成功の値の候補が無いデータソース・先祖のノードの `data`）を読むか。`bind` が定数の文字でない `panel` の中も確かめない。
     */
    private fun readsUnexplored(entry: ExploreNode): Boolean {
        val disabled = (entry.node.propsBinding as? SduiBinding.Object)?.fields?.get("disabled")
        val sources = entry.path.dropLast(1).filter { it.type == "async" }.mapNotNull { node -> node.fields["source"]?.stringValue?.let { "data.$it" } }
        val enclosingPanels = entry.path.dropLast(1).filter { it.type == "panel" }
        // bind が式（部品の args を通すものなど）の panel は、開く値をたどれたか決められないので確かめない。
        if (enclosingPanels.any { constantProp(it, "bind")?.stringValue == null }) return true
        val panels = enclosingPanels.mapNotNull { node -> constantProp(node, "bind")?.stringValue?.let { "state.$it" } }
        val paths = throughLets((entry.path.mapNotNull { it.visible } + listOfNotNull(disabled)).flatMap { it.readPaths() }, entry.path) + sources + panels
        val nodeData = entry.nodeData.last().keys
        val unexplored = (dataCandidates.filter { it.second.isEmpty() }.map { it.first } + nodeData).map { "data.$it" } +
            "env" + freeInputs + freeWritten + resultWritten
        // 式が入力の書く先そのもの・その中を読むか、書く先を中に持つ親を読む（`isEmpty(state.filter)` と bind `filter.text`）。
        return paths.any { p -> unexplored.any { p == it || p.startsWith("$it.") || p.startsWith("$it[") || it.startsWith("$p.") } }
    }

    /**
     * 読むパスのうち `let.<名前>` を、[nodes]（ノードと先祖）の `let` のその名前の式が読むパスに開いて足す（外側の `let` を読む式も開く）。
     * 同じ名前が何度もあればどれも開く（多めに「たどらない値を読む」とみなし、間違った指摘を出さない）。
     */
    private fun throughLets(paths: List<String>, nodes: List<SduiNode>): List<String> {
        val out = ArrayList(paths)
        var next = 0
        while (next < out.size) {
            val path = out[next++]
            val rest = path.removePrefix(SduiLet.SCOPE)
            if (rest.length == path.length || (rest.isNotEmpty() && rest[0] != '.' && rest[0] != '[')) continue
            // 名前で引かない読み方（`let`・`let[式]`）は、どの名前も読むとみなす。
            val name = if (rest.startsWith(".")) rest.drop(1).takeWhile { it != '.' && it != '[' } else null
            for (node in nodes) {
                val fields = (node.letBinding as? SduiBinding.Object)?.fields ?: continue
                for ((key, value) in fields) if (name == null || key == name) out += value.readPaths().filter { it !in out }
            }
        }
        return out
    }

    /**
     * 入れる値を少数の候補でしか試さない入力（文字・数・日付。`textField`・`slider`・`datePicker`・`calendar` と検索欄）が書く
     * `state` のパス。ここで出し分けるノードは、候補に無い値でだけ出ることがあるので `neverOperable` を確かめられない。
     */
    private val freeInputs: List<String> = nodes.filter { it.node.type in ExploreHands.FREE_INPUT_TYPES }.mapNotNull { entry ->
        constantProp(entry.node, "bind")?.stringValue?.let { "state.$it" }
    } + listOfNotNull(document.navigation?.search?.bind?.let { bind -> bind.toString().takeIf { it.isNotEmpty() } })

    /**
     * [stepIssueAt] は手の実行で出た報告（画面のテストの実行器も報告する）の、手順の [Trace.testCodes] を並べた中の位置。
     * `null` は描くときの評価で出た報告。
     */
    private fun addIssue(issue: SduiIssue, path: List<Trace>, end: JsonValue, stepIssueAt: Int?) = add(
        SduiScreenExploreFinding(
            SduiScreenExploreFinding.Kind.ISSUE,
            issue.code.rawValue,
            issue.location,
            issue.message,
            path.map { it.step() },
            testFor(path, end, Check(SduiScreenExploreFinding.Kind.ISSUE, issue.code.rawValue, issue.location, stepIssueAt)),
        ),
    )

    /**
     * 1 回の評価の印を足す。比べた文字は UTF-16 の順に足す（props・params の中の式を評価する順は実装で違う。Swift の辞書は
     * 順を持たない）ので、候補の順・上限で残るものが両実装で同じになる。
     */
    private fun addNotes(notes: List<SduiEvaluationNote>, path: List<Trace>, end: JsonValue) {
        val (texts, others) = notes.partition { it.kind == SduiEvaluationNote.Kind.COMPARED_TEXT }
        for (note in texts.sortedBy { it.detail } + others) addNote(note, path, end)
    }

    private fun addNote(note: SduiEvaluationNote, path: List<Trace>, end: JsonValue) {
        val kind = when (note.kind) {
            SduiEvaluationNote.Kind.COMPARED_TEXT -> {
                if (compared.size < ExploreInputs.MAX_COMPARED && note.detail.codePointCount(0, note.detail.length) <= ExploreInputs.MAX_COMPARED_LENGTH) compared += note.detail
                return
            }
            SduiEvaluationNote.Kind.UNDEFINED_READ -> {
                // visible・if の条件・disabled の式がパス 1 つだけなら「あれば出す」の書き方なので、無いキーを数えない。
                if (note.wholePath && isTruthyPlace(note.location)) return
                if (isProvided(note.detail)) return
                SduiScreenExploreFinding.Kind.UNDEFINED_READ
            }
            SduiEvaluationNote.Kind.TYPE_MISMATCH -> SduiScreenExploreFinding.Kind.TYPE_MISMATCH
        }
        val message = "${note.message} (${'$'}{${note.source}})"
        val test = testFor(path, end, Check(kind, note.detail, note.location))
        add(SduiScreenExploreFinding(kind, note.detail, note.location, message, path.map { it.step() }, test))
    }

    /**
     * 画面の外が入れるキーか：`env` の 1 段目（`env.now`・`env.route` などはアプリ・端末が入れる）と、レンダラがスクロールの様子を
     * 書く `state.<scrollState の名前>`（とその中）。
     */
    private fun isProvided(path: String): Boolean {
        val segments = path.split('.', '[')
        if (segments.size == 2 && segments[0] == "env") return true
        return segments.size >= 2 && segments[0] == "state" && segments[1] in scrollStates
    }

    /** ノードの `visible`・アクションの `condition`（props の中は除く）か、ノードの `props.disabled` の場所か。 */
    private fun isTruthyPlace(location: String): Boolean {
        if (location.endsWith(".props.disabled")) return true
        val last = location.substringAfterLast('.')
        return (last == "visible" || last == "condition") && ".props." !in location
    }

    private fun add(finding: SduiScreenExploreFinding) {
        val key = "${finding.kind.rawValue}\u0000${finding.code}\u0000${finding.location}"
        if (key !in findings) findings[key] = finding
    }

    /**
     * 見つけたもの（テストの `name` と確かめ）。[stepIssueAt] は手の実行で出た報告の、手順の [Trace.testCodes] を並べた中の位置
     * （実行器も報告するので `expect.issues` で確かめられる）。
     */
    private class Check(val kind: SduiScreenExploreFinding.Kind, val code: String, val location: String, val stepIssueAt: Int? = null)

    /** 手順を画面のユニットテストに書き直す。書けなければ `null`。 */
    private fun testFor(path: List<Trace>, end: JsonValue, check: Check): JsonValue? {
        val steps = mutableListOf<JsonValue>()
        val actions = LinkedHashMap<String, JsonValue>()
        val fetch = mutableListOf<JsonValue>()
        // navigate の返事は呼ばれた順の列（開いた画面が返した値。結果なしは handled: null）。
        val navigate = mutableListOf<JsonValue>()
        for (trace in path) {
            val op = trace.op
            if (trace.overflow) return null
            if (op.source != null) {
                steps += obj("data" to obj(op.source to (op.value ?: JsonValue.Null)))
                continue
            }
            val id = op.entry?.let { testIds[it.location] } ?: return null
            val pick = op.pick?.let { JsonValue.Number(it.toDouble()) }
            steps += when {
                op.deck != null ->
                    obj("swipe" to obj("id" to JsonValue.Str(id), "direction" to JsonValue.Str(if (op.event == "onSwipeLeft") "left" else "right")))
                op.reorders ->
                    obj("reorder" to obj("id" to JsonValue.Str(id), "from" to JsonValue.Number(0.0), "to" to JsonValue.Number(1.0)))
                op.side != null && pick != null ->
                    obj("swipeAction" to obj("id" to JsonValue.Str(id), "side" to JsonValue.Str(op.side), "item" to pick))
                pick != null -> obj("menu" to obj("id" to JsonValue.Str(id), "item" to pick))
                op.event == ExploreHands.INPUT -> obj("input" to obj("id" to JsonValue.Str(id), "value" to (op.value ?: JsonValue.Null)))
                op.event == "onTap" -> obj("tap" to JsonValue.Str(id))
                // 押したピン・行は、番号（index）で書く。
                op.element != null ->
                    obj("event" to obj("id" to JsonValue.Str(id), "name" to JsonValue.Str(op.event), "item" to op.element))
                else -> obj("event" to obj("id" to JsonValue.Str(id), "name" to JsonValue.Str(op.event)))
            }
            for (choice in trace.choices) {
                when (choice.kind) {
                    Choice.Kind.FETCH -> fetch += choice.fetchAnswer()
                    Choice.Kind.NAVIGATE -> navigate += choice.answer()
                    else -> {
                        val answer = choice.answer()
                        val existing = actions[choice.key]
                        if (existing != null && existing != answer) return null
                        actions[choice.key] = answer
                    }
                }
            }
        }
        val start = LinkedHashMap<String, JsonValue>()
        for (key in listOf("state", "data", "env")) given?.get(key)?.let { start[key] = it }
        // 後ろの結果なしは書かない（列が尽きたら書かなかったときと同じ）。
        while (navigate.lastOrNull()?.get("handled") == JsonValue.Null) navigate.removeAt(navigate.lastIndex)
        if (navigate.isNotEmpty()) actions["navigate"] = JsonValue.Array(navigate)
        if (actions.isNotEmpty()) start["actions"] = JsonValue.Object(actions)
        if (fetch.isNotEmpty()) start["fetch"] = JsonValue.Array(fetch)
        val test = LinkedHashMap<String, JsonValue>()
        test["name"] = JsonValue.Str(testName(check))
        if (start.isNotEmpty()) test["given"] = JsonValue.Object(start)
        // 手順を終えた後の state を確かめる（返事の選び方を書き違えて別の枝に進んだら、テストが落ちる）。
        val expect = linkedMapOf("state" to (end["state"] ?: JsonValue.Object(emptyMap())))
        // 手の実行で出た報告は、実行器が手順で報告する列からその 1 つを除いたものを確かめる（直す前の画面では落ち、直せば通る）。
        if (check.stepIssueAt != null) {
            val reported = path.flatMap { it.testCodes }.toMutableList()
            if (check.stepIssueAt in reported.indices) reported.removeAt(check.stepIssueAt)
            expect["issues"] = JsonValue.Array(reported.map { JsonValue.Str(it) })
        }
        steps += obj("expect" to JsonValue.Object(expect))
        test["steps"] = JsonValue.Array(steps)
        return JsonValue.Object(test)
    }

    /**
     * テストの `name`：何を見つけたかと、このテストが何を確かめるか。報告（手の実行で出たもの）だけは `expect.issues` で確かめ、
     * ほかは実行器が見ない（評価は黙って `null`）ので、直した後の様子を書き足すよう書く。
     */
    private fun testName(check: Check): String = when (check.kind) {
        SduiScreenExploreFinding.Kind.ISSUE -> if (check.stepIssueAt != null) {
            "報告 ${check.code}（${check.location}）が出ないこと"
        } else {
            "報告 ${check.code}（${check.location}）は描くときの評価で出るので確かめない。直した後の表示を expect に足す"
        }
        SduiScreenExploreFinding.Kind.UNDEFINED_READ -> "${check.code} を読む（${check.location}）のは確かめない。直した後の表示を expect に足す"
        SduiScreenExploreFinding.Kind.TYPE_MISMATCH -> "型の合わない ${check.code}（${check.location}）は確かめない。直した後の表示を expect に足す"
        SduiScreenExploreFinding.Kind.DEAD_END -> "この手順の後に押せるものが無くなる。押せるはずのノードを expect の visible・enabled に足す"
        SduiScreenExploreFinding.Kind.VISIBLE_OVERLAP -> "${check.location} の子 ${check.code} が同時に出る。出ないはずの子を expect の hidden に足す"
        SduiScreenExploreFinding.Kind.NEVER_OPERABLE -> "${check.kind.rawValue} ${check.code}（${check.location}）"
    }

    private companion object {
        val ROOT = JsonPath(emptyList())

        /** 人が起こすイベント（`neverOperable` で見る）。 */
        val USER_EVENTS = listOf("onTap", "onLongPress", "onSubmit")

        /** 押せるものに数える、ほかの人が起こすイベント（`deadEnd` で見る）。 */
        val OTHER_USER_EVENTS = listOf("onSwipeLeft", "onSwipeRight", "onPinTap", "onRowTap")

        /** 末尾の項目の番号（画面のユニットテストの実行器が `id[番号]` と読む形）。 */
        val INDEX_SUFFIX = Regex("""\[(0|[1-9][0-9]*)]$""")

        /** 1 つの手の後に走らせる `onResult` の数の上限（画面のユニットテストの実行器と同じ）。 */
        const val MAX_RESULTS_PER_STEP = 16
    }
}

/** 探索で失敗の返事に使う文言。 */
internal const val FAILURE = "explore"

/** 失敗の見本の無いときの失敗（`{"message": "explore", "data": null}`）。 */
internal val DEFAULT_FAILURE: JsonValue = JsonValue.Object(linkedMapOf("message" to JsonValue.Str(FAILURE), "data" to JsonValue.Null))

internal fun obj(vararg pairs: Pair<String, JsonValue>): JsonValue = JsonValue.Object(linkedMapOf(*pairs))

/** ノードの `props` の [key] が定数ならその値（`props` が全部定数なら 1 つの定数にまとまっている）。式なら `null`。 */
private fun constantProp(node: SduiNode, key: String): JsonValue? = when (val props = node.propsBinding) {
    is SduiBinding.Constant -> props.value[key]
    is SduiBinding.Object -> (props.fields[key] as? SduiBinding.Constant)?.value
    else -> null
}
