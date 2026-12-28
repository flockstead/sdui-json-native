package io.github.flockstead.sdui.compose

import androidx.activity.ComponentActivity
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.ExperimentalTestApi
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.test.performTextInputSelection
import androidx.compose.ui.text.TextRange
import io.github.flockstead.sdui.core.document.SduiDocument
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * 入力中の欄の表示を置き換えても、カーソルが前と同じ文字の間に残るか（仕様 13.1 節）。置く所の決め方はコアの表
 * （`schema/samples/inputs/values.json` の `caret`）が見るので、ここは欄とのつなぎだけを見る。iOS は `TextFieldBlurTests` が同じ形で見る。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
@OptIn(ExperimentalTestApi::class)
class SduiCaretTest {
    @get:Rule
    val rule = createAndroidComposeRule<ComponentActivity>()

    /** [field] の欄の [at] の所に [text] を打った後の、表示とカーソル。 */
    private fun type(field: String, at: Int, text: String): Pair<String?, TextRange?> {
        val document = SduiDocument.parse("""{"state": {"a": "abcd"}, "body": $field}""")
        rule.setContent { SduiView(document) }
        val input = rule.onNode(hasSetTextAction())
        input.performClick()
        input.performTextInputSelection(TextRange(at))
        input.performTextInput(text)
        rule.waitForIdle()
        val config = input.fetchSemanticsNode().config
        return config.getOrNull(SemanticsProperties.EditableText)?.text to config.getOrNull(SemanticsProperties.TextSelectionRange)
    }

    /** 上限いっぱいの欄の途中に打った文字を断る。 */
    @Test
    fun aRejectedLetterLeavesTheCaretWhereItWas() =
        assertEquals("abcd" to TextRange(2), type("""{"type": "textField", "props": {"bind": "a", "maxLength": 4}}""", 2, "x"))

    /** `onChange` が大文字にする。 */
    @Test
    fun rewritingInOnChangeKeepsTheCaret() {
        val change = """{"type": "setState", "path": "a", "value": "${'$'}{uppercase(state.a)}"}"""
        assertEquals("ABXCD" to TextRange(3), type("""{"type": "textField", "props": {"bind": "a"}, "onChange": $change}""", 2, "x"))
    }

    /** `onChange` が打つ前と同じ値に戻す（数字だけ残すなど）。 */
    @Test
    fun rewritingBackToTheSameValueResetsTheDisplay() {
        val change = """{"type": "setState", "path": "a", "value": "${'$'}{replace(state.a, 'x', '')}"}"""
        assertEquals("abcd" to TextRange(2), type("""{"type": "textField", "props": {"bind": "a"}, "onChange": $change}""", 2, "x"))
    }
}
