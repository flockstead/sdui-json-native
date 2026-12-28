package io.github.flockstead.sdui.compose.navigation

import android.app.Dialog
import androidx.activity.ComponentActivity
import androidx.compose.runtime.remember
import androidx.compose.ui.platform.ComposeView
import androidx.compose.ui.platform.ViewRootForTest
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createEmptyComposeRule
import io.github.flockstead.sdui.compose.SduiConfiguration
import io.github.flockstead.sdui.compose.SduiView
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.action.SduiActionHandler
import io.github.flockstead.sdui.core.action.SduiActionResult
import io.github.flockstead.sdui.core.action.SduiDataFetcher
import io.github.flockstead.sdui.core.document.SduiAction
import io.github.flockstead.sdui.core.document.SduiAppDocument
import io.github.flockstead.sdui.core.document.SduiDocument
import io.github.flockstead.sdui.core.document.SduiPresentation
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.first
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowDialog

/**
 * パネル・積む画面・モーダル・シート・タブ・回転を組み合わせて、いちばん手前に出ているものを共有の表
 * （`schema/samples/panel-stack/walks.json`）と比べる。iOS は `PanelStackTests` が同じ表を読む。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w400dp-h800dp-mdpi")
class SduiPanelStackTest {
    @get:Rule
    val rule = createEmptyComposeRule()

    private val activity = Robolectric.buildActivity(ComponentActivity::class.java).setup()

    /** パネルの `bind` に書く値を画面に送る口（`home` か `other` と値）。閉じた画面に残った列も待っているので、待っている全部に届ける。 */
    private val values = MutableSharedFlow<Pair<String, Boolean>>(extraBufferCapacity = 1)
    private val log = mutableListOf<String>()
    private var navigator: SduiNavigator? = null
    private var portrait = true

    @After
    fun close() {
        activity.close()
    }

    @Test
    fun theFrontIsTheOneInTheTable() = check("steps")

    @Test
    fun theFrontIsTheOneInTheTableAfterRecreation() = check("turns")

    private fun check(walk: String) {
        val table = sampleTable("panel-stack/walks.json")
        val steps = requireNotNull(table[walk]?.arrayValue).map { it["op"]?.stringValue.orEmpty() to it["front"]?.stringValue.orEmpty() }
        // 出し入れの判定は、パネルを出す辺によらない（iOS は辺ごとに出し方が違うので、両方で回す）。
        val edge = "bottom"
        show(edge)
        assertEquals("home", front())
        val failures = mutableListOf<String>()
        steps.forEachIndexed { index, (op, expected) ->
            apply(op, edge)
            val now = front()
            if (now != expected) failures += "#$index …${steps.subList((index - 4).coerceAtLeast(0), index + 1).joinToString(" ") { it.first }}：$expected のはずが $now"
            // 上に積んだ画面が無ければ、パネルの中身が出た回数と消えた回数の差が、出ているかどうかと同じ。
            if (expected in setOf("home", "panel", "tab")) {
                val shown = log.count { it == "home in" } - log.count { it == "home out" }
                if (shown != if (expected == "panel") 1 else 0) failures += "#$index $op：出入りの数が合わない（$shown）"
            }
        }
        if ("dismiss" in log) failures += "利用者が閉じていないのに onDismiss が走った"
        assertEquals("", failures.joinToString("\n"))
    }

    /** [text] とパネルの画面。テストが値を送るたびに、パネルの `bind` を書く。 */
    private fun screen(name: String, text: String, panel: String, edge: String): SduiDocument {
        val drive = """{"type": "request", "request": {"to": "$name"}, "onSuccess": {"type": "setState", "path": "open", "value": "${'$'}{result}"}}"""
        return SduiDocument.parse(
            """
            {"version": 1, "state": {"open": false}, "navigation": {"title": "題"}, "body": {"type": "column", "onAppear": [${List(DRIVES) { drive }.joinToString()}], "children": [
              {"type": "text", "props": {"text": "$text"}},
              {"type": "panel", "props": {"bind": "open", "edge": "$edge"}, "onDismiss": {"type": "track", "name": "dismiss"},
               "onAppear": {"type": "track", "name": "$name in"}, "onDisappear": {"type": "track", "name": "$name out"},
               "children": [{"type": "text", "props": {"text": "$panel"}}]}
            ]}}
            """,
        )
    }

    private fun show(edge: String) {
        val home = screen("home", "最初の画面", "パネル", edge)
        val other = screen("other", "別の画面", "別の画面のパネル", edge)
        assertEquals(emptyList<Any>(), home.issues)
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
                            dataFetcher = remember { SduiDataFetcher { request -> JsonValue.Bool(values.first { it.first == request["to"]?.stringValue }.second) } },
                        ) {
                            SduiTabHost(APP) { entry, nav ->
                                navigator = nav
                                SduiView(
                                    when (entry.route) {
                                        "home" -> home
                                        "tab" -> TAB
                                        else -> other
                                    },
                                )
                            }
                        }
                    }
                },
            )
        }
        rule.settleFrames()
    }

    private fun apply(op: String, edge: String) {
        val nav = requireNotNull(navigator)
        when (op) {
            "open", "close" -> values.tryEmit("home" to (op == "open"))
            "openOther", "closeOther" -> values.tryEmit("other" to (op == "openOther"))
            "rotate" -> {
                portrait = !portrait
                RuntimeEnvironment.setQualifiers(if (portrait) "+port" else "+land")
                rule.runOnUiThread { activity.recreate() }
                show(edge)
            }
            else -> rule.runOnUiThread {
                when (op) {
                    "push" -> nav.navigate("other")
                    "modal" -> nav.navigate("other", presentation = SduiPresentation.Modal())
                    "sheet" -> nav.navigate("other", presentation = SduiPresentation.Sheet())
                    "back" -> nav.back()
                    "tabA" -> nav.navigate("home", presentation = SduiPresentation.Root)
                    "tabB" -> nav.navigate("tab", presentation = SduiPresentation.Root)
                    else -> throw AssertionError("知らない操作：$op")
                }
            }
        }
        rule.settleFrames()
    }

    /** いちばん手前の窓（後から出したダイアログほど手前）に出ているもの。 */
    private fun front(): String {
        val windows = listOf(activity.get().window) + ShadowDialog.getShownDialogs().filter(Dialog::isShowing).mapNotNull { it.window }
        val top = windows.last().decorView
        val shown = NAMES.filter { (text, _) ->
            rule.onAllNodes(hasText(text)).fetchSemanticsNodes().any { it.layoutInfo.isPlaced && (it.root as ViewRootForTest).view.rootView === top }
        }
        return shown.values.joinToString("+").ifEmpty { "なし" }
    }

    private companion object {
        const val DRIVES = 200
        val NAMES = mapOf("最初の画面" to "home", "パネル" to "panel", "別の画面" to "other", "別の画面のパネル" to "otherPanel", "別のタブ" to "tab")
        val APP = SduiAppDocument.parse(
            """{"version": 1, "tabs": [{"id": "a", "label": "A", "icon": "house", "route": "home"}, {"id": "b", "label": "B", "icon": "house", "route": "tab"}]}""",
        )
        val TAB = SduiDocument.parse("""{"version": 1, "body": {"type": "text", "props": {"text": "別のタブ"}}}""")
    }
}
