package io.github.flockstead.sdui.compose.navigation

import android.graphics.Insets
import android.view.WindowInsets.Type
import androidx.activity.ComponentActivity
import androidx.activity.enableEdgeToEdge
import androidx.compose.runtime.remember
import androidx.compose.ui.node.RootForTest
import androidx.compose.ui.platform.ViewRootForTest
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import io.github.flockstead.sdui.compose.SduiView
import io.github.flockstead.sdui.core.document.SduiDocument
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import android.view.WindowInsets as PlatformInsets

/** 半分の高さで開いたシートの中の入力欄が、キーボードの裏に隠れないこと（iOS は OS がシートを引き上げる）。密度は 1。 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w400dp-h800dp-mdpi")
class SduiSheetKeyboardTest {
    @get:Rule
    val rule = createAndroidComposeRule<ComponentActivity>()

    private fun document(detents: String) = SduiDocument.parse(
        """{"body": {"type": "button", "props": {"title": "open"},
            "onTap": [{"type": "navigate", "route": "sheet", "presentation": "sheet"$detents}]}}""",
    )

    private val sheet = SduiDocument.parse(
        """{"state": {"q": "typed"}, "navigation": {"title": "Review"}, "body": {"type": "column", "children": [
            {"type": "text", "props": {"text": "stars", "height": 200}}, {"type": "textField", "props": {"bind": "q"}}]}}""",
    )

    /** シートを開き、キーボード（高さ [IME]）を出したときの、入力欄の下端（窓の座標）。 */
    private fun fieldBottom(detents: String): Float {
        rule.runOnUiThread { rule.activity.enableEdgeToEdge() }
        rule.setContent {
            SduiNavigationHost("a") { entry, _ ->
                SduiView(remember(entry.id) { if (entry.route == "sheet") sheet else document(detents) })
            }
        }
        rule.onNodeWithText("open").performClick()
        rule.waitForIdle()
        val field = rule.onNode(hasSetTextAction())
        val root = field.fetchSemanticsNode().root as RootForTest
        rule.runOnUiThread {
            val insets = PlatformInsets.Builder()
                .setInsets(Type.ime(), Insets.of(0, 0, 0, IME))
                .setVisible(Type.ime(), true)
                .build()
            (root as ViewRootForTest).view.rootView.dispatchApplyWindowInsets(insets)
        }
        rule.waitForIdle()
        return field.fetchSemanticsNode().positionInWindow.y + field.fetchSemanticsNode().size.height
    }

    @Test
    fun theHalfOpenSheetRisesAboveTheKeyboard() {
        val bottom = fieldBottom("")
        assertTrue("field bottom $bottom", bottom <= HEIGHT - IME)
    }

    @Test
    fun theHalfOnlySheetStaysAboveTheKeyboard() {
        val bottom = fieldBottom(""", "detents": ["medium"]""")
        assertTrue("field bottom $bottom", bottom <= HEIGHT - IME)
    }

    private companion object {
        const val HEIGHT = 800
        const val IME = 320
    }
}
