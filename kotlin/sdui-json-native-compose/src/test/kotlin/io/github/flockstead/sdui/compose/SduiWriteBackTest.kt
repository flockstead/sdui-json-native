package io.github.flockstead.sdui.compose

import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsOff
import androidx.compose.ui.test.hasScrollAction
import androidx.compose.ui.test.isToggleable
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.swipeLeft
import androidx.compose.ui.test.swipeRight
import io.github.flockstead.sdui.core.document.SduiDocument
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * `onChange` が触る前と同じ値に書き戻したら、表示も戻る（仕様 13.1 節・14.3 節。値が変わらないので、描き直しのきっかけが無い）。
 * 入力欄は [SduiCaretTest] が見る。iOS は `TextFieldBlurTests` が同じ形で見る。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w320dp-h480dp-mdpi")
class SduiWriteBackTest {
    @get:Rule
    val rule = createComposeRule()

    @Test
    fun writingTheOldValueBackResetsTheDisplay() {
        val document = SduiDocument.parse(
            """
            {"version": 1, "state": {"on": false, "page": 0, "runs": 0},
             "body": {"type": "column", "children": [
               {"type": "text", "props": {"text": "runs:${'$'}{state.runs}"}},
               {"type": "toggle", "props": {"bind": "on", "label": "切り替え"},
                "onChange": [{"type": "setState", "path": "on", "value": false}, {"type": "setState", "path": "runs", "value": "${'$'}{state.runs + 1}"}]},
               {"type": "pager", "props": {"bind": "page", "items": [1, 2], "height": 120},
                "template": {"type": "text", "props": {"text": "ページ${'$'}{item}"}},
                "onChange": [{"type": "setState", "path": "page", "value": 0}, {"type": "setState", "path": "runs", "value": "${'$'}{state.runs + 1}"}]}
             ]}}
            """.trimIndent(),
        )
        rule.setContent { SduiView(document) }

        rule.onNode(isToggleable()).performClick()
        rule.onNodeWithText("runs:1").assertIsDisplayed()
        rule.onNode(isToggleable()).assertIsOff()

        rule.onNode(hasScrollAction()).performTouchInput { swipeLeft() }
        rule.onNodeWithText("runs:2").assertIsDisplayed()
        rule.onNodeWithText("ページ1").assertIsDisplayed()
    }

    /** 払ったカードを `onSwipeRight` が戻す（ログインが要るときなど）と、そのカードがまたいちばん上に出て、もう一度払える（仕様 14.4 節）。 */
    @Test
    fun writingTheOldIndexBackReturnsTheSwipedCard() {
        val document = SduiDocument.parse(
            """
            {"version": 1, "state": {"top": 0, "runs": 0},
             "body": {"type": "column", "children": [
               {"type": "text", "props": {"text": "runs:${'$'}{state.runs}"}},
               {"type": "swipeCards", "props": {"bind": "top", "items": [1, 2], "height": 200},
                "template": {"type": "text", "props": {"text": "カード${'$'}{item}"}},
                "onSwipeRight": [{"type": "setState", "path": "top", "value": 0}, {"type": "setState", "path": "runs", "value": "${'$'}{state.runs + 1}"}]}
             ]}}
            """.trimIndent(),
        )
        rule.setContent { SduiView(document) }

        repeat(2) { times ->
            // 下のカードは読み上げない（探す木に出ない）ので、出ているのはいちばん上だけ。
            rule.onNodeWithText("カード1").performTouchInput { swipeRight() }
            rule.onNodeWithText("runs:${times + 1}").assertIsDisplayed()
        }
        rule.onNodeWithText("カード1").assertIsDisplayed()
    }
}
