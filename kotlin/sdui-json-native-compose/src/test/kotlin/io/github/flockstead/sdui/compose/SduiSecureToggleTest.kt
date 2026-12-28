package io.github.flockstead.sdui.compose

import android.text.InputType
import android.view.View
import android.view.inputmethod.EditorInfo
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assert
import androidx.compose.ui.test.assertIsFocused
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performSemanticsAction
import io.github.flockstead.sdui.core.document.SduiDocument
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * パスワードを表示する・隠すボタンで `secure` を切り替えても、`textField` は作り直されない（キーボードが閉じず、`onBlur` も走らない）。
 * 隠したときは、読み上げにパスワードの欄と伝わる。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w360dp-h640dp-mdpi")
class SduiSecureToggleTest {
    @get:Rule
    val rule = createComposeRule()

    private var view: View? = null

    private fun show(props: String, hidden: Boolean) {
        val document = SduiDocument.parse(
            """
            {"state":{"code":"12","hidden":$hidden,"blurs":0},"body":{"type":"column","children":[
              {"type":"textField","props":{"bind":"code",$props"secure":"${'$'}{state.hidden}"},
               "onBlur":[{"type":"setState","path":"blurs","value":"${'$'}{state.blurs + 1}"}]},
              {"type":"text","props":{"text":"blurs=${'$'}{state.blurs}"}},
              {"type":"button","props":{"title":"切り替える"},"onTap":[{"type":"setState","path":"hidden","value":"${'$'}{!state.hidden}"}]}
            ]}}
            """,
        )
        rule.setContent {
            view = LocalView.current
            SduiView(document)
        }
        rule.onNode(hasSetTextAction()).performClick()
    }

    private fun toggle() {
        rule.onNodeWithText("切り替える").performSemanticsAction(SemanticsActions.OnClick)
        rule.waitForIdle()
    }

    private fun noSuggestions(): Boolean {
        val info = EditorInfo()
        view?.onCreateInputConnection(info)
        return info.inputType and InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS != 0
    }

    @Test
    fun togglingKeepsTheKeyboardAndDoesNotBlur() {
        // 文を打つ欄は、表示している間だけ自動修正が効く（切り替えで、候補を出すかも変わる）。
        show("", hidden = true)
        repeat(3) { round ->
            toggle()
            rule.onNode(hasSetTextAction()).assertIsFocused()
            rule.onNodeWithText("blurs=0").assertExists()
            assertEquals("切り替え ${round + 1} 回目の、候補を出さない指定", round % 2 == 1, noSuggestions())
        }
    }

    @Test
    fun hidingMarksTheFieldAsPassword() {
        show(""""contentType":"password",""", hidden = false)
        rule.onNode(hasSetTextAction()).assert(SemanticsMatcher.keyNotDefined(SemanticsProperties.Password))
        toggle()
        rule.onNode(hasSetTextAction()).assert(SemanticsMatcher.keyIsDefined(SemanticsProperties.Password)).assertIsFocused()
    }
}
