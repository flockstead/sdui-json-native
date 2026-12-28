package io.github.flockstead.sdui.compose.navigation

import androidx.activity.ComponentActivity
import androidx.compose.runtime.remember
import androidx.compose.ui.platform.ComposeView
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.ExperimentalTestApi
import androidx.compose.ui.test.assertIsFocused
import androidx.compose.ui.test.assertIsNotFocused
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.test.performTextInputSelection
import androidx.compose.ui.text.TextRange
import io.github.flockstead.sdui.compose.SduiView
import io.github.flockstead.sdui.core.document.SduiDocument
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** 検索の途中で端末を回転しても、バーの検索欄の選択と打ち消しのボタンが残る（仕様 1.4 節。iOS と同じ）。 */
@OptIn(ExperimentalTestApi::class)
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "en")
class SduiBarSearchRecreateTest {
    @get:Rule
    val rule = createAndroidComposeRule<ComponentActivity>()

    private val document = SduiDocument.parse(
        """
        {"state": {"q": "", "changes": 0, "cancelled": 0},
         "navigation": {"title": "探す", "search": {"bind": "q", "placeholder": "名前で探す",
           "onChange": {"type": "setState", "path": "changes", "value": "${'$'}{state.changes + 1}"},
           "onCancel": {"type": "setState", "path": "cancelled", "value": "${'$'}{state.cancelled + 1}"}}},
         "body": {"type": "text", "props": {"text": "q=${'$'}{state.q} c=${'$'}{state.changes} x=${'$'}{state.cancelled}"}}}
        """.trimIndent(),
    )

    private fun show() {
        rule.activityRule.scenario.onActivity { activity ->
            activity.setContentView(
                ComposeView(activity).apply { setContent { SduiNavigationHost(root = "home") { _, _ -> SduiView(remember { document }) } } },
            )
        }
        rule.waitForIdle()
    }

    private fun recreate() {
        rule.activityRule.scenario.recreate()
        show()
    }

    private fun field() = rule.onNode(hasSetTextAction())

    @Test
    fun theSearchFieldKeepsItsFocusAndSelection() {
        show()
        field().performTextInput("カフェ❤️")
        field().performTextInputSelection(TextRange(1, 2))
        rule.waitForIdle()
        repeat(2) {
            recreate()
            field().assertIsFocused()
            assertEquals(TextRange(1, 2), field().fetchSemanticsNode().config.getOrNull(SemanticsProperties.TextSelectionRange))
            rule.onNodeWithText("q=カフェ❤️ c=1 x=0").assertExists()
        }
        // 続きは、選んでいた所に入る。
        field().performTextInput("ッ")
        rule.onNodeWithText("q=カッェ❤️ c=2 x=0").assertExists()
        rule.onNodeWithContentDescription("Cancel search").performClick()
        rule.onNodeWithText("q= c=3 x=1").assertExists()
    }

    @Test
    fun anUntouchedFieldStaysUntouched() {
        show()
        recreate()
        field().assertIsNotFocused()
        rule.onNodeWithContentDescription("Cancel search").assertDoesNotExist()
    }
}
