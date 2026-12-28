package io.github.flockstead.sdui.compose.navigation

import android.graphics.Insets
import android.view.WindowInsets.Type
import androidx.activity.ComponentActivity
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.hasScrollAction
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.swipeUp
import io.github.flockstead.sdui.compose.SduiView
import io.github.flockstead.sdui.core.document.SduiAppDocument
import io.github.flockstead.sdui.core.document.SduiDocument
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import android.view.WindowInsets as PlatformInsets

/**
 * ホストが、アプリの空けていない画面の端（横向きの切り欠き・ナビゲーションバー・キーボード）を空けること（
 * iOS は OS の安全領域が空ける）。余白は px で、画面の密度は 1。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w760dp-h340dp-land-mdpi")
class SduiHostInsetsTest {
    @get:Rule
    val rule = createAndroidComposeRule<ComponentActivity>()

    private val app = SduiAppDocument.parse(
        """{"version": 1, "tabs": [{"id": "a", "label": "TabA", "icon": "bell", "route": "a"}, {"id": "b", "label": "TabB", "icon": "cart", "route": "b"}]}""",
    )
    private val document = SduiDocument.parse(
        """{"body": {"type": "stack", "props": {"alignment": "bottomStart", "width": "fill", "height": "fill"},
            "children": [{"type": "text", "props": {"text": "corner"}}]}}""",
    )

    @Composable
    private fun Screen() = SduiView(remember { document })

    /** [content] を描き、左の切り欠き 44・下のバー 24・キーボード [ime] を渡して、左下に寄せた文字の枠を返す。 */
    private fun corner(ime: Int = 0, content: @Composable () -> Unit): Rect {
        show(ime, content)
        return rule.onNodeWithText("corner").fetchSemanticsNode().boundsInRoot
    }

    private fun show(ime: Int = 0, content: @Composable () -> Unit) {
        rule.runOnUiThread { rule.activity.enableEdgeToEdge() }
        rule.setContent(content)
        rule.runOnUiThread {
            val insets = PlatformInsets.Builder()
                .setInsets(Type.navigationBars(), Insets.of(0, 0, 0, BAR))
                .setInsets(Type.displayCutout(), Insets.of(CUTOUT, 0, 0, 0))
                .setInsets(Type.ime(), Insets.of(0, 0, 0, ime))
                .setVisible(Type.ime(), ime > 0)
                .build()
            rule.activity.window.decorView.dispatchApplyWindowInsets(insets)
        }
        rule.waitForIdle()
    }

    private val windowBottom get() = rule.onRoot().fetchSemanticsNode().boundsInRoot.bottom

    @Test
    fun theHostKeepsTheScreenOffTheEdges() {
        val corner = corner { SduiNavigationHost("a") { _, _ -> Screen() } }
        assertEquals(CUTOUT.toFloat(), corner.left, 0.5f)
        assertEquals(windowBottom - BAR, corner.bottom, 0.5f)
    }

    @Test
    fun theHostKeepsTheScreenAboveTheKeyboard() {
        val corner = corner(ime = IME) { SduiNavigationHost("a") { _, _ -> Screen() } }
        assertEquals(windowBottom - IME, corner.bottom, 0.5f)
    }

    /** アプリが自分で空けていれば、ホストは足さない（今までどおり）。 */
    @Test
    fun anAppThatPadsTheEdgesItselfIsNotPaddedTwice() {
        val corner = corner(ime = IME) {
            Box(Modifier.fillMaxSize().safeDrawingPadding()) { SduiNavigationHost("a") { _, _ -> Screen() } }
        }
        assertEquals(CUTOUT.toFloat(), corner.left, 0.5f)
        assertEquals(windowBottom - IME, corner.bottom, 0.5f)
    }

    /** 画面の側で空けていても同じ。 */
    @Test
    fun aScreenThatPadsTheEdgesItselfIsNotPaddedTwice() {
        val corner = corner {
            SduiNavigationHost("a") { _, _ -> Box(Modifier.fillMaxSize().safeDrawingPadding()) { Screen() } }
        }
        assertEquals(CUTOUT.toFloat(), corner.left, 0.5f)
        assertEquals(windowBottom - BAR, corner.bottom, 0.5f)
    }

    /** タブのバーが下の余白を受け持つので、中の画面はバーのすぐ上まで。 */
    @Test
    fun aTabScreenSitsRightAboveTheTabBar() {
        val corner = corner { SduiTabHost(app) { _, _ -> Screen() } }
        assertEquals(CUTOUT.toFloat(), corner.left, 0.5f)
        // Material 3 のタブのバーは 80 と下の余白。
        assertEquals(windowBottom - BAR - 80, corner.bottom, 0.5f)
    }

    /** キーボードの間はタブのバーを出さないので、中の画面がキーボードの分を空ける。 */
    @Test
    fun aTabScreenSitsAboveTheKeyboard() {
        val corner = corner(ime = IME) { SduiTabHost(app) { _, _ -> Screen() } }
        assertEquals(windowBottom - IME, corner.bottom, 0.5f)
    }

    /** SduiView の無い画面（アプリの地図・動画など）は、今までどおり端まで置く。 */
    @Test
    fun aScreenWithoutAnSduiViewReachesTheEdges() {
        corner {
            SduiNavigationHost("a") { _, _ ->
                Box(Modifier.fillMaxSize().testTag("full")) { Text("corner") }
            }
        }
        val full = rule.onNodeWithTag("full").fetchSemanticsNode().boundsInRoot
        assertEquals(0f, full.left, 0.5f)
        assertEquals(windowBottom, full.bottom, 0.5f)
        assertTrue(full.width > 0)
    }

    /** `ignoresSafeArea: bottom` のノードは、ナビゲーションバーの裏まで広がる（キーボードの裏へは広げない）。 */
    @Test
    fun aNodeCanReachBehindTheNavigationBar() {
        val wide = SduiDocument.parse(
            """{"body": {"type": "stack", "props": {"alignment": "bottomStart", "width": "fill", "height": "fill", "ignoresSafeArea": "bottom"},
                "children": [{"type": "text", "props": {"text": "corner"}}]}}""",
        )
        val corner = corner { SduiNavigationHost("a") { _, _ -> SduiView(remember { wide }) } }
        assertEquals(windowBottom, corner.bottom, 0.5f)
    }

    /** ホストの画面に、別のホスト（タブ）を描いても、二重に空けない。 */
    @Test
    fun aNestedHostIsPaddedOnce() {
        val corner = corner {
            SduiNavigationHost("a") { _, _ -> SduiNavigationHost("b") { _, _ -> Screen() } }
        }
        assertEquals(CUTOUT.toFloat(), corner.left, 0.5f)
        assertEquals(windowBottom - BAR, corner.bottom, 0.5f)
    }

    /** バーの検索欄も、横の切り欠きの下に入らない。 */
    @Test
    fun theSearchFieldStaysOffTheCutout() {
        val searchable = SduiDocument.parse(
            """{"state": {"q": ""}, "navigation": {"title": "t", "search": {"bind": "q", "placeholder": "find"}}, "body": {"type": "text", "props": {"text": "x"}}}""",
        )
        show { SduiNavigationHost("a") { _, _ -> SduiView(remember { searchable }) } }
        val field = rule.onNode(hasSetTextAction()).fetchSemanticsNode().boundsInRoot
        assertEquals(CUTOUT + 16f, field.left, 0.5f)
    }

    /** 末尾まで送った画面に戻っても、位置がずれない（戻った直後の 1 フレームも余白を付ける）。 */
    @Test
    fun comingBackKeepsTheEndOfTheScroll() {
        val rows = (1..30).joinToString(",") { """{"type": "text", "props": {"text": "row $it", "height": 40}}""" }
        val long = SduiDocument.parse("""{"body": {"type": "scroll", "children": [$rows, {"type": "text", "props": {"text": "corner"}}]}}""")
        lateinit var navigator: SduiNavigator
        show {
            SduiNavigationHost("a") { entry, nav ->
                navigator = nav
                if (entry.route == "a") SduiView(remember { long }) else Text("next")
            }
        }
        val list = rule.onNode(hasScrollAction())
        list.performTouchInput { repeat(20) { swipeUp(durationMillis = 50) } }
        rule.waitForIdle()
        val before = rule.onNodeWithText("corner").fetchSemanticsNode().positionInRoot.y
        assertEquals(windowBottom - BAR, before + rule.onNodeWithText("corner").fetchSemanticsNode().size.height, 0.5f)
        rule.runOnIdle { navigator.navigate("next") }
        rule.waitForIdle()
        rule.runOnIdle { navigator.back() }
        rule.waitForIdle()
        assertEquals(before, rule.onNodeWithText("corner").fetchSemanticsNode().positionInRoot.y, 0.5f)
    }

    private companion object {
        const val CUTOUT = 44
        const val BAR = 24
        const val IME = 200
    }
}
