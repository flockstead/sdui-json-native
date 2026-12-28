package io.github.flockstead.sdui.core.testing

import io.github.flockstead.sdui.core.JsonPath
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.SduiIssue
import io.github.flockstead.sdui.core.SduiStore
import io.github.flockstead.sdui.core.action.SduiActionResult
import io.github.flockstead.sdui.core.action.SduiActionRunner
import io.github.flockstead.sdui.core.data.SduiDataSourceState
import io.github.flockstead.sdui.core.document.SduiDocument
import io.github.flockstead.sdui.core.expression.SduiFunctions
import io.github.flockstead.sdui.core.expression.SduiStrings

/**
 * 画面ドキュメントを描かずに、コアの Store・アクションの実行・式の評価だけで「操作 → 状態・アクション・表示」を確かめる
 * （仕様 `docs/spec/screen-tests.md`）。Swift の `SduiScreenTest` と同じ書式・同じ判定。
 *
 * アプリのハンドラ・取得は、テストの `given` に書いた返事を返す偽物に置き換える（ネットワークに出ない）。
 */
public object SduiScreenTest {
    /**
     * テスト（`{name?, given?, steps}`）を 1 つ実行します。
     *
     * @param functions アプリが登録した式の関数。
     * @param strings `t(key, 値…)` が引く文言の表。
     */
    public suspend fun run(
        document: SduiDocument,
        test: JsonValue,
        functions: SduiFunctions = SduiFunctions(),
        strings: SduiStrings = SduiStrings(),
    ): SduiScreenTestResult {
        val fields = test.objectValue
            ?: return SduiScreenTestResult(null, listOf(SduiScreenTestFailure(-1, SduiScreenTestFailure.Check.STEP, "", "テストはオブジェクトで書く")))
        val name = fields["name"]?.stringValue
        val failures = mutableListOf<SduiScreenTestFailure>()
        val givenError = { message: String -> failures += SduiScreenTestFailure(-1, SduiScreenTestFailure.Check.STEP, "", message) }
        val given = readGiven(fields["given"], givenError)
        val steps = fields["steps"]?.arrayValue
        if (steps == null) givenError("steps が無い（配列で書く）")
        for (key in fields.keys.sorted()) if (key !in TEST_KEYS) givenError("知らないキー $key")
        if (failures.isNotEmpty() || given == null || steps == null) return SduiScreenTestResult(name, failures)

        val store = SduiStore(state = mergeGivenState(document.state, given.state), env = given.env)
        // 画面の data は読み込む前の値（status: idle）から始め、given.data で上書きする（描いたときに出る値と同じ）。
        for ((source, declared) in document.data) store.setData(SduiDataSourceState(declared).published, source)
        for ((source, value) in given.data) store.setData(value, source)
        val issues = mutableListOf<SduiIssue>()
        val calls = mutableListOf<JsonValue>()
        val requests = mutableListOf<JsonValue>()
        val recording = RecordingHandler(calls, given.actions)
        val reach = ScreenTestDataReach(store.value(JsonPath.of(SduiStore.DATA_SCOPE)).objectValue?.keys.orEmpty().toMutableSet())
        val runner = SduiActionRunner(
            store = store,
            actions = document.actions,
            handler = recording,
            fetcher = QueueFetcher(given.fetch, requests),
            functions = functions,
            report = { issues += it },
            strings = strings,
            // reload・loadMore は取得をせず、アプリに渡ったアクションと同じく actions に記録する。
            reload = { source -> recording.dataAction("reload", source) },
            loadMore = { source -> recording.dataAction("loadMore", source) },
            // setData は通信をしないので、画面と同じく値を替える（仕様 11.5 節）。見えない名前は、画面と同じく書かずに報告する。
            setData = { source, value ->
                if (reach.sees(source)) {
                    store.setData(SduiDataSourceState.written(value, store.value(JsonPath.of(SduiStore.DATA_SCOPE, source))), source)
                    SduiActionResult.Handled(value)
                } else {
                    SduiActionResult.NotHandled
                }
            },
        )
        val context = ScreenTestContext(store, runner, ScreenTestNodeIndex(document.body, document.navigation), functions, strings, issues, reach)
        val expect = ScreenTestExpect(context, calls, requests)
        for ((index, step) in steps.withIndex()) {
            val fail = { check: SduiScreenTestFailure.Check, target: String, message: String -> failures += SduiScreenTestFailure(index, check, target, message) }
            val stepFields = step.objectValue
            val kinds = stepFields?.keys?.filter { it in STEP_KINDS }.orEmpty()
            if (stepFields == null || stepFields.size != 1 || kinds.size != 1) {
                fail(SduiScreenTestFailure.Check.STEP, "", "手順は ${STEP_KINDS.joinToString("・")} のどれか 1 つのキーのオブジェクトで書く")
                continue
            }
            val value = stepFields.getValue(kinds[0])
            if (kinds[0] == "expect") {
                value.objectValue?.let { expect.check(it, fail) } ?: fail(SduiScreenTestFailure.Check.STEP, "", "expect はオブジェクトで書く")
            } else {
                context.perform(kinds[0], value, fail)
            }
            // 開いた画面が返した結果（given.actions の navigate の handled）で、手順の後に onResult を走らせる。
            reach.path = emptyList()
            var delivered = 0
            while (recording.results.isNotEmpty()) {
                val (onResult, result) = recording.results.removeFirst()
                if (++delivered > MAX_RESULTS_PER_STEP) {
                    recording.results.clear()
                    fail(SduiScreenTestFailure.Check.STEP, "", "onResult の中の navigate が続き、1 つの手順で $MAX_RESULTS_PER_STEP 回を超えた")
                    break
                }
                runner.run(onResult, RESULT_LOCATION, mapOf("result" to result))
            }
        }
        return SduiScreenTestResult(name, failures)
    }

