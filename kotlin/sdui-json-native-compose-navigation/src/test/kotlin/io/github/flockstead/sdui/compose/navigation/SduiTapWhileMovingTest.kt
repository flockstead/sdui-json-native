package io.github.flockstead.sdui.compose.navigation

import androidx.activity.ComponentActivity
import androidx.compose.runtime.remember
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.test.click
import androidx.compose.ui.test.isRoot
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performTouchInput
import io.github.flockstead.sdui.compose.SduiView
import io.github.flockstead.sdui.core.document.SduiDocument
import io.github.flockstead.sdui.core.document.SduiPresentation
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowLooper

/** 画面が移る途中に、同じ所をもう一度押す。 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class SduiTapWhileMovingTest {
    @get:Rule
    val rule = createAndroidComposeRule<ComponentActivity>()

    private var navigator: SduiNavigator? = null
    private val routes get() = navigator?.stack?.entries?.map { it.route }

    @Test
    fun doubleTapOpensTheScreenOnce() {
        show()
        tapTwice("開く")
        assertEquals(listOf("a", "an"), routes)
    }

    @Test
    fun doubleTapOnBackKeepsTheScreenBelow() {
        show()
        rule.runOnUiThread { navigator?.navigate("b") }
        rule.runOnUiThread { navigator?.navigate("c", presentation = SduiPresentation.Modal()) }
        tapTwice("戻る")
        assertEquals(listOf("a", "b"), routes)
    }

    @Test
    fun doubleTapKeepsTheSheetItOpened() {
        show()
        tapTwice("シート")
        assertEquals(listOf("a", "an"), routes)
        // 開ききった後は、シートの外を押すと閉じる。
        window().performTouchInput { click(topCenter) }
        rule.waitForIdle()
        assertEquals(listOf("a"), routes)
    }

    private fun show() = rule.setContent {
        SduiNavigationHost(root = "a") { entry, navigator ->
            this.navigator = navigator
            SduiView(remember(entry.id) { document(entry.route) })
        }
    }

    private fun document(route: String) = SduiDocument.parse(
        """
        {"body": {"type": "column", "children": [
            {"type": "button", "props": {"title": "開く"}, "onTap": {"type": "navigate", "route": "${route}n"}},
            {"type": "button", "props": {"title": "シート"}, "onTap": {"type": "navigate", "route": "${route}n", "presentation": "sheet"}},
            {"type": "button", "props": {"title": "戻る"}, "onTap": {"type": "back"}}]}}
        """,
    )

    /** 触る窓。シートが出ていればその窓（2 つ目。その後ろには、シートの部品の小さな窓が並ぶ）。 */
    private fun window() = rule.onAllNodes(isRoot()).run { get(minOf(1, fetchSemanticsNodes().lastIndex)) }

    /** 押して 200 ミリ秒後に、同じ所をもう一度押し、動きが終わるまで待つ。 */
    private fun tapTwice(title: String) {
        val point: Offset = rule.onNodeWithText(title).fetchSemanticsNode().boundsInRoot.center
        rule.mainClock.autoAdvance = false
        window().performTouchInput { click(point) }
        repeat(12) {
            rule.mainClock.advanceTimeByFrame()
            ShadowLooper.idleMainLooper()
        }
        window().performTouchInput { click(point) }
        rule.mainClock.autoAdvance = true
        rule.waitForIdle()
    }
}
