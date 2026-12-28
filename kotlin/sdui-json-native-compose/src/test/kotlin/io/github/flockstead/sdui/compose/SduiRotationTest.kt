package io.github.flockstead.sdui.compose

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.test.click
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.LayoutDirection
import io.github.flockstead.sdui.core.document.SduiDocument
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** `rotation`（仕様 12 節）：並びの大きさは変えず、描く所・押せる所・読み上げの枠を、枠の真ん中を中心に回す。読み方は共有の表 `style.json`。 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w400dp-h800dp-mdpi")
class SduiRotationTest {
    @get:Rule
    val rule = createComposeRule()

    private val recorder = SduiLayoutRecorder()

    /** 100×20 の札 [props] と、その下の札・切り替えるボタンを描く。密度 1 なので px = dp。札の上は 100 空ける（回しても画面からはみ出さない）。 */
    private fun show(props: String) {
        val document = SduiDocument.parse(
            """
            {"state": {"taps": 0, "on": false},
             "body": {"type": "column", "props": {"padding": {"top": 100, "start": 100}}, "children": [
               {"type": "text", "id": "tag", "props": {"text": "縦の札", "width": 100, "height": 20, $props},
                "onTap": {"type": "setState", "path": "taps", "value": "${'$'}{state.taps + 1}"}},
               {"type": "text", "id": "below", "props": {"text": "taps=${'$'}{state.taps} on=${'$'}{state.on}", "padding": {"top": 200}}},
               {"type": "button", "props": {"title": "切り替える"}, "onTap": {"type": "setState", "path": "on", "value": "${'$'}{!state.on}"}}
             ]}}
            """,
        )
        rule.setContent {
            CompositionLocalProvider(LocalDensity provides Density(1f), LocalSduiLayoutRecorder provides recorder) { SduiView(document) }
        }
        rule.waitForIdle()
    }

    private fun frame(id: String): Rect = recorder.frames.first { it.id == id }.bounds

    /** 描いて押せる所（読み上げの枠。押せる札なら枠全体）。回した枠を囲む四角になる。 */
    private fun drawn(): Rect = rule.onNodeWithText("縦の札").fetchSemanticsNode().boundsInRoot

    private fun assertRect(message: String, expected: Rect, actual: Rect) {
        assertEquals("$message の left（$actual）", expected.left, actual.left, 1f)
        assertEquals("$message の top（$actual）", expected.top, actual.top, 1f)
        assertEquals("$message の right（$actual）", expected.right, actual.right, 1f)
        assertEquals("$message の bottom（$actual）", expected.bottom, actual.bottom, 1f)
    }

    /** 90 度でも、並びの枠と後ろの兄弟は動かない。描く所は、枠の真ん中（150, 110）を中心に立つ。 */
    @Test
    fun rotatesTheDrawingButNotTheLayout() {
        show(""""rotation": 90""")
        assertRect("並びの枠", Rect(100f, 100f, 200f, 120f), frame("tag"))
        assertEquals("後ろの兄弟は、傾ける前の札のすぐ下", 120f, frame("below").top, 1f)
        assertRect("描く所", Rect(140f, 60f, 160f, 160f), drawn())
    }

    /** 押せる所も一緒に回る（立った札の上の端は押せて、傾ける前の札の左の端は押せない）。 */
    @Test
    fun theTapAreaTurnsWithTheDrawing() {
        show(""""rotation": 90""")
        rule.onRoot().performTouchInput { click(Offset(105f, 110f)) }
        rule.onNodeWithText("taps=0 on=false").assertExists()
        rule.onRoot().performTouchInput { click(Offset(150f, 65f)) }
        rule.onNodeWithText("taps=1 on=false").assertExists()
    }

    /** `offset` は傾きの外（ずらす向きは回らない）。右へ 30 ずらせば、立った札がそのまま右へ 30 動く。 */
    @Test
    fun theOffsetIsNotTurned() {
        show(""""rotation": 90, "offset": {"x": 30}""")
        assertRect("描く所", Rect(170f, 60f, 190f, 160f), drawn())
    }

