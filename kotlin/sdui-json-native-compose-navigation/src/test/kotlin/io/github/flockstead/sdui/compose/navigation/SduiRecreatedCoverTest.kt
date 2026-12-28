package io.github.flockstead.sdui.compose.navigation

import androidx.activity.ComponentActivity
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.platform.ComposeView
import androidx.compose.ui.test.junit4.createEmptyComposeRule
import io.github.flockstead.sdui.compose.LocalSduiScreenCover
import io.github.flockstead.sdui.compose.SduiConfiguration
import io.github.flockstead.sdui.compose.SduiScreenCover
import io.github.flockstead.sdui.compose.SduiView
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.action.SduiActionHandler
import io.github.flockstead.sdui.core.action.SduiActionResult
import io.github.flockstead.sdui.core.action.SduiDataFetcher
import io.github.flockstead.sdui.core.document.SduiAction
import io.github.flockstead.sdui.core.document.SduiDocument
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowLooper
import java.util.concurrent.TimeUnit

/**
 * 画面の遷移を自前で描くアプリが [SduiScreenCover] を渡していても、Activity の作り直しでは画面の出入りが走らず、作り直した後に
 * 描かなくなった画面は取得し直しを続けない（仕様 1.1・11.3 節）。標準のホストだけの組み合わせは [SduiScreenLifeTest] が表で見る。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w400dp-h800dp-mdpi")
class SduiRecreatedCoverTest {
    @get:Rule
    val rule = createEmptyComposeRule()

    private val activity = Robolectric.buildActivity(ComponentActivity::class.java).setup()
    private val log = mutableListOf<String>()
    private val fetches = mutableListOf<String>()

    @After
    fun close() {
        activity.close()
    }

    @Test
    fun recreationDoesNotEndAScreenUnderTheAppsCover() = staysShown { AppCover { Screen("a") } }

    @Test
    fun recreationDoesNotEndAHostUnderTheAppsCover() = staysShown {
        AppCover { SduiNavigationHost(root = "a") { entry, _ -> Screen(entry.route) } }
    }

    @Test
    fun aScreenNotDrawnAfterRecreationStopsRefreshing() {
        // 縦と横で別の画面を出し分けるアプリ。
        var portrait = true
        val content = @Composable { SduiNavigationHost(root = "x") { _, _ -> if (portrait) Screen("a") else Screen("b") } }
        show(content)
        portrait = false
        recreate(content)
        fetches.clear()
        ShadowLooper.idleMainLooper(61, TimeUnit.SECONDS)
        rule.waitForIdle()
        assertEquals(listOf("b"), fetches)
    }

    private fun staysShown(content: @Composable () -> Unit) {
        show(content)
        assertEquals(listOf("a in"), log)
        assertEquals(listOf("a"), fetches)
        recreate(content)
        ShadowLooper.idleMainLooper(6, TimeUnit.SECONDS)
        rule.waitForIdle()
        assertEquals("作り直しでは、出入りも取得のやり直しも走らない", listOf("a in") to listOf("a"), log to fetches)
    }

    /** 履歴を自前で描くアプリが、説明のとおりに渡すもの。 */
    @Composable
    private fun AppCover(content: @Composable () -> Unit) {
        val cover = remember { SduiScreenCover { false } }
        DisposableEffect(cover) { onDispose { cover.leave() } }
        CompositionLocalProvider(LocalSduiScreenCover provides cover, content = content)
    }

    @Composable
    private fun Screen(name: String) = SduiView(remember(name) { screen(name) })

    private fun screen(name: String) = SduiDocument.parse(
        """
        {"version": 1, "data": {"d": {"request": {"screen": "$name"}, "refreshInterval": 60}},
         "body": {"type": "text", "props": {"text": "画面$name"},
          "onAppear": {"type": "track", "name": "$name in"}, "onDisappear": {"type": "track", "name": "$name out"}}}
        """,
    )

    private fun recreate(content: @Composable () -> Unit) {
        rule.runOnUiThread { activity.recreate() }
        show(content)
    }

    private fun show(content: @Composable () -> Unit) {
        rule.runOnUiThread {
            activity.get().setContentView(
                ComposeView(activity.get()).apply {
                    setContent {
                        SduiConfiguration(
                            actionHandler = remember {
                                SduiActionHandler { action ->
                                    (action as? SduiAction.Track)?.let { log += it.name.stringValue.orEmpty() }
                                    SduiActionResult.Handled()
                                }
                            },
                            dataFetcher = remember {
                                SduiDataFetcher { request ->
                                    fetches += request["screen"]?.stringValue.orEmpty()
                                    JsonValue.Null
                                }
                            },
                            content = content,
                        )
                    }
                },
            )
        }
        repeat(4) {
            rule.waitForIdle()
            rule.mainClock.advanceTimeByFrame()
        }
        rule.waitForIdle()
    }
}
