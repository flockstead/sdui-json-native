package io.github.flockstead.sdui.compose

import android.app.DatePickerDialog
import android.content.res.Configuration
import androidx.activity.ComponentActivity
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.ComposeView
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.ExperimentalTestApi
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assertIsFocused
import androidx.compose.ui.test.assertIsNotFocused
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.test.performTextInputSelection
import androidx.compose.ui.text.TextRange
import androidx.lifecycle.Lifecycle
import io.github.flockstead.sdui.core.document.SduiDocument
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowDialog
import org.robolectric.shadows.ShadowSystemClock
import java.time.Duration

/** 端末の回転などで Activity を作り直しても、入力の途中と、開いた一覧・メニュー・日付のダイアログが残る（仕様 13.1 節。iOS と同じ）。 */
@OptIn(ExperimentalTestApi::class)
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w320dp-h480dp-mdpi")
class SduiInputRecreateTest {
    @get:Rule
    val rule = createAndroidComposeRule<ComponentActivity>()

    private var shown by mutableStateOf(true)

    private fun show(children: String) {
        val document = SduiDocument.parse(
            """
            {"version": 1, "state": {"t": "こんにちは", "blurs": 0, "c": "a", "d": "2026-12-01", "off": false, "open": true},
             "body": {"type": "column", "props": {"width": "fill"}, "children": [$children]}}
            """,
        )
        rule.activityRule.scenario.onActivity { activity ->
            activity.setContentView(ComposeView(activity).apply { setContent { if (shown) SduiView(document) } })
        }
        rule.waitForIdle()
    }

    private fun recreate(children: String) {
        rule.activityRule.scenario.recreate()
        show(children)
    }

    private fun selection(): TextRange? =
        rule.onNode(hasSetTextAction()).fetchSemanticsNode().config.getOrNull(SemanticsProperties.TextSelectionRange)

    @Test
    fun theFocusedFieldKeepsItsFocusAndSelection() {
        show(FIELD)
        rule.onNode(hasSetTextAction()).performClick()
        rule.onNode(hasSetTextAction()).performTextInputSelection(TextRange(1, 3))
        rule.waitForIdle()
        repeat(2) {
            recreate(FIELD)
            rule.onNode(hasSetTextAction()).assertIsFocused()
            assertEquals(TextRange(1, 3), selection())
            // 作り直しでは欄を離れていない。
            rule.onNodeWithText("離れた 0").assertExists()
        }
        // 作り直した後に離れたら、1 回だけ実行する。
        rule.onNodeWithText("外す").performClick()
        rule.waitUntil(5_000) { rule.onAllNodes(hasText("離れた 1")).fetchSemanticsNodes().isNotEmpty() }
        rule.onNodeWithText("離れた 1").assertExists()
        recreate(FIELD)
        rule.onNode(hasSetTextAction()).assertIsNotFocused()
    }

    /** スクロール・一覧の中（外すときにもう一度保存する所）の欄も同じ。 */
    @Test
    fun aFocusedFieldInAScrollOrListKeepsItsFocus() {
        for (children in listOf(SCROLL, LIST)) {
            show(children)
            rule.onNode(hasSetTextAction()).performClick()
            rule.onNode(hasSetTextAction()).performTextInputSelection(TextRange(1, 3))
            rule.waitForIdle()
            recreate(children)
            rule.onNode(hasSetTextAction()).assertIsFocused()
            assertEquals(TextRange(1, 3), selection())
        }
    }

    /** アプリが裏にいる間に構成が変わったとき（保存した後で作り直しが決まる）も同じ。 */
    @Test
    fun recreatingInTheBackgroundKeepsTheFocus() {
        show(FIELD)
        rule.onNode(hasSetTextAction()).performClick()
        rule.waitForIdle()
        rule.activityRule.scenario.moveToState(Lifecycle.State.CREATED)
        recreate(FIELD)
        rule.activityRule.scenario.moveToState(Lifecycle.State.RESUMED)
        rule.waitForIdle()
        rule.onNode(hasSetTextAction()).assertIsFocused()
        rule.onNodeWithText("離れた 0").assertExists()
    }

