package io.github.flockstead.sdui.compose

import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.platform.ComposeView
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.swipe
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.action.SduiDataFetcher
import io.github.flockstead.sdui.core.document.SduiDocument
import kotlinx.coroutines.CompletableDeferred
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.util.concurrent.atomic.AtomicInteger

/** 引っ張って更新の途中で端末を回転しても、終わるまでインジケータを出し続ける（仕様 14.1 節。iOS と同じ）。 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w320dp-h480dp-mdpi")
class SduiRefreshRecreateTest {
    @get:Rule
    val rule = createAndroidComposeRule<ComponentActivity>()

    @Test
    fun theIndicatorComesBackUntilTheListFinishes() {
        val document = SduiDocument.parse(
            """{"body":{"type":"list","props":{"items":["a","b","c"],"width":"fill","height":"fill"},
               "template":{"type":"text","props":{"text":"item ${'$'}{item}"}},
               "onRefresh":{"type":"request","request":{"endpoint":"feed.reload"}}}}""",
        )
        val gate = CompletableDeferred<Unit>()
        val calls = AtomicInteger(0)
        val fetcher = SduiDataFetcher {
            calls.incrementAndGet()
            gate.await()
            JsonValue.Null
        }

        fun show() = rule.activityRule.scenario.onActivity { activity ->
            activity.setContentView(
                ComposeView(activity).apply {
                    setContent { SduiConfiguration(dataFetcher = fetcher) { SduiView(document, Modifier.fillMaxSize()) } }
                },
            )
        }
        show()
        rule.onNodeWithTag(REFRESH_INDICATOR_TAG).assertDoesNotExist()
        rule.onNodeWithText("item a").performTouchInput {
            swipe(start = Offset(centerX, top + 1f), end = Offset(centerX, top + 400f), durationMillis = 400)
        }
        rule.waitUntil(5_000) { rule.onAllNodes(hasTestTag(REFRESH_INDICATOR_TAG)).fetchSemanticsNodes().isNotEmpty() && calls.get() == 1 }

        rule.activityRule.scenario.recreate()
        show()
        // 取得が終わるまで、作り直した画面でも出たまま（回り続けるので waitForIdle は使わない）。
        rule.mainClock.advanceTimeBy(1_000)
        rule.onNodeWithTag(REFRESH_INDICATOR_TAG).assertExists()

        gate.complete(Unit)
        rule.waitUntil(5_000) { rule.onAllNodes(hasTestTag(REFRESH_INDICATOR_TAG)).fetchSemanticsNodes().isEmpty() }
        rule.onNodeWithText("item a").assertExists()
        assertEquals("取り直さない", 1, calls.get())
    }
}
