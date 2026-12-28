package io.github.flockstead.sdui.compose

import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.unit.height
import io.github.flockstead.sdui.core.document.SduiDocument
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** `lineHeightMode`（仕様 12 節）：`box` なら 1 行だけの文字も `lineHeight` の高さにする。SwiftUI の `SduiLineHeightModeTests` と同じ項目。 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [34], qualifiers = "w400dp-h800dp-mdpi")
class SduiLineHeightModeTest {
    @get:Rule
    val rule = createComposeRule()

    private fun show(vararg nodes: String) {
        val document = SduiDocument.parse("""{"body":{"type":"column","children":[${nodes.joinToString(",")}]}}""")
        assertEquals(emptyList<Any>(), document.issues)
        rule.setContent { SduiView(document) }
    }

    private fun node(text: String, props: String, type: String = "text") =
        """{"type":"$type","props":{"${if (type == "button") "title" else "text"}":"$text","fontSize":13,"padding":0$props}}"""

    private fun height(text: String): Float = rule.onNodeWithText(text).getUnclippedBoundsInRoot().height.value

    @Test
    fun aSingleLineIsAsTallAsTheLineHeight() {
        val box = ""","lineHeight":24,"lineHeightMode":"box""""
        show(
            node("BASIC", box), node("フリー", box), node("か\u3099❤️", box), node("押す", box, "button"),
            node("一\\n二", box), node("小さい", ""","lineHeight":5,"lineHeightMode":"box""""), node("そのまま", ""),
        )
        for (text in listOf("BASIC", "フリー", "か\u3099❤️", "押す")) assertEquals(text, 24f, height(text), 1f)
        assertEquals(48f, height("一\n二"), 1f)
        // 書体の本来の高さより小さい値は、本来の高さで止める。
        assertEquals(height("そのまま"), height("小さい"), 1f)
    }

    /** 書かない・`between` は、行と行の間だけを広げる（1 行の文字の高さは変わらない）。`lineHeight` の無い `box` は何もしない。 */
    @Test
    fun withoutTheModeASingleLineKeepsItsHeight() {
        show(
            node("フリー", ""), node("間隔", ""","lineHeight":40"""), node("同じ", ""","lineHeight":40,"lineHeightMode":"between""""),
            node("無し", ""","lineHeightMode":"box""""), node("一\\n二", ""","lineHeight":40"""),
        )
        for (text in listOf("間隔", "同じ", "無し")) assertEquals(text, height("フリー"), height(text), 1f)
        assertTrue(height("一\n二") < 40 + height("フリー") + 1)
    }

    /** 大きい部分のある `spans`・縮めた文字も、1 行なら `lineHeight` の高さ。 */
    @Test
    fun spansAndShrunkTextKeepTheLineHeight() {
        show(
            """{"type":"text","props":{"fontSize":13,"lineHeight":40,"lineHeightMode":"box","spans":[{"text":"税込"},{"text":"980","fontSize":26}]}}""",
            """{"type":"text","props":{"text":"とても長い見出しの文字","fontSize":40,"lineHeight":60,"lineHeightMode":"box","maxLines":1,"minimumScaleFactor":0.3,"width":120}}""",
        )
        assertEquals(40f, height("税込980"), 1f)
        assertEquals(60f, height("とても長い見出しの文字"), 1f)
    }
}
