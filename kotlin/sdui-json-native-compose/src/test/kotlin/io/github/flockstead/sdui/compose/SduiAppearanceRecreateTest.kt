package io.github.flockstead.sdui.compose

import androidx.activity.ComponentActivity
import androidx.compose.ui.platform.ComposeView
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.hasScrollToIndexAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.performScrollToIndex
import io.github.flockstead.sdui.core.document.SduiDocument
import org.junit.Assert.fail
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * 回転などの構成の変更で画面を作り直しても、出ているノードの `onAppear`・`onDisappear` は走らない（仕様 1.1 節。iOS は回転でビューを
 * 作り直さないので走らない。前の Android は作り直すたびに `onDisappear` の後に `onAppear` が走っていた）。作り直しの前に
 * 隠したノードは、いつもどおり走る。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class SduiAppearanceRecreateTest {
    @get:Rule
    val rule = createAndroidComposeRule<ComponentActivity>()

    private var document = SduiDocument.parse(
        """
        {"version": 1, "state": {"appeared": 0, "disappeared": 0},
         "body": {"type": "column", "children": [
           {"type": "text", "props": {"text": "出 ${'$'}{state.appeared} 消 ${'$'}{state.disappeared}"},
            "onAppear": {"type": "setState", "path": "appeared", "value": "${'$'}{state.appeared + 1}"},
            "onDisappear": {"type": "setState", "path": "disappeared", "value": "${'$'}{state.disappeared + 1}"}}
         ]}}
        """,
    )

    /** 今の Activity に SduiView を置く（作り直した後の Activity にも置き直す。画面のモデルは ViewModel で残る）。 */
    private fun show() {
        rule.activityRule.scenario.onActivity { activity ->
            activity.setContentView(ComposeView(activity).apply { setContent { SduiView(document) } })
        }
    }

    private fun waitForText(text: String) {
        val deadline = System.currentTimeMillis() + 5_000
        while (System.currentTimeMillis() < deadline) {
            rule.waitForIdle()
            if (rule.onAllNodes(hasText(text)).fetchSemanticsNodes().isNotEmpty()) return
            Thread.sleep(20)
        }
        rule.waitForIdle()
        val shown = rule.onAllNodes(hasText("出", substring = true)).fetchSemanticsNodes()
            .flatMap { node -> node.config.getOrElse(SemanticsProperties.Text) { emptyList() } }
        fail("「$text」が出ない（出ているのは $shown）")
    }

    @Test
    fun recreatingDoesNotRunAppearanceEvents() {
        show()
        waitForText("出 1 消 0")
        rule.activityRule.scenario.recreate()
        show()
        // 作り直しの後の数フレーム（出直さなかったノードを片づける 2 フレームを含む）を待っても、数は変わらない。
        repeat(5) {
            rule.mainClock.advanceTimeByFrame()
            rule.waitForIdle()
        }
        waitForText("出 1 消 0")
    }

    /** 一覧の末尾が見えているまま作り直しても、`onEndReached`・`onStartReached` をもう一度走らせない（仕様 14.1 節）。 */
    @Test
    fun recreatingDoesNotReachTheEndOfAListAgain() {
        document = SduiDocument.parse(
            """
            {"version": 1, "state": {"end": 0, "start": 0},
             "body": {"type": "column", "props": {"width": "fill", "height": "fill"}, "children": [
               {"type": "text", "props": {"text": "末尾 ${'$'}{state.end} 先頭 ${'$'}{state.start}"}},
               {"type": "list", "props": {"items": ["a", "b", "c"], "width": "fill", "height": "fill"},
                "template": {"type": "text", "props": {"text": "項目 ${'$'}{item}"}},
                "onEndReached": {"type": "setState", "path": "end", "value": "${'$'}{state.end + 1}"},
                "onStartReached": {"type": "setState", "path": "start", "value": "${'$'}{state.start + 1}"}}
             ]}}
            """,
        )
        show()
        waitForText("末尾 1 先頭 1")
        repeat(2) {
            rule.activityRule.scenario.recreate()
            show()
            repeat(5) {
                rule.mainClock.advanceTimeByFrame()
                rule.waitForIdle()
            }
            waitForText("項目 c")
            waitForText("末尾 1 先頭 1")
        }
    }

    /** 作り直した後に端を離れて入り直したら、`onEndReached` をもう一度走らせる（作り直す前の行の覚えが残って「見えたまま」にならない）。 */
    @Test
    fun leavingAndReturningToTheEndAfterRecreatingReachesItAgain() {
        document = SduiDocument.parse(
            """
            {"version": 1, "state": {"end": 0}, "body": {"type": "column", "props": {"width": "fill", "height": "fill"}, "children": [
               {"type": "text", "props": {"text": "末尾 ${'$'}{state.end}"}},
               {"type": "list", "props": {"items": [${(0..<60).joinToString()}], "width": "fill", "height": "fill"},
                "template": {"type": "text", "props": {"text": "項目 ${'$'}{item}", "height": 60}},
                "onEndReached": {"type": "setState", "path": "end", "value": "${'$'}{state.end + 1}"}}
             ]}}
            """,
        )
        show()
        rule.onNode(hasScrollToIndexAction()).performScrollToIndex(59)
        waitForText("末尾 1")
        rule.activityRule.scenario.recreate()
        show()
        waitForText("末尾 1")
        rule.onNode(hasScrollToIndexAction()).performScrollToIndex(0)
        waitForText("項目 0")
        rule.onNode(hasScrollToIndexAction()).performScrollToIndex(59)
        waitForText("末尾 2")
    }
}
