package io.github.flockstead.sdui.compose.navigation

import android.view.KeyEvent
import androidx.compose.runtime.remember
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.ExperimentalTestApi
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performImeAction
import androidx.compose.ui.test.performKeyInput
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.test.performTextInputSelection
import androidx.compose.ui.test.pressKey
import androidx.compose.ui.test.withKeyDown
import androidx.compose.ui.text.TextRange
import io.github.flockstead.sdui.compose.SduiView
import io.github.flockstead.sdui.core.document.SduiDocument
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.Implementation
import org.robolectric.annotation.Implements
import org.robolectric.shadows.ShadowInputEvent

/** `navigation.search`（仕様 1.4 節）。ホストのバーの検索欄から、入力・確定・打ち消しが画面の state とアクションに届く。 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "en")
class SduiBarSearchTest {
    @get:Rule
    val rule = createComposeRule()

    private val document: SduiDocument by lazy {
        SduiDocument.parse(
            """
            {"state": {"q": "", "changes": 0, "submitted": "", "cancelled": 0},
             "navigation": {"title": "探す", "search": {
               "bind": "q", "placeholder": "名前で探す",
               "onChange": {"type": "setState", "path": "changes", "value": "${'$'}{state.changes + 1}"},
               "onSubmit": {"type": "setState", "path": "submitted", "value": "${'$'}{state.q}"},
               "onCancel": {"type": "setState", "path": "cancelled", "value": "${'$'}{state.cancelled + 1}"}
             }},
             "body": {"type": "column", "children": [
               {"type": "text", "props": {"text": "q=${'$'}{state.q} c=${'$'}{state.changes} s=${'$'}{state.submitted} x=${'$'}{state.cancelled}"}},
               {"type": "button", "props": {"title": "外から書く"}, "onTap": {"type": "setState", "path": "q", "value": "外の値"}}
             ]}}
            """.trimIndent(),
        )
    }

    @Test
    fun inputSubmitAndCancelReachTheScreen() {
        rule.setContent {
            SduiNavigationHost(root = "home") { _, _ -> SduiView(remember { document }) }
        }
        rule.onNodeWithText("名前で探す").assertIsDisplayed()
        rule.onNodeWithText("名前で探す").performTextInput("カフェ❤️")
        rule.onNodeWithText("q=カフェ❤️ c=1 s= x=0").assertIsDisplayed()
        rule.onNodeWithText("カフェ❤️").performImeAction()
        rule.onNodeWithText("q=カフェ❤️ c=1 s=カフェ❤️ x=0").assertIsDisplayed()
        // ← で打ち消す: 欄を空にして（onChange）、その後で onCancel。
        rule.onNodeWithContentDescription("Cancel search").performClick()
        rule.onNodeWithText("q= c=2 s=カフェ❤️ x=1").assertIsDisplayed()
        rule.onNodeWithText("名前で探す").assertIsDisplayed()
    }

    /** × は文字を消して onChange だけを走らせる（onCancel は走らない）。ほかのアクションが bind を書くと、欄の表示が合う。 */
    @Test
    fun clearButtonAndOutsideWrites() {
        rule.setContent {
            SduiNavigationHost(root = "home") { _, _ -> SduiView(remember { document }) }
        }
        rule.onNodeWithText("名前で探す").performTextInput("抹茶")
        rule.onNodeWithContentDescription("Clear search").performClick()
        rule.onNodeWithText("q= c=2 s= x=0").assertIsDisplayed()
        rule.onNodeWithText("外から書く").performClick()
        rule.onNodeWithText("外の値").assertIsDisplayed()
        rule.onNodeWithText("q=外の値 c=2 s= x=0").assertIsDisplayed()
    }

    /** `onChange` がその場で書き戻した値（空白を除いたなど）に、欄の表示も合う。 */
    @OptIn(ExperimentalTestApi::class)
    @Test
    fun theFieldFollowsAValueRewrittenByOnChange() {
        val trimmed = SduiDocument.parse(
            """
            {"state": {"q": ""},
             "navigation": {"title": "探す", "search": {"bind": "q", "placeholder": "名前で探す",
               "onChange": {"type": "setState", "path": "q", "value": "${'$'}{trim(state.q)}"}}},
             "body": {"type": "text", "props": {"text": "q=[${'$'}{state.q}]"}}}
            """.trimIndent(),
        )
        rule.setContent { SduiNavigationHost(root = "home") { _, _ -> SduiView(remember { trimmed }) } }
        rule.onNodeWithText("名前で探す").performTextInput(" 抹茶 ")
        rule.onNodeWithText("q=[抹茶]").assertIsDisplayed()
        rule.onNodeWithText("抹茶").performTextInput("ラテ")
        rule.onNodeWithText("q=[抹茶ラテ]").assertIsDisplayed()
        // 途中に打って書き戻されても、カーソルは打った所に残る（続きがそこに入る）。
        rule.onNode(hasSetTextAction()).performTextInputSelection(TextRange(2))
        rule.onNode(hasSetTextAction()).performTextInput("小豆")
        rule.onNode(hasSetTextAction()).performTextInputSelection(TextRange(0))
        rule.onNode(hasSetTextAction()).performTextInput(" ")
        rule.onNode(hasSetTextAction()).performTextInput("冷")
        assertEquals(TextRange(1), rule.onNode(hasSetTextAction()).fetchSemanticsNode().config[SemanticsProperties.TextSelectionRange])
        rule.onNodeWithText("q=[冷抹茶小豆ラテ]").assertIsDisplayed()
    }

    /** 物理キーボードの取り消し（Ctrl+Z）も、`bind` と `onChange` に届く。 */
    @OptIn(ExperimentalTestApi::class)
    @Test
    @Config(sdk = [34], qualifiers = "en", shadows = [ControlKeyTypesNothing::class])
    fun undoReachesTheScreen() {
        rule.setContent { SduiNavigationHost(root = "home") { _, _ -> SduiView(remember { document }) } }
        rule.onNode(hasSetTextAction()).performTextInput("抹茶")
        rule.onNodeWithText("q=抹茶 c=1 s= x=0").assertIsDisplayed()
        rule.onNode(hasSetTextAction()).performKeyInput { withKeyDown(Key.CtrlLeft) { pressKey(Key.Z) } }
        rule.onNodeWithText("q= c=2 s= x=0").assertIsDisplayed()
    }

    /** Robolectric のキーの表は Ctrl を見ず、Ctrl+Z でも文字を返す。端末と同じに、文字の無いキーにする。 */
    @Implements(KeyEvent::class)
    class ControlKeyTypesNothing : ShadowInputEvent() {
        @Implementation
        fun getUnicodeChar(): Int = 0
    }
}
