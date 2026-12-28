package io.github.flockstead.sdui.compose.navigation

import androidx.activity.ComponentActivity
import androidx.compose.runtime.remember
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.isFocused
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performSemanticsAction
import androidx.lifecycle.Lifecycle
import io.github.flockstead.sdui.compose.SduiConfiguration
import io.github.flockstead.sdui.compose.SduiView
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.action.SduiActionHandler
import io.github.flockstead.sdui.core.action.SduiActionResult
import io.github.flockstead.sdui.core.action.SduiDataFetcher
import io.github.flockstead.sdui.core.document.SduiAction
import io.github.flockstead.sdui.core.document.SduiAppDocument
import io.github.flockstead.sdui.core.document.SduiDocument
import kotlinx.coroutines.CompletableDeferred
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.ParameterizedRobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowLooper
import java.util.concurrent.TimeUnit

/**
 * 見えなくなった画面が、見えない間に何をしてよいか（共有の表 `schema/samples/hidden/table.json`）。隠し方ごとに全部の行を流す。
 * 動くものを足したら、テストでなく表に 1 行足す。
 */
@RunWith(ParameterizedRobolectricTestRunner::class)
@Config(sdk = [34])
class SduiHiddenScreenTest(private val id: String, private val op: String, private val row: JsonValue) {
    @get:Rule
    val rule = createAndroidComposeRule<ComponentActivity>()
    private val events = mutableListOf<String>()
    private val slow = CompletableDeferred<JsonValue>()

    private val app = SduiAppDocument.parse(
        """{"version": 1, "tabTransition": "none", "tabs": [
          {"id": "a", "label": "TabA", "icon": "house", "route": "a"}, {"id": "b", "label": "TabB", "icon": "house", "route": "b"}]}""",
    )

    private fun other(route: String): JsonValue = JsonValue.parse(
        """{"version": 1, "body": {"type": "column", "onAppear": {"type": "track", "name": "in $route"}, "children": [
          {"type": "text", "props": {"text": "$route"}}, {"type": "button", "props": {"title": "back $route"}, "onTap": {"type": "back"}}]}}""",
    )

    private fun wrapped(screen: JsonValue): JsonValue {
        val nav = listOf("modal", "sheet", "push").joinToString(",") {
            """{"type": "button", "props": {"title": "go $it"}, "onTap": {"type": "navigate", "route": "m", "presentation": "$it"}}"""
        }
        val body = checkNotNull(screen["body"]?.objectValue)
        val children = JsonValue.Array(JsonValue.parse("[$nav]").arrayValue.orEmpty() + body["children"]?.arrayValue.orEmpty())
        return JsonValue.Object(checkNotNull(screen.objectValue) + ("body" to JsonValue.Object(body + ("children" to children))))
    }

    private fun tap(title: String) {
        val node = rule.onNodeWithText(title)
        if (title.startsWith("Tab")) node.performClick() else node.performSemanticsAction(SemanticsActions.OnClick)
        rule.settle()
    }

    /** 端末の時計を 40 秒進める。裏にいる間は、前面の画面を待つ `waitForIdle` を呼ばない（毎回 2 秒待つ）。 */
    private fun advance() = repeat(40) {
        rule.mainClock.advanceTimeBy(1_000)
        ShadowLooper.idleMainLooper(1, TimeUnit.SECONDS)
    }

    /** [work] の間に起きたこと。 */
    private fun marks(work: () -> Unit): Set<String> {
        events.clear()
        work()
        advance()
        if (op != "background" && rule.onAllNodes(isFocused(), useUnmergedTree = true).fetchSemanticsNodes().isNotEmpty()) events += "focus"
        return events.toSet()
    }

    private fun show() {
        val handler = SduiActionHandler { action ->
            events += (action as? SduiAction.Track)?.name?.stringValue.orEmpty()
            SduiActionResult.Handled()
        }
        val fetcher = SduiDataFetcher { request ->
            val path = request["path"]?.stringValue.orEmpty()
            events += "fetch $path"
            if (path == "slow") slow.await()
            JsonValue.Str("ok")
        }
        rule.setContent {
            SduiConfiguration(actionHandler = handler, dataFetcher = fetcher) {
                SduiTabHost(app) { entry, _ ->
                    SduiView(remember(entry.id) { SduiDocument.parse(if (entry.route == "a") wrapped(checkNotNull(row["screen"])) else other(entry.route)) })
                }
            }
        }
        rule.settle()
    }

    private fun hide() {
        when (op) {
            SHOWN -> Unit
            "tab" -> tap("TabB")
            "background" -> rule.activityRule.scenario.moveToState(Lifecycle.State.CREATED)
            "modalTab" -> {
                tap("go modal")
                tap("TabB")
            }
            "modal", "sheet", "push" -> tap("go $op")
            else -> throw AssertionError("知らない隠し方：$op")
        }
    }

    private fun comeBack() {
        when (op) {
            "tab" -> tap("TabA")
            "background" -> {
                rule.activityRule.scenario.moveToState(Lifecycle.State.RESUMED)
                rule.settle()
            }
            "modalTab" -> {
                tap("TabA")
                tap("back m")
            }
            else -> tap("back m")
        }
    }

    @Test
    fun hiddenScreenDoesOnlyWhatTheTableSays() {
        val mark = checkNotNull(row["mark"]?.stringValue)
        val title = "$id（${row["name"]?.stringValue}）$op"
        show()
        row["press"]?.stringValue?.let(::tap)
        hide()
        val during = marks { slow.complete(JsonValue.Str("ok")) }
        if (op == SHOWN) return assertTrue("$title：隠さなければ起きる", mark in during)
        if (op in row.names("open")) return
        assertEquals("$title：見えない間", op in row.names("during"), mark in during)
        assertEquals("$title：戻った後", op in row.names("after"), mark in marks(::comeBack))
    }

    companion object {
        /** 隠さない（表の行が、動くものを本当に動かしているかを見る）。 */
        private const val SHOWN = "shown"

        private fun JsonValue.names(key: String): List<String> = this[key]?.arrayValue.orEmpty().mapNotNull { it.stringValue }

        @JvmStatic
        @ParameterizedRobolectricTestRunner.Parameters(name = "{0} {1}")
        fun cases(): List<Array<Any>> {
            val table = sampleTable("hidden/table.json")
            val ops = listOf(SHOWN) + requireNotNull(table["ops"]?.objectValue).keys
            return requireNotNull(table["rows"]?.arrayValue).flatMap { row -> ops.map { arrayOf(requireNotNull(row["id"]?.stringValue), it, row) } }
        }
    }
}
