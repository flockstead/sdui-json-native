package io.github.flockstead.sdui.core

import io.github.flockstead.sdui.core.action.SduiActionResult
import io.github.flockstead.sdui.core.action.SduiActionRunner
import io.github.flockstead.sdui.core.action.SduiChainActivity
import io.github.flockstead.sdui.core.action.SduiDataFetcher
import io.github.flockstead.sdui.core.action.SduiError
import io.github.flockstead.sdui.core.document.SduiAction
import io.github.flockstead.sdui.core.document.SduiActionList
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlin.test.fail

/** `schema/samples/events/unfinished.json`・`unfinished-walks.json` の 1 行を、本物のランナーで進める（手の書き方は unfinished.json の説明）。 */
internal class ChainWalk(private val name: String, state: JsonValue, actions: Map<String, JsonValue>) : AutoCloseable {
    private val issues = mutableListOf<SduiIssue>()
    private val store = SduiStore(state)
    private val activity = SduiChainActivity()
    private val actions = actions.mapValues { (key, list) -> SduiActionList.parse(list, "actions.$key", issues) }

    // その場で走らせるので、launch・返事・取り消しから戻ったら、次に待つ所まで進んでいる。
    private val scope = CoroutineScope(Dispatchers.Unconfined)
    private val jobs = HashMap<Int, Job>()

    /** 列ごとの、待っている返事（真なら成功）。 */
    private val answers = HashMap<Int, CompletableDeferred<Boolean>>()
    private var index = 0

    val live: JsonValue get() = store.value(JsonPath.of("state"))
    val saved: JsonValue get() = activity.settled(live)

    fun apply(step: JsonValue) {
        val at = "$name step $index"
        val run = step["run"]
        val cancel = run(step, "cancel")
        val answer = run(step, "answer")
        val finish = run(step, "finish")
        when {
            run != null -> start(index, run)
            cancel != null -> {
                jobs.getValue(cancel).cancel()
                assertEquals(step["late"]?.boolValue != true, jobs.getValue(cancel).isCompleted, at)
            }
            answer != null -> answers.getValue(answer).complete(step["ok"]?.boolValue ?: fail(at))
            finish != null -> {
                answers.getValue(finish).complete(true)
                assertTrue(jobs.getValue(finish).isCompleted, at)
            }
            else -> {
                val path = JsonPath(listOf("state") + (step["input"]?.stringValue ?: fail(at)).split("."))
                store.set(step["value"] ?: fail(at), path)
                activity.record("input", path)
            }
        }
        assertEquals(emptyList(), issues, at)
        index++
    }

    private fun run(step: JsonValue, key: String): Int? = step[key]?.numberValue?.toInt()

    private fun start(index: Int, run: JsonValue) {
        val fetcher = SduiDataFetcher { request ->
            val answer = CompletableDeferred<Boolean>()
            answers[index] = answer
            val ok = when (request["path"]?.stringValue) {
                "wait" -> answer.await()
                "slow" -> withContext(NonCancellable) { answer.await() }
                "fail" -> false
                else -> true
            }
            if (ok) JsonValue.Null else throw SduiError("失敗")
        }
        val runner = SduiActionRunner(store, actions, handler = { if (it is SduiAction.Alert) awaitCancellation() else SduiActionResult.Failed(SduiError("失敗")) }, fetcher = fetcher, report = { issues += it })
        val list = SduiActionList.parse(run, "run$index", issues)
        jobs[index] = scope.launch(SduiChainActivity.Writer(activity, "run$index")) { runner.run(list, "run$index") }
    }

    override fun close() = scope.cancel()
}
