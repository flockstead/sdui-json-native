package io.github.flockstead.sdui.compose.navigation

import androidx.activity.ComponentActivity
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.isHeading
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.text.TextLayoutResult
import io.github.flockstead.sdui.compose.SduiConfiguration
import io.github.flockstead.sdui.compose.SduiView
import io.github.flockstead.sdui.core.document.SduiAppDocument
import io.github.flockstead.sdui.core.document.SduiDocument
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** 標準のホストのバーの読み上げと、バッジ・タブの名前の収まり（仕様 1.4・18 節）。iOS は OS のバーが同じように読む。 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "en-w400dp-h800dp-mdpi")
class SduiBarBadgeTest {
    @get:Rule
    val rule = createAndroidComposeRule<ComponentActivity>()

    /** 題は、文字でも画像でも、大きなタイトルでも、見出しとして 1 つだけ読む。 */
    @Test
    fun theTitleIsAHeading() {
        var extra by mutableStateOf("")
        rule.setContent {
            SduiConfiguration(imageProvider = { }) {
                val document = remember(extra) {
                    SduiDocument.parse("""{"navigation": {"title": "お知らせ"$extra}, "body": {"type": "text", "props": {"text": "本文"}}}""")
                }
                SduiNavigationHost(root = extra) { _, _ -> SduiView(document) }
            }
        }
        val kinds = listOf(
            "",
            """, "titleDisplay": "large"""",
            """, "titleImage": {"url": "https://example.com/logo.png", "aspectRatio": 4}""",
        )
        for (kind in kinds) {
            rule.runOnIdle { extra = kind }
            val headings = rule.onAllNodes(isHeading()).fetchSemanticsNodes().map {
                it.config.getOrNull(SemanticsProperties.ContentDescription)?.single() ?: it.config[SemanticsProperties.Text].single().text
            }
            assertEquals(kind, listOf("お知らせ"), headings)
        }
    }

    /** タブのバッジの文字を、名前の後に読む。印だけ・バッジ無しは名前だけ。 */
    @Test
    fun theTabReadsItsBadge() {
        val app = SduiAppDocument.parse(
            """
            {"version": 1, "tabs": [
              {"id": "a", "label": "通知", "route": "a", "badge": 120}, {"id": "b", "label": "カート", "route": "b", "badge": true},
              {"id": "c", "label": "店", "route": "c"}
            ]}
            """,
        )
        val document = SduiDocument.parse("""{"body": {"type": "text", "props": {"text": "本文"}}}""")
        rule.setContent { SduiTabHost(app) { _, _ -> SduiView(document) } }
        rule.onNode(hasContentDescription("通知, 99+")).assertExists()
        for (name in listOf("カート", "店")) {
            assertEquals(null, rule.onNodeWithText(name).fetchSemanticsNode().config.getOrNull(SemanticsProperties.ContentDescription))
        }
    }

    /** バーのアイコンのボタンは、バッジが切れず（丸いボタンの外に置く）、1 つのボタンとして名前とバッジを読む。 */
    @Test
    @GraphicsMode(GraphicsMode.Mode.NATIVE)
    @Config(qualifiers = "en-w320dp-h640dp-xhdpi")
    fun theBarButtonShowsAndReadsItsWholeBadge() {
        RuntimeEnvironment.setFontScale(2f)
        val document = SduiDocument.parse(
            """
            {"navigation": {"title": "題", "actions": [{"id": "c", "label": "カート", "icon": "cart", "badge": 120, "onTap": {"type": "back"}}]},
             "body": {"type": "text", "props": {"text": "本文"}}}
            """,
        )
        rule.setContent { SduiNavigationHost(root = "a") { _, _ -> SduiView(document) } }
        rule.onNode(hasContentDescription("カート, 99+") and hasClickAction()).assertExists()
        rule.onNodeWithText("99+").assertDoesNotExist()
        val badge = rule.onNodeWithTag(BADGE_TAG, useUnmergedTree = true).fetchSemanticsNode()
        assertEquals("バッジが切れている", badge.size.width.toFloat(), badge.boundsInRoot.width)
        assertEquals("バッジが切れている", badge.size.height.toFloat(), badge.boundsInRoot.height)
        assertTrue("バッジがアイコンごと大きくなっている", badge.size.height < 2 * 20)
    }

    /** タブの名前は、端末の文字の大きさを上げても、読めないほど切れない（iOS のタブのバーと同じく拡大しない）。 */
    @Test
    @Config(qualifiers = "en-w320dp-h640dp-mdpi")
    fun tabNamesAreNotEnlarged() {
        RuntimeEnvironment.setFontScale(2f)
        val tabs = listOf("ホーム", "さがす", "通知", "カート", "店").mapIndexed { i, label -> """{"id": "$i", "label": "$label", "route": "$i"}""" }
        val app = SduiAppDocument.parse("""{"version": 1, "tabs": [${tabs.joinToString(", ")}]}""")
        val document = SduiDocument.parse("""{"body": {"type": "text", "props": {"text": "本文"}}}""")
        rule.setContent { SduiTabHost(app) { _, _ -> SduiView(document) } }
        val results = mutableListOf<TextLayoutResult>()
        rule.onNodeWithText("ホーム", useUnmergedTree = true).fetchSemanticsNode().config[SemanticsActions.GetTextLayoutResult].action?.invoke(results)
        assertEquals(1f, results.single().layoutInput.density.fontScale)
    }
}