    /** `animation` があれば、間の角度を通って動く（0 → 90 の半分は 45 度。100×20 を囲む四角の幅は 120 ÷ √2 ≒ 85）。終わりは 90 度。 */
    @Test
    fun animationTurnsThroughTheAnglesBetween() {
        show(""""rotation": "${'$'}{state.on ? 90 : null}", "animation": {"duration": 1000, "curve": "linear"}""")
        assertEquals("動かす前", 100f, drawn().width, 1f)
        rule.mainClock.autoAdvance = false
        rule.onNodeWithText("切り替える").performClick()
        var frames = 0
        while (rule.onAllNodesWithText("taps=0 on=true").fetchSemanticsNodes().isEmpty() && frames < 30) {
            rule.mainClock.advanceTimeByFrame()
            rule.waitForIdle()
            frames++
        }
        rule.mainClock.advanceTimeBy(500)
        assertEquals("半分の時点の幅", 85f, drawn().width, 6f)
        assertEquals("半分の時点の高さ", 85f, drawn().height, 6f)
        rule.mainClock.autoAdvance = true
        rule.mainClock.advanceTimeBy(1000)
        rule.waitForIdle()
        assertRect("終わり", Rect(140f, 60f, 160f, 160f), drawn())
    }

    /** 途中で値が無くなれば（90 → `null`）、0 度へ戻る。 */
    @Test
    fun animationReturnsToUprightWhenTheValueIsGone() {
        show(""""rotation": "${'$'}{state.on ? null : 90}", "animation": {"duration": 1000, "curve": "linear"}""")
        assertRect("動かす前", Rect(140f, 60f, 160f, 160f), drawn())
        rule.onNodeWithText("切り替える").performClick()
        rule.mainClock.advanceTimeBy(2000)
        rule.waitForIdle()
        assertRect("終わり", Rect(100f, 100f, 200f, 120f), drawn())
    }

    private fun draw(body: String, direction: LayoutDirection = LayoutDirection.Ltr) {
        val document = SduiDocument.parse("""{"state": {"open": true}, "body": $body}""")
        assertEquals(emptyList<Any>(), document.issues)
        rule.setContent {
            CompositionLocalProvider(
                LocalDensity provides Density(1f), LocalLayoutDirection provides direction, LocalSduiLayoutRecorder provides recorder,
            ) { Box(Modifier.fillMaxSize()) { SduiView(document) } }
        }
        rule.waitForIdle()
    }

    /** 立てた大きさの `stack` に `center` で入れて回せば、立てた大きさの場所を取る（仕様 12 節の縦の札の書き方）。 */
    @Test
    fun aTagInAStandingStackTakesTheTurnedSize() {
        draw(
            """{"type": "row", "children": [
              {"type": "stack", "props": {"width": 20, "height": 100, "alignment": "center"}, "children": [
                {"type": "text", "props": {"text": "縦の札", "width": 100, "height": 20, "rotation": 90},
                 "onTap": {"type": "setState", "path": "open", "value": false}}]},
              {"type": "text", "id": "next", "props": {"text": "隣"}}]}""",
        )
        assertRect("描く所", Rect(0f, 0f, 20f, 100f), drawn())
        assertEquals(20f, frame("next").left, 1f)
    }

    /** 右から左の画面でも、傾く向きは変わらない（`offset` の x だけが返る）。囲む四角では向きが分からないので、中の文字の置き場所で見る。 */
    @Test
    fun rightToLeftKeepsTheDirectionOfTheTurn() {
        draw(
            """{"type": "column", "props": {"width": 400, "height": 400, "padding": {"top": 100}, "alignment": "center"}, "children": [
              {"type": "stack", "props": {"width": 200, "height": 20, "alignment": "start", "rotation": 90, "offset": {"x": 30}}, "children": [
                {"type": "text", "id": "tag", "props": {"text": "縦の札", "width": 40, "height": 20}}]}]}""",
            LayoutDirection.Rtl,
        )
        // 書き始めは右の端。時計回りに 90 度回すと、右の端は下へ来る。offset は左へ 30。
        assertRect("右の端の札", Rect(160f, 170f, 180f, 210f), frame("tag"))
    }

    /** 自分の枠を持たない `async` に書いても、中身に 1 回だけ掛かる（2 回なら 180 度になって横へ戻る）。 */
    @Test
    fun asyncWithoutAFrameTurnsItsContentOnce() {
        draw(
            """{"type": "column", "props": {"padding": {"top": 100}}, "children": [
              {"type": "async", "source": "feed", "props": {"rotation": 90},
               "loading": {"type": "text", "props": {"text": "縦の札", "width": 100, "height": 20},
                 "onTap": {"type": "setState", "path": "open", "value": false}},
               "content": {"type": "text", "props": {"text": "届いた"}}}]}""",
        )
        assertRect("描く所", Rect(40f, 60f, 60f, 160f), drawn())
    }
}
