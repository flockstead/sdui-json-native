package io.github.flockstead.sdui.compose

import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.test.junit4.createComposeRule
import io.github.flockstead.sdui.core.document.SduiDocument
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** 空の文字も、その文字の大きさの 1 行分の高さを取る（仕様 13 節の `text`）。SwiftUI の同じ確かめは `BlankTextTests`。 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w400dp-h800dp-mdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class SduiBlankTextTest {
    @get:Rule
    val rule = createComposeRule()

    @Test
    fun `空の文字は 1 行の文字と同じ高さ`() {
        val props = listOf(""""fontSize": 11""", """"fontSize": 30, "fontWeight": "bold"""", """"fontSize": 20, "maxLines": 1""")
        val children = props.flatMapIndexed { index, prop ->
            listOf("blank" to "", "line" to "A").flatMap { (name, text) ->
                listOf(
                    """{"type": "text", "id": "$name$index", "props": {"text": "$text", $prop}}""",
                    """{"type": "text", "id": "${name}Spans$index", "props": {"spans": [{"text": "$text"}, {"text": ""}], $prop}}""",
                )
            }
        }
        val document = SduiDocument.parse("""{"body": {"type": "column", "children": [${children.joinToString(",")}]}}""")
        val recorder = SduiLayoutRecorder()
        rule.setContent {
            CompositionLocalProvider(LocalSduiLayoutRecorder provides recorder) { SduiView(document) }
        }
        rule.waitForIdle()
        fun height(id: String) = recorder.frames.first { it.id == id }.bounds.height
        for (index in props.indices) {
            assertEquals(props[index], height("line$index"), height("blank$index"), 0f)
            assertEquals(props[index], height("lineSpans$index"), height("blankSpans$index"), 0f)
        }
    }
}
