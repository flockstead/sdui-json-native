package io.github.flockstead.sdui.compose

import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.LocalSaveableStateRegistry
import androidx.compose.runtime.saveable.SaveableStateRegistry
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.assertIsFocused
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.test.requestFocus
import androidx.compose.ui.text.TextRange
import io.github.flockstead.sdui.core.document.SduiDocument
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** 1 行と複数行が入れ替わる入力欄（[SduiFieldScrollMemory]）。落ちないことは `SduiRenderScreensTest` が見る。 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "ja-w400dp-h800dp-mdpi")
class SduiFieldRowsTest {
    @get:Rule
    val rule = createComposeRule()

    /** 打っている欄が 1 行・複数行に替わっても、欄を離れず、選んだ所に続けて打てる。 */
    @Test
    fun switchingRowsKeepsFocusAndSelection() {
        rule.setContent {
            SduiView(
                SduiDocument.parse(
                    """
                    {"version":1,"state":{"rows":3,"text":"がぎぐ"},"body":{"type":"column","children":[
                      {"type":"button","props":{"title":"替える"},"onTap":[{"type":"setState","path":"rows","value":"${'$'}{state.rows == 1 ? 3 : 1}"}]},
                      {"type":"textField","props":{"bind":"text","minRows":"${'$'}{state.rows}"}}
                    ]}}
                    """,
                ),
            )
        }
        val field = rule.onNode(hasSetTextAction())
        field.requestFocus()
        field.performSemanticsAction(SemanticsActions.SetSelection) { it(1, 1, false) }
        repeat(2) {
            // 指で押すと、欄の外を押したことになってキーボードが下がる。
            rule.onNodeWithText("替える").performSemanticsAction(SemanticsActions.OnClick)
            field.assertIsFocused()
            assertEquals(TextRange(it + 1), field.fetchSemanticsNode().config[SemanticsProperties.TextSelectionRange])
            field.performTextInput("あ")
        }
        rule.onNodeWithText("がああぎぐ").assertIsFocused()
    }

    /** 向きが同じなら、保存した値を読み戻し、違う向きの値は読まない。 */
    @Test
    fun savedValuesComeBackOnlyForTheSameKind() {
        fun open(kept: Map<String, List<Any?>>?, multiline: Boolean): Pair<String, Map<String, List<Any?>>> {
            val registry = SaveableStateRegistry(kept) { true }
            shown.value = null
            rule.waitForIdle()
            shown.value = registry to multiline
            rule.waitForIdle()
            return read to rule.runOnIdle { registry.performSave() }
        }
        rule.setContent { shown.value?.let { (registry, multiline) -> Saved(registry, multiline) } }
        fresh = "前"
        val (_, kept) = open(null, multiline = true)
        fresh = "後"
        assertEquals("前", open(kept, multiline = true).first)
        assertEquals("後", open(kept, multiline = false).first)
    }

    private val shown = mutableStateOf<Pair<SaveableStateRegistry, Boolean>?>(null)
    private var fresh = ""
    private var read = ""

    @Composable
    private fun Saved(registry: SaveableStateRegistry, multiline: Boolean) {
        CompositionLocalProvider(LocalSaveableStateRegistry provides registry) {
            SduiFieldScrollMemory(multiline) { read = rememberSaveable { fresh } }
        }
    }
}