    /** `given` の中身。読めなければ [error] に書いて `null`。 */
    private class Given(
        val state: Map<String, JsonValue>,
        val data: Map<String, JsonValue>,
        val env: JsonValue,
        val actions: Map<String, JsonValue>,
        val fetch: List<JsonValue>,
    )

    private fun readGiven(value: JsonValue?, error: (String) -> Unit): Given? {
        if (value == null) return Given(emptyMap(), emptyMap(), JsonValue.Object(emptyMap()), emptyMap(), emptyList())
        val fields = value.objectValue ?: return null.also { error("given はオブジェクトで書く") }
        var ok = true
        for (key in fields.keys.sorted()) {
            if (key !in GIVEN_KEYS) {
                error("given に知らないキー $key")
                ok = false
            }
        }
        fun obj(key: String): Map<String, JsonValue> {
            val v = fields[key] ?: return emptyMap()
            return v.objectValue ?: emptyMap<String, JsonValue>().also {
                error("given.$key はオブジェクトで書く")
                ok = false
            }
        }
        val state = obj("state")
        val data = obj("data")
        val env = obj("env")
        val actions = obj("actions")
        val fetch = fields["fetch"]?.let { v ->
            v.arrayValue ?: emptyList<JsonValue>().also {
                error("given.fetch は配列で書く")
                ok = false
            }
        }.orEmpty()
        return if (ok) Given(state, data, JsonValue.Object(env), actions, fetch) else null
    }

    private val TEST_KEYS = setOf("name", "given", "steps")

    /** 1 つの手順の後に走らせる onResult の数の上限（onResult の中の navigate が結果を返し続けても止まる）。 */
    private const val MAX_RESULTS_PER_STEP = 16

    /** onResult の報告の場所（描画の SduiView と同じ）。 */
    private const val RESULT_LOCATION = "onResult"
    private val GIVEN_KEYS = setOf("state", "data", "env", "actions", "fetch")
    private val STEP_KINDS = listOf("tap", "event", "input", "swipe", "menu", "swipeAction", "reorder", "data", "env", "expect")
}
