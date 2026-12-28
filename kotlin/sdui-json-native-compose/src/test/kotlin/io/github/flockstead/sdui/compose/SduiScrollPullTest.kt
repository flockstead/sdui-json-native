package io.github.flockstead.sdui.compose

import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.test.performTouchInput
import io.github.flockstead.sdui.core.document.SduiDocument
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** 引き伸ばす子（`scrollEffect.stretch`）のある `scroll` を、指と指でない手で先頭まで送る（仕様 13.9 節）。 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w360dp-h640dp-mdpi")
class SduiScrollPullTest {
    @get:Rule
    val rule = createComposeRule()

    @Test
    fun aScrollWithoutAFingerDoesNotLeaveTheContentPulled() = check(sticky = false)

    /** `sticky` があると別の作り（LazyColumn）になる。 */
    @Test
    fun aScrollWithoutAFingerDoesNotLeaveStickyContentPulled() = check(sticky = true)

    private fun check(sticky: Boolean) {
        val rows = (1..40).joinToString(",") { """{"type":"text","sticky":${sticky && it == 1},"props":{"text":"行 $it 🎁","height":60}}""" }
        val document = SduiDocument.parse(
            """{"body":{"type":"scroll","props":{"height":400},"children":[
               {"type":"text","scrollEffect":{"stretch":true},"props":{"text":"見出し","height":200}},$rows]}}""",
        )
        rule.setContent { SduiView(document) }
        val rest = top()

        // 指で引っ張ると下がり、離すと戻る。
        rule.onRoot().performTouchInput {
            down(Offset(100f, 50f))
            repeat(10) { moveBy(Offset(0f, 20f)) }
        }
        rule.waitForIdle()
        assertTrue("引っ張ると下がる", top() > rest)
        rule.onRoot().performTouchInput { up() }
        rule.waitForIdle()
        assertEquals(rest, top(), 0f)

        // 少し送った所から、読み上げの「前へ送る」（画面 1 つ分）で先頭に着く。余った分で引っ張ったままにしない。
        scrollBy(100f)
        assertEquals(rest - 100f, top(), 0f)
        scrollBy(-400f)
        assertEquals(rest, top(), 0f)

        // 離して戻る途中に来ても、戻りきる。
        rule.mainClock.autoAdvance = false
        rule.onRoot().performTouchInput {
            down(Offset(100f, 50f))
            repeat(10) { moveBy(Offset(0f, 20f)) }
            up()
        }
        rule.mainClock.advanceTimeBy(100)
        assertTrue("戻る途中", top() > rest)
        rule.onAllNodes(SCROLLS).onFirst().performSemanticsAction(SemanticsActions.ScrollBy) { it(0f, -400f) }
        rule.mainClock.autoAdvance = true
        rule.waitForIdle()
        assertEquals(rest, top(), 0f)
    }

    private fun top(): Float = rule.onNodeWithText("行 1 🎁").fetchSemanticsNode().positionInRoot.y

    private fun scrollBy(y: Float) {
        rule.onAllNodes(SCROLLS).onFirst().performSemanticsAction(SemanticsActions.ScrollBy) { it(0f, y) }
        rule.waitForIdle()
    }

    private companion object {
        val SCROLLS = SemanticsMatcher.keyIsDefined(SemanticsActions.ScrollBy)
    }
}
