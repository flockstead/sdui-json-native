package io.github.flockstead.sdui.compose

import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsNode
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.text.TextLayoutResult
import io.github.flockstead.sdui.core.document.SduiDocument
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** `menu` の一覧の幅。余白とアイコンは 1 つずつ画素に丸まるので、割り切れない密度でも最後の字が切れないかを見る。 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [34])
class SduiMenuWidthTest {
    @get:Rule
    val rule = createComposeRule()

    private val middle = "この項目をお気に入りに入れる"
    private val long = "とても長い名前の項目🛍️❤️で、一覧の幅の上限を超えるもの".repeat(2)

    /** 開いて、項目の行の幅（dp）と、文字の末尾が「…」になったかを返す。 */
    private fun open(name: String): Pair<Float, Boolean> {
        rule.onNodeWithContentDescription("開く").performSemanticsAction(SemanticsActions.OnClick)
        val row = rule.onNodeWithText(name).fetchSemanticsNode()
        val results = mutableListOf<TextLayoutResult>()
        fun layouts(node: SemanticsNode) {
            node.config.getOrNull(SemanticsActions.GetTextLayoutResult)?.action?.invoke(results)
        }
        layouts(row)
        val width = row.size.width / rule.density.density
        rule.onNodeWithText(name).performClick()
        return width to results.single().isLineEllipsized(0)
    }

    private fun show(label: String) = rule.setContent {
        SduiView(
            SduiDocument.parse(
                """{"body": {"type": "icon", "props": {"name": "more", "alt": "開く"},
                  "menu": [{"label": "$label", "icon": "share", "onTap": {"type": "haptic"}}]}}""",
            ),
        )
    }

    private fun fits() {
        show(middle)
        val (width, ellipsized) = open(middle)
        assertTrue("$width", width > 190f && width < 320f)
        assertEquals(false, ellipsized)
    }

    @Test
    @Config(qualifiers = "w411dp-h891dp-356dpi")
    fun theLongestItemFitsAtAnOddDensity() = fits()

    @Test
    @Config(qualifiers = "w411dp-h891dp-476dpi")
    fun theLongestItemFitsAtAnotherOddDensity() = fits()

    @Test
    @Config(qualifiers = "w411dp-h891dp-420dpi", fontScale = 1.1f)
    fun theLongestItemFitsWithLargerText() = fits()

    /** 上限を超える項目は、上限の幅で末尾を「…」にする。 */
    @Test
    @Config(qualifiers = "w411dp-h891dp-420dpi")
    fun anItemLongerThanTheLimitIsCut() {
        show(long)
        val (width, ellipsized) = open(long)
        assertEquals(320f, width, 1f)
        assertEquals(true, ellipsized)
    }
}
