package io.github.flockstead.sdui.compose.navigation

import android.app.DatePickerDialog
import androidx.activity.ComponentActivity
import androidx.compose.runtime.remember
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performSemanticsAction
import io.github.flockstead.sdui.compose.SduiView
import io.github.flockstead.sdui.core.document.SduiAppDocument
import io.github.flockstead.sdui.core.document.SduiDocument
import io.github.flockstead.sdui.core.document.SduiPresentation
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.ParameterizedRobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowDialog

/**
 * `picker` の一覧・`menu`・`datePicker` のダイアログを開いている間に、遅れて届いた `navigate` で画面が移ったら閉じ、戻っても開き直さない
 * （別の窓なので、残すと新しい画面の手前に出たままになる）。
 */
@RunWith(ParameterizedRobolectricTestRunner::class)
@Config(sdk = [34])
class SduiPopupVisibilityTest(private val opener: String, private val op: String) {
    @get:Rule
    val rule = createAndroidComposeRule<ComponentActivity>()
    private lateinit var navigator: SduiNavigator

    private fun isOpen(): Boolean = if (opener == "date") {
        ShadowDialog.getShownDialogs().any { it is DatePickerDialog && it.isShowing }
    } else {
        rule.onAllNodes(hasText("項目")).fetchSemanticsNodes().isNotEmpty()
    }

    @Test
    fun itClosesWhenTheScreenIsLeft() {
        rule.setContent {
            SduiTabHost(APP) { entry, nav ->
                navigator = nav
                SduiView(remember(entry.id) { if (entry.route == "a") SCREEN else OTHER })
            }
        }
        rule.waitForIdle()
        rule.onNodeWithText(opener).performSemanticsAction(SemanticsActions.OnClick)
        rule.waitForIdle()
        assertTrue("開いていない", isOpen())

        rule.runOnUiThread {
            when (op) {
                "tab" -> navigator.navigate("b", presentation = SduiPresentation.Root)
                "modal" -> navigator.navigate("m", presentation = SduiPresentation.Modal())
                "sheet" -> navigator.navigate("m", presentation = SduiPresentation.Sheet())
                else -> navigator.navigate("m")
            }
        }
        rule.waitForIdle()
        assertEquals("移った後", false, isOpen())

        rule.runOnUiThread { if (op == "tab") navigator.navigate("a", presentation = SduiPresentation.Root) else navigator.back() }
        rule.waitForIdle()
        assertEquals("戻った後", false, isOpen())
    }

    companion object {
        private val APP = SduiAppDocument.parse(
            """{"version": 1, "tabTransition": "none", "tabs": [
              {"id": "a", "label": "A", "icon": "house", "route": "a"}, {"id": "b", "label": "B", "icon": "house", "route": "b"}]}""",
        )
        private val OTHER = SduiDocument.parse("""{"version": 1, "body": {"type": "text", "props": {"text": "別の画面"}}}""")
        private val SCREEN = SduiDocument.parse(
            """
            {"version": 1, "body": {"type": "column", "children": [
              {"type": "picker", "props": {"bind": "p", "placeholder": "picker", "options": [{"value": "x", "label": "項目"}]}},
              {"type": "button", "props": {"title": "menu"}, "menu": [{"label": "項目", "onTap": {"type": "setState", "path": "p", "value": 1}}]},
              {"type": "datePicker", "props": {"bind": "d", "placeholder": "date"}}
            ]}}
            """,
        )

        @JvmStatic
        @ParameterizedRobolectricTestRunner.Parameters(name = "{0} {1}")
        fun cases(): List<Array<Any>> = listOf("picker", "menu", "date").flatMap { opener ->
            listOf("tab", "modal", "sheet", "push").map { arrayOf(opener, it) }
        }
    }
}
