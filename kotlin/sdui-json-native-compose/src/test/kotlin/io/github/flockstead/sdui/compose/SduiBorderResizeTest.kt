package io.github.flockstead.sdui.compose

import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performSemanticsAction
import io.github.flockstead.sdui.core.document.SduiDocument
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** `border` のある部品の大きさの指定が式で外れたら、枠線も中身の大きさに合わせて描き直す。 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class SduiBorderResizeTest {
    @get:Rule
    val rule = createComposeRule()

    /** 赤い枠線の外側の大きさ（幅と高さ。px）。 */
    private fun border(): Pair<Int, Int> {
        rule.waitForIdle()
        val image = rule.onRoot().captureToImage().asAndroidBitmap()
        val red = (0 until image.height).flatMap { y -> (0 until image.width).filter { x -> image.getPixel(x, y) == 0xFFFF0000.toInt() }.map { it to y } }
        return (red.maxOf { it.first } - red.minOf { it.first } + 1) to (red.maxOf { it.second } - red.minOf { it.second } + 1)
    }

    @Test
    fun theBorderFollowsTheSizeWhenALimitIsRemoved() {
        val sizes = listOf("width", "height", "minWidth", "minHeight")
        val children = sizes.joinToString(",") { size ->
            """
            {"type": "column", "visible": "§{state.shown == '$size'}",
             "props": {"border": {"width": 2, "color": "#FF0000"}, "$size": "§{state.open ? 90 : null}"},
             "children": [{"type": "stack", "props": {"width": 40, "height": 30}}]},
            {"type": "text", "props": {"text": "$size"}, "onTap": [
              {"type": "setState", "path": "shown", "value": "$size"}, {"type": "setState", "path": "open", "value": true}]}
            """.trimIndent()
        }
        val document = SduiDocument.parse(
            """
            {"state": {"open": true, "shown": ""}, "body": {"type": "column", "children": [
              {"type": "text", "props": {"text": "閉じる"}, "onTap": {"type": "setState", "path": "open", "value": false}}, $children]}}
            """.trimIndent().replace('§', '$'),
        )
        rule.setContent { SduiView(document) }
        fun tap(text: String) = rule.onNodeWithText(text).performSemanticsAction(SemanticsActions.OnClick)
        for (size in sizes) {
            tap(size)
            assertEquals(size, if (size.endsWith("idth")) 90 to 30 else 40 to 90, border())
            tap("閉じる")
            assertEquals("$size が外れた後", 40 to 30, border())
        }
    }
}
