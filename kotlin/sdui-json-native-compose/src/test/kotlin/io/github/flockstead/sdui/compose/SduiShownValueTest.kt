package io.github.flockstead.sdui.compose

import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.SemanticsNodeInteraction
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.assertIsOff
import androidx.compose.ui.test.assertIsOn
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isToggleable
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.test.performTouchInput
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.SduiIssue
import io.github.flockstead.sdui.core.action.SduiDataFetcher
import io.github.flockstead.sdui.core.document.SduiDocument
import kotlinx.coroutines.CompletableDeferred
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * `value` で値を映す入力（仕様 13.1 節「サーバの値を映す」）。見せる値の移り変わりはコアの表（`entered-value/basic.json`）で確かめるので、
 * ここではレンダラが列の終わりまで入れた値を見せ、終わったら式の値に戻すことを見る。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class SduiShownValueTest {
    @get:Rule
    val rule = createComposeRule()

    private val issues = mutableListOf<SduiIssue>()
    private val toggle: SemanticsNodeInteraction get() = rule.onNode(isToggleable())

    /** 押すと送り、答え（成功か失敗）を [replies] から順に待つ画面を出す。 */
    private fun show(vararg replies: CompletableDeferred<Unit>) {
        val document = SduiDocument.parse(
            """{"state": {"on": false, "sent": 0}, "body": {"type": "column", "children": [
              {"type": "toggle", "props": {"value": "${'$'}{state.on}", "label": "通知"},
               "onChange": [{"type": "setState", "path": "sent", "value": "${'$'}{state.sent + 1}"},
                            {"type": "request", "request": {"on": "${'$'}{value}"}, "onSuccess": [{"type": "setState", "path": "on", "value": "${'$'}{value}"}]}]},
              {"type": "text", "props": {"text": "on=${'$'}{state.on} sent=${'$'}{state.sent}"}}
            ]}}""",
        )
        val waiting = replies.toMutableList()
        val fetcher = SduiDataFetcher {
            waiting.removeAt(0).await()
            JsonValue.Null
        }
        rule.setContent { SduiConfiguration(issueReporter = { issues += it }, dataFetcher = fetcher) { SduiView(document) } }
    }

    /** 送っている間は入れた値を見せて state には書かず、終わったら式の新しい値になる。送っている間にもう一度押しても（drop）変わらない。 */
    @Test
    fun theEnteredValueIsShownUntilItIsSaved() {
        val reply = CompletableDeferred<Unit>()
        show(reply)
        toggle.assertIsOff().performClick()
        toggle.assertIsOn()
        rule.onNodeWithText("on=false sent=1").assertExists()
        toggle.performClick()
        toggle.assertIsOn()
        rule.onNodeWithText("on=false sent=1").assertExists()

        reply.complete(Unit)
        rule.waitUntil(5_000) { rule.onAllNodes(hasText("on=true sent=1")).fetchSemanticsNodes().isNotEmpty() }
        rule.mainClock.advanceTimeBy(500)
        toggle.assertIsOn()
        assertEquals(emptyList<String>(), issues.map { it.key })
    }

    /** 送るのに失敗したら、元の値に戻る。 */
    @Test
    fun aFailedSaveGoesBackToTheGivenValue() {
        val reply = CompletableDeferred<Unit>()
        show(reply)
        toggle.performClick()
        toggle.assertIsOn()
        reply.completeExceptionally(IllegalStateException("offline"))
        rule.waitForIdle()
        rule.mainClock.advanceTimeBy(500)
        toggle.assertIsOff()
        rule.onNodeWithText("on=false sent=1").assertExists()
    }

    /** `onChange` が無ければ見せるだけで、押せない。 */
    @Test
    fun withoutOnChangeItOnlyShows() {
        val document = SduiDocument.parse("""{"state": {"on": true}, "body": {"type": "toggle", "props": {"value": "${'$'}{state.on}", "label": "通知"}}}""")
        rule.setContent { SduiConfiguration(issueReporter = { issues += it }) { SduiView(document) } }
        toggle.assertIsOn().assertIsNotEnabled()
        assertEquals(emptyList<String>(), issues.map { it.key })
    }

    /** 幅 300 の slider（0〜100）を出す。送るたびに [sent] に値が入り、`state.at` を見せる。 */
    private fun showSlider(sent: MutableList<JsonValue>) {
        val document = SduiDocument.parse(
            """{"state": {"at": 20}, "body": {"type": "column", "props": {"width": 300}, "children": [
              {"type": "slider", "id": "s", "props": {"value": "${'$'}{state.at}", "min": 0, "max": 100}, "onChange": {"type": "request", "request": "${'$'}{value}"}},
              {"type": "button", "props": {"title": "ほか"}, "onTap": {"type": "setState", "path": "at", "value": 80}}
            ]}}""",
        )
        val fetcher = SduiDataFetcher {
            sent += it
            JsonValue.Null
        }
        rule.setContent { SduiConfiguration(issueReporter = { issue -> issues += issue }, dataFetcher = fetcher) { SduiView(document) } }
    }

    private val slider get() = rule.onNode(SemanticsMatcher.keyIsDefined(SemanticsActions.SetProgress))

    private fun position(): Float = slider.fetchSemanticsNode().config[SemanticsProperties.ProgressBarRangeInfo].current

    /** 動かしている間は見せるだけで送らず、離したときに 1 回だけ送る。書かなければ終わった後に式の値へ戻る。 */
    @Test
    fun aSliderSendsOnceWhenTheFingerIsLifted() {
        val sent = mutableListOf<JsonValue>()
        showSlider(sent)
        slider.performTouchInput {
            down(Offset(width * 0.2f, centerY))
            moveTo(Offset(width * 0.4f, centerY))
            moveTo(Offset(width.toFloat(), centerY))
        }
        rule.waitForIdle()
        assertEquals(100f, position())
        assertEquals(emptyList<JsonValue>(), sent)
        slider.performTouchInput { up() }
        rule.waitForIdle()
        assertEquals(listOf<JsonValue>(JsonValue.Number(100.0)), sent)
        rule.mainClock.advanceTimeBy(500)
        assertEquals(20f, position())
        assertEquals(emptyList<String>(), issues.map { it.key })
    }

    /** 触っているだけの間にほかが値を変えても送らない。 */
    @Test
    fun aSliderThatWasNotMovedDoesNotSend() {
        val sent = mutableListOf<JsonValue>()
        showSlider(sent)
        slider.performTouchInput { down(Offset(width * 0.2f, centerY)) }
        rule.onNodeWithText("ほか").performSemanticsAction(SemanticsActions.OnClick)
        rule.waitForIdle()
        slider.performTouchInput { up() }
        rule.waitForIdle()
        assertEquals(80f, position())
        assertEquals(emptyList<JsonValue>(), sent)
    }
}