    /** 開いたパネルの中の欄（別の窓）も同じ。 */
    @Test
    fun aFocusedFieldInAPanelKeepsItsFocus() {
        show(PANEL)
        rule.onNode(hasSetTextAction()).performSemanticsAction(SemanticsActions.RequestFocus)
        rule.onNode(hasSetTextAction()).performTextInputSelection(TextRange(2))
        rule.waitForIdle()
        recreate(PANEL)
        rule.onNode(hasSetTextAction()).assertIsFocused()
        assertEquals(TextRange(2), selection())
    }

    /** ボタンで開いた（開いた回数が 0 でない）パネルの中の、欄の選択とスクロールの位置も残る。 */
    @Test
    fun aPanelOpenedByAButtonKeepsItsSelectionAndScroll() {
        show(BUTTON_PANEL)
        rule.onNodeWithText("開く").performClick()
        rule.waitForIdle()
        rule.onNode(hasSetTextAction()).performSemanticsAction(SemanticsActions.RequestFocus)
        rule.onNode(hasSetTextAction()).performTextInputSelection(TextRange(1, 3))
        rule.onNode(SCROLLS).performSemanticsAction(SemanticsActions.ScrollBy) { it(0f, 10f) }
        rule.waitForIdle()
        recreate(BUTTON_PANEL)
        assertEquals(TextRange(1, 3), selection())
        assertEquals(10f, scrolled(), 0.5f)
        // 閉じて開き直したら、初めから。
        rule.onNodeWithText("閉じる").performSemanticsAction(SemanticsActions.OnClick)
        rule.waitForIdle()
        rule.onNodeWithText("開く").performClick()
        rule.waitForIdle()
        assertEquals(0f, scrolled(), 0f)
    }

    private fun scrolled(): Float = rule.onNode(SCROLLS).fetchSemanticsNode().config[SemanticsProperties.VerticalScrollAxisRange].value()

    /** 作り直してからずっと後に出てきた項目（一覧の外にあったものなど）は、勝手に開かない。 */
    @Test
    fun aPickerThatComesBackMuchLaterIsClosed() {
        for ((seconds, opens) in listOf(4L to true, 6L to false)) {
            shown = true
            show(PICKER)
            rule.onNodeWithText("えー").performClick()
            rule.waitForIdle()
            rule.activityRule.scenario.recreate()
            shown = false
            show(PICKER)
            ShadowSystemClock.advanceBy(Duration.ofSeconds(seconds))
            shown = true
            rule.waitForIdle()
            assertEquals("$seconds 秒後", opens, rule.onAllNodes(hasText("びー")).fetchSemanticsNodes().isNotEmpty())
        }
    }

    @Test
    fun anOpenPickerStaysOpen() {
        show(PICKER)
        rule.onNodeWithText("えー").performClick()
        rule.waitForIdle()
        recreate(PICKER)
        rule.onNodeWithText("びー").performClick()
        rule.waitForIdle()
        recreate(PICKER)
        // 選んで閉じた一覧は開かない。
        rule.onNodeWithText("えー").assertDoesNotExist()
        rule.onNodeWithText("びー").assertExists()
    }

    @Test
    fun anOpenMenuStaysOpen() {
        show(MENU)
        rule.onNodeWithText("操作").performClick()
        rule.waitForIdle()
        rule.onNodeWithText("消す").assertExists()
        recreate(MENU)
        rule.onNodeWithText("消す").performClick()
        rule.waitForIdle()
        recreate(MENU)
        rule.onNodeWithText("消す").assertDoesNotExist()
    }

