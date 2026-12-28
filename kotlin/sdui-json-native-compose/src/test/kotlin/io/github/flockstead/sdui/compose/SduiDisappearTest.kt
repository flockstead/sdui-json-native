package io.github.flockstead.sdui.compose

import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.unit.dp
import io.github.flockstead.sdui.core.action.SduiActionHandler
import io.github.flockstead.sdui.core.action.SduiActionResult
import io.github.flockstead.sdui.core.document.SduiAction
import io.github.flockstead.sdui.core.document.SduiDocument
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** `onDisappear`（仕様 1.1 節）。`visible` で隠すと走り、出し直すと `onAppear` がもう一度走る。 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class SduiDisappearTest {
    @get:Rule
    val rule = createComposeRule()

    @Test
    fun hidingRunsOnDisappearAndShowingAgainRunsOnAppear() {
        val document = SduiDocument.parse(
            """
            {"state": {"show": true, "log": ""},
             "body": {"type": "column", "children": [
               {"type": "text", "visible": "${'$'}{state.show}", "props": {"text": "お知らせ 📣"},
                "onAppear": {"type": "setState", "path": "log", "value": "${'$'}{state.log + 'in;'}"},
                "onDisappear": {"type": "setState", "path": "log", "value": "${'$'}{state.log + 'out;'}"}},
               {"type": "button", "props": {"title": "切り替え"},
                "onTap": {"type": "setState", "path": "show", "value": "${'$'}{!state.show}"}},
               {"type": "text", "props": {"text": "log=${'$'}{state.log}"}}
             ]}}
            """.trimIndent(),
        )
        rule.setContent { SduiView(document) }
        rule.waitUntil(2_000) { rule.shown("log=in;") }
        rule.onNodeWithText("切り替え").performClick()
        rule.waitUntil(2_000) { rule.shown("log=in;out;") }
        rule.onNodeWithText("切り替え").performClick()
        rule.waitUntil(2_000) { rule.shown("log=in;out;in;") }
    }

    /** `onAppear` を書いていないノードでも、`onDisappear` は走る。 */
    @Test
    fun onDisappearRunsWithoutOnAppear() {
        val document = SduiDocument.parse(
            """
            {"state": {"show": true, "log": ""},
             "body": {"type": "column", "children": [
               {"type": "text", "visible": "${'$'}{state.show}", "props": {"text": "お知らせ 📣"},
                "onDisappear": {"type": "setState", "path": "log", "value": "${'$'}{state.log + 'out;'}"}},
               {"type": "button", "props": {"title": "隠す"}, "onTap": {"type": "setState", "path": "show", "value": false}},
               {"type": "text", "props": {"text": "log=${'$'}{state.log}"}}
             ]}}
            """.trimIndent(),
        )
        rule.setContent { SduiView(document) }
        rule.waitForIdle()
        rule.onNodeWithText("隠す").performClick()
        rule.waitUntil(2_000) { rule.shown("log=out;") }
    }

    /**
     * 組んだのと同じコマのうちに外れた（速く流した一覧の行など）ノードは、出なかったことにする。`onAppear` の無い（または後から来る）
     * `onDisappear` を走らせない。
     */
    @Test
    fun aNodeRemovedBeforeItAppearsRunsNeitherEvent() {
        val document = SduiDocument.parse(
            """
            {"body": {"type": "text", "props": {"text": "行"},
             "onAppear": {"type": "track", "name": "出た"}, "onDisappear": {"type": "track", "name": "消えた"}}}
            """.trimIndent(),
        )
        val tracked = mutableListOf<String?>()
        val settings = SduiSettings(
            actionHandler = SduiActionHandler { action ->
                (action as? SduiAction.Track)?.let { tracked += it.name.stringValue }
                SduiActionResult.Handled()
            },
        )
        val list = LazyListState()
        rule.setContent {
            CompositionLocalProvider(LocalSduiSettings provides settings) {
                // 1 コマの間に、下の行を組んで外す。
                LaunchedEffect(Unit) {
                    withFrameNanos {
                        list.dispatchRawDelta(50f)
                        list.dispatchRawDelta(-50f)
                    }
                }
                LazyColumn(Modifier.height(100.dp), list) {
                    item { Spacer(Modifier.height(100.dp)) }
                    item { SduiView(document, Modifier.height(100.dp)) }
                }
            }
        }
        rule.waitForIdle()
        assertEquals(emptyList<String>(), tracked)
        rule.runOnIdle { list.dispatchRawDelta(50f) }
        rule.waitForIdle()
        rule.runOnIdle { list.dispatchRawDelta(-50f) }
        rule.waitForIdle()
        assertEquals(listOf("出た", "消えた"), tracked)
    }
}
