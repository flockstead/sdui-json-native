package io.github.flockstead.sdui.compose.navigation

import android.app.Dialog
import androidx.activity.ComponentActivity
import androidx.compose.runtime.remember
import androidx.compose.ui.platform.ComposeView
import androidx.compose.ui.platform.ViewRootForTest
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createEmptyComposeRule
import io.github.flockstead.sdui.compose.SduiConfiguration
import io.github.flockstead.sdui.compose.SduiView
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.action.SduiActionHandler
import io.github.flockstead.sdui.core.action.SduiActionResult
import io.github.flockstead.sdui.core.action.SduiDataFetcher
import io.github.flockstead.sdui.core.document.SduiAction
import io.github.flockstead.sdui.core.document.SduiDocument
import io.github.flockstead.sdui.core.document.SduiNavigationStack
import io.github.flockstead.sdui.core.document.SduiPresentation
import kotlinx.coroutines.CompletableDeferred
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowDialog

/**
 * 前の動きを待たずに続けてかけた画面の操作（`back` のすぐ後の `navigate` など）を、共有の表
 * （`schema/samples/navigation-bursts/bursts.json`）の組で確かめる。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w400dp-h800dp-mdpi")
class SduiNavigationBurstTest {
    @get:Rule
    val rule = createEmptyComposeRule()

    private val activity = Robolectric.buildActivity(ComponentActivity::class.java).setup()
    private val log = mutableListOf<String>()
    private val documents = HashMap<String, SduiDocument>()
    private var gate = CompletableDeferred<JsonValue>()
    private var navigator: SduiNavigator? = null
    private var next = 0

    @After
    fun close() {
        activity.close()
    }

    @Test
    fun atOnce() = check(frames = 0)

    @Test
    fun whileMoving() = check(frames = 5)

    /** [frames] は、続ける操作の間に進めるフレームの数（0 なら同じ順番の中で続ける）。 */
    private fun check(frames: Int) {
        val cases = requireNotNull(sampleTable("navigation-bursts/bursts.json")["cases"]?.arrayValue)
        fun names(case: JsonValue, key: String) = case[key]?.arrayValue.orEmpty().map { it.stringValue.orEmpty() }
        show()
        val failures = mutableListOf<String>()
        for (case in cases) {
            log.clear()
            apply("root")
            rule.settleFrames()
            log.removeAll { it.endsWith(" out") }
            names(case, "start").forEach {
                apply(it)
                rule.settleFrames()
            }
            val before = visible(requireNotNull(navigator).stack)
            if (frames == 0) {
                rule.runOnUiThread { names(case, "ops").forEach(::run) }
            } else {
                rule.mainClock.autoAdvance = false
                for (op in names(case, "ops")) {
                    apply(op)
                    repeat(frames) { rule.mainClock.advanceTimeByFrame() }
                }
                rule.mainClock.autoAdvance = true
            }
            rule.settleFrames()
            // 待っていた返事が届く。閉じた画面の列は、もう取り消されている。
            rule.runOnUiThread { gate.complete(JsonValue.Null) }
            rule.settleFrames()
            gate = CompletableDeferred()
            failures += problems(before).map { "${names(case, "start")} ${names(case, "ops")}：$it" }
        }
        assertEquals("", failures.joinToString("\n"))
    }

    /** [before] は、続けてかける前に出ていた画面。 */
    private fun problems(before: Set<String>): List<String> {
        val stack = requireNotNull(navigator).stack
        val routes = stack.entries.map { it.route }
        val shown = visible(stack)
        val found = mutableListOf<String>()
        val now = front()
        if (now != routes.last()) found += "${routes.last()} のはずが $now"
        for (route in (routes + log.map { it.substringBefore(' ') }).toSet()) {
            val change = log.count { it == "$route in" } - log.count { it == "$route out" }
            val want = if (route in shown) 1 else 0
            // 出ていなかった画面が、描く前に覆われた（まだ出ていないまま）。
            val unseen = route in shown && route != routes.last() && route !in before && change == 0
            if (change != want && !unseen) found += "$route の出入りの差が $change（$want のはず）"
            if (route !in routes && "$route late" in log) found += "閉じた画面 $route の列が続いた"
        }
        return if (found.isEmpty()) found else found + "履歴 $routes、記録 $log"
    }

    /** 出ていることになる画面：いちばん上と、シート・モーダルの下。 */
    private fun visible(stack: SduiNavigationStack): Set<String> = stack.layers.map { it.last().route }.toSet()

    private fun document(route: String) = documents.getOrPut(route) {
        SduiDocument.parse(
            """{"version": 1, "navigation": {"title": "題"}, "body": {"type": "column",
              "onAppear": [{"type": "request", "request": {}}, {"type": "track", "name": "$route late"}], "children": [
              {"type": "text", "props": {"text": "画面$route。"},
               "onAppear": {"type": "track", "name": "$route in"}, "onDisappear": {"type": "track", "name": "$route out"}}]}}""",
        )
    }

    private fun show() {
        rule.runOnUiThread {
            activity.get().setContentView(
                ComposeView(activity.get()).apply {
                    setContent {
                        SduiConfiguration(
                            actionHandler = remember {
                                SduiActionHandler { action ->
                                    (action as? SduiAction.Track)?.let { log += it.name.stringValue.orEmpty() }
                                    SduiActionResult.Handled()
                                }
                            },
                            dataFetcher = remember { SduiDataFetcher { gate.await() } },
                        ) {
                            SduiNavigationHost(root = "0") { entry, nav ->
                                navigator = nav
                                SduiView(document(entry.route))
                            }
                        }
                    }
                },
            )
        }
        rule.settleFrames()
    }

    private fun apply(op: String) = rule.runOnUiThread { run(op) }

    private fun run(op: String) {
        val nav = requireNotNull(navigator)
        next += 1
        when (op) {
            "push" -> nav.navigate("$next")
            "modal" -> nav.navigate("$next", presentation = SduiPresentation.Modal())
            "sheet" -> nav.navigate("$next", presentation = SduiPresentation.Sheet())
            "root" -> nav.navigate("$next", presentation = SduiPresentation.Root)
            "back" -> nav.back()
            "dismiss" -> nav.dismiss()
            else -> throw AssertionError(op)
        }
    }

    private fun front(): String {
        val windows = listOf(activity.get().window) + ShadowDialog.getShownDialogs().filter(Dialog::isShowing).mapNotNull { it.window }
        val top = windows.last().decorView
        return rule.onAllNodes(hasText("画面", substring = true)).fetchSemanticsNodes()
            .filter { it.layoutInfo.isPlaced && (it.root as ViewRootForTest).view.rootView === top }
            .joinToString("+") { it.config[SemanticsProperties.Text].joinToString("") { text -> text.text }.removePrefix("画面").removeSuffix("。") }
    }
}
