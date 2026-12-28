package io.github.flockstead.sdui.compose.navigation

import androidx.activity.ComponentActivity
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.SemanticsNodeInteraction
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onLast
import androidx.compose.ui.test.performSemanticsAction
import io.github.flockstead.sdui.compose.SduiView
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.document.SduiAppDocument
import io.github.flockstead.sdui.core.document.SduiDocument
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowDialog

/**
 * 離れる前の確認がどの操作で出るかの共有の表（`schema/samples/leave/walks.json`）を、標準のホストの本物のボタン・シート・
 * 戻る操作でかける（判定だけはコアの `LeaveGuardTest`）。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "en-w400dp-h800dp-mdpi")
class SduiLeaveWalkTest {
    @get:Rule
    val rule = createAndroidComposeRule<ComponentActivity>()

    private var walk by mutableStateOf(0)
    private var navigator: SduiNavigator? = null

    @Test
    fun walks() {
        val cases = requireNotNull(sampleTable("leave/walks.json")["cases"]?.arrayValue).filter { it["only"]?.stringValue != "ios" }
        assertEquals("表が無い", true, cases.size > 10)
        val app = SduiAppDocument.parse(
            """{"version": 1, "tabs": [{"id": "a", "label": "TabA", "route": "home"}, {"id": "b", "label": "TabB", "route": "other"}]}""",
        )
        rule.setContent {
            key(walk) {
                SduiTabHost(app) { entry, navigator ->
                    this.navigator = navigator
                    SduiView(remember(entry.id) { document(entry.route) })
                }
            }
        }
        val failures = mutableListOf<String>()
        for (case in cases) {
            rule.runOnIdle { walk++ }
            rule.waitForIdle()
            for (step in requireNotNull(case["steps"]?.arrayValue)) {
                val operation = requireNotNull(step["do"]?.arrayValue)
                run(operation)
                rule.waitForIdle()
                val want = step["stack"]?.arrayValue?.map { it.stringValue } to step["asks"]?.stringValue
                val got = routes to asked()
                if (got != want) {
                    failures += "${case["name"]?.stringValue}：${operation.map { it.canonicalJson }} の後が $got（$want のはず）"
                    break
                }
            }
        }
        assertEquals("", failures.joinToString("\n"))
    }

    private val routes: List<String> get() = rule.runOnIdle { requireNotNull(navigator).stack.entries.map { it.route } }

    /** 出ている確認の画面（もう閉じた画面のものが残っていても見つける）。 */
    private fun asked(): String? =
        listOf("home", "a", "b", "c").firstOrNull { rule.onAllNodesWithText("$it を破棄").fetchSemanticsNodes().isNotEmpty() }

    private fun run(operation: List<JsonValue>) {
        val route = operation.getOrNull(1)?.stringValue.orEmpty()
        val top = routes.last()
        when (val name = operation.first().stringValue) {
            "open" -> tap(hasText("${operation[2].stringValue} $route $top"))
            "confirm" -> tap(hasText("${operation[2].boolValue} $route"))
            "button" -> {
                val stack = rule.runOnIdle { requireNotNull(navigator).stack }
                tap(hasContentDescription(if (stack.entries.last().modal) "Close" else "Back"))
            }
            // 払うのと同じ道を通る、読み上げの「閉じる」。
            "sheetDown" -> rule.onNode(SemanticsMatcher.keyIsDefined(SemanticsActions.Dismiss)).performSemanticsAction(SemanticsActions.Dismiss)
            "systemBack" -> systemBack()
            "reselect" -> tap(hasText("TabA"))
            "back" -> tap(hasText("back $top"))
            "stay" -> tap(hasText("続ける"))
            "leave" -> tap(hasText("破棄する"))
            else -> error("unknown operation: $name")
        }
    }

    private fun tap(matcher: SemanticsMatcher) {
        val node: SemanticsNodeInteraction = rule.onAllNodes(matcher).onLast()
        node.performSemanticsAction(SemanticsActions.OnClick)
        rule.waitForIdle()
    }

    @Suppress("DEPRECATION")
    private fun systemBack() {
        rule.runOnUiThread {
            val dialog = ShadowDialog.getShownDialogs().lastOrNull { it.isShowing }
            if (dialog != null) dialog.onBackPressed() else rule.activity.onBackPressedDispatcher.onBackPressed()
        }
    }

    /** `draft` が真の間だけ確かめる画面。`a`・`b`・`c` をどの出し方でも開ける。 */
    private fun document(route: String): SduiDocument {
        val opens = listOf("a", "b", "c").flatMap { to ->
            listOf("push", "modal", "sheet", "root").map { how ->
                """{"type": "button", "props": {"title": "$how $to $route"}, "onTap": {"type": "navigate", "route": "$to", "presentation": "$how"}}"""
            }
        }
        val sets = listOf(true, false).map {
            """{"type": "button", "props": {"title": "$it $route"}, "onTap": {"type": "setState", "path": "draft", "value": $it}}"""
        }
        val back = """{"type": "button", "props": {"title": "back $route"}, "onTap": {"type": "back"}}"""
        return SduiDocument.parse(
            """
            {"state": {"draft": false}, "navigation": {"title": "題", "confirmLeave":
              {"when": "${'$'}{state.draft}", "title": "$route を破棄", "leave": "破棄する", "stay": "続ける"}},
             "body": {"type": "column", "children": [${(opens + sets + back).joinToString(", ")}]}}
            """,
        )
    }
}