    @Test
    fun anOpenDateDialogStaysOpenWithTheChosenDay() {
        show(DATE)
        rule.onNodeWithText("2026", substring = true).performClick()
        rule.waitForIdle()
        rule.runOnUiThread { dialog().datePicker.updateDate(2026, 11, 24) }
        recreate(DATE)
        assertTrue(dialog().isShowing)
        val picker = dialog().datePicker
        assertEquals(listOf(2026, 11, 24), listOf(picker.year, picker.month, picker.dayOfMonth))
        rule.runOnUiThread { dialog().dismiss() }
        recreate(DATE)
        assertFalse(dialog().isShowing)
    }

    /** 作り直さずに窓の向きが変わったとき（画面の分割・折りたたみ端末）も、選びかけた日のまま、その向きの形で開き直す。 */
    @Test
    fun anOpenDateDialogFollowsTheWindowWithoutRecreating() {
        show(DATE)
        rule.onNodeWithText("2026", substring = true).performClick()
        rule.waitForIdle()
        val before = dialog()
        rule.runOnUiThread { before.datePicker.updateDate(2026, 11, 24) }
        turn(Configuration.ORIENTATION_LANDSCAPE)
        assertFalse(before.isShowing)
        assertTrue(dialog().isShowing)
        val picker = dialog().datePicker
        assertEquals(listOf(2026, 11, 24), listOf(picker.year, picker.month, picker.dayOfMonth))
        // 閉じた後は、向きが変わっても開かない。
        rule.runOnUiThread { dialog().dismiss() }
        turn(Configuration.ORIENTATION_PORTRAIT)
        assertFalse(dialog().isShowing)
    }

    /** 窓の向きを、作り直さずに変える（`setQualifiers` は Activity を作り直すので、構成だけを配る）。 */
    private fun turn(to: Int) {
        val configuration = Configuration(rule.activity.resources.configuration).apply { orientation = to }
        rule.runOnUiThread { rule.activity.window.decorView.dispatchConfigurationChanged(configuration) }
        rule.waitForIdle()
    }

    private fun dialog() = ShadowDialog.getLatestDialog() as DatePickerDialog

    private companion object {
        // ボタンが先頭：Robolectric はタッチの状態でないので、外したフォーカスは画面の最初のものへ戻る（欄が最初だと欄に戻る）。
        const val FIELD = """
            {"type": "button", "props": {"title": "外す"}, "onTap": {"type": "focus", "target": null}},
            {"type": "textField", "props": {"bind": "t"}, "onBlur": {"type": "setState", "path": "blurs", "value": "${'$'}{state.blurs + 1}"}},
            {"type": "text", "props": {"text": "離れた ${'$'}{state.blurs}"}}
        """
        const val SCROLL = """
            {"type": "scroll", "children": [{"type": "textField", "props": {"bind": "t"}}]}
        """
        const val LIST = """
            {"type": "list", "props": {"items": ["a"]}, "template": {"type": "column", "children": [{"type": "textField", "props": {"bind": "t"}}]}}
        """
        const val PANEL = """
            {"type": "panel", "props": {"bind": "open"}, "children": [{"type": "textField", "props": {"bind": "t"}}]}
        """
        const val BUTTON_PANEL = """
            {"type": "button", "props": {"title": "開く"}, "onTap": {"type": "setState", "path": "o", "value": true}},
            {"type": "panel", "props": {"bind": "o"}, "children": [
              {"type": "button", "props": {"title": "閉じる"}, "onTap": {"type": "setState", "path": "o", "value": false}}, {"type": "scroll", "props": {"height": 100}, "children": [
              {"type": "textField", "props": {"bind": "t"}}, {"type": "text", "props": {"text": "下", "height": 400}}]}]}
        """
        val SCROLLS = SemanticsMatcher.keyIsDefined(SemanticsProperties.VerticalScrollAxisRange)
        const val PICKER = """
            {"type": "picker", "props": {"bind": "c", "options": [{"value": "a", "label": "えー"}, {"value": "b", "label": "びー"}]}}
        """
        const val MENU = """{"type": "button", "props": {"title": "操作"}, "menu": [{"label": "消す", "onTap": {"type": "setState", "path": "off", "value": true}}]}"""
        const val DATE = """{"type": "datePicker", "props": {"bind": "d"}}"""
    }
}
