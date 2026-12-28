package io.github.flockstead.sdui.compose

import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.hasScrollToIndexAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isSelected
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import io.github.flockstead.sdui.core.document.SduiDocument
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** 画面に入りきらない `picker`・`menu` の一覧。 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w360dp-h740dp-xhdpi")
class SduiLongMenuTest {
    @get:Rule
    val rule = createComposeRule()

    private fun picker(selected: String) {
        val options = (1..47).joinToString(",") { """{"value": "$it", "label": "県$it"}""" }
        rule.setContent {
            SduiView(
                SduiDocument.parse(
                    """{"state": {"p": $selected}, "body": {"type": "picker", "props": {"bind": "p", "placeholder": "選ぶ", "options": [$options]}}}""",
                ),
            )
        }
    }

    private fun listHeight(): Float = rule.onNode(hasScrollToIndexAction()).fetchSemanticsNode().size.height / rule.density.density

    /** 開いたとき、選んでいる項目が見える。手前の項目も見えるので、前にもあると分かる。 */
    @Test
    fun theListOpensWhereTheSelectedOptionIs() {
        picker("\"30\"")
        rule.onNodeWithText("県30").performClick()
        rule.onNodeWithText("県29").assertIsDisplayed()
        rule.onNodeWithText("県31").assertIsDisplayed()
    }

    @Test
    fun theLastOptionIsShownToo() {
        picker("\"47\"")
        rule.onNodeWithText("県47").performClick()
        rule.onNodeWithText("県46").assertIsDisplayed()
    }

    @Test
    fun withoutASelectionTheListOpensAtTheTop() {
        picker("null")
        rule.onNodeWithText("選ぶ").performClick()
        rule.onNodeWithText("県1").assertIsDisplayed()
        assertEquals(360f, listHeight(), 1f)
    }

    /** 分割画面などで窓が低く、手前の 2 つを見せると収まらないときは、選んでいる項目から見せる。 */
    @Test
    @Config(sdk = [34], qualifiers = "w360dp-h180dp-xhdpi")
    fun theSelectedOptionIsShownInALowWindow() {
        picker("\"30\"")
        rule.onNodeWithText("県30").performClick()
        rule.onNode(isSelected() and hasText("県30")).assertIsDisplayed()
        rule.onNodeWithText("県28").assertDoesNotExist()
    }

    /** 横向きの電話では、上下 48 ずつを残す。 */
    @Test
    @Config(sdk = [34], qualifiers = "w780dp-h360dp-land-xhdpi")
    fun theListLeavesRoomForTheBarsInLandscape() {
        picker("null")
        rule.onNodeWithText("選ぶ").performClick()
        assertEquals(264f, listHeight(), 1f)
    }

    @Test
    @Config(sdk = [34], qualifiers = "w780dp-h360dp-land-xhdpi")
    fun theMenuLeavesRoomForTheBarsInLandscape() {
        val items = (1..12).joinToString(",") { """{"label": "項目$it", "onTap": {"type": "haptic"}}""" }
        rule.setContent {
            SduiView(SduiDocument.parse("""{"body": {"type": "icon", "props": {"name": "more", "alt": "開く"}, "menu": [$items]}}"""))
        }
        rule.onNodeWithContentDescription("開く").performClick()
        assertEquals(264f, listHeight(), 1f)
    }
}
