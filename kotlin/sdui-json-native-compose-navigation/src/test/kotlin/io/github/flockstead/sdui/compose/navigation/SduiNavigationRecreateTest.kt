package io.github.flockstead.sdui.compose.navigation

import androidx.activity.ComponentActivity
import androidx.compose.runtime.Composable
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.SaverScope
import androidx.compose.ui.platform.ComposeView
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performSemanticsAction
import androidx.lifecycle.Lifecycle
import io.github.flockstead.sdui.compose.SduiConfiguration
import io.github.flockstead.sdui.compose.SduiView
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.action.SduiActionHandler
import io.github.flockstead.sdui.core.action.SduiActionResult
import io.github.flockstead.sdui.core.action.SduiDataFetcher
import io.github.flockstead.sdui.core.document.SduiAction
import io.github.flockstead.sdui.core.document.SduiActionList
import io.github.flockstead.sdui.core.document.SduiAppDocument
import io.github.flockstead.sdui.core.document.SduiDocument
import io.github.flockstead.sdui.core.document.SduiNavigationStack
import io.github.flockstead.sdui.core.document.SduiPresentation
import kotlinx.coroutines.CompletableDeferred
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowLooper
import java.lang.ref.WeakReference
import java.util.concurrent.TimeUnit

/**
 * 回転・ダークへの切り替えなどで Activity を作り直しても、開いた画面の結果を待ったままで、モーダルに覆われた画面は消えたことに
 * ならない（仕様 1.1・1.5 節。iOS は回転でビューを作り直さないので、どちらも起きない）。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "en")
class SduiNavigationRecreateTest {
    @get:Rule
    val rule = createAndroidComposeRule<ComponentActivity>()

    private val events = mutableListOf<String>()
    private var fetches = 0
    private lateinit var navigator: SduiNavigator

    private val actions = SduiActionHandler { action ->
        when (action) {
            is SduiAction.Track -> events += action.name.stringValue.orEmpty()
            is SduiAction.Custom -> events += "picked ${action.params["value"]?.stringValue}"
            else -> events += "other"
        }
        SduiActionResult.Handled()
    }
    private val fetcher = SduiDataFetcher {
        fetches++
        JsonValue.Str("ok")
    }

    private fun document(route: String) = SduiDocument.parse(
        """
        {"data": ${if (route == "home") """{"d": {"request": {"path": "x"}, "refreshInterval": 60}}""" else "{}"},
         "body": {"type": "column", "onAppear": {"type": "track", "name": "in $route"}, "onDisappear": {"type": "track", "name": "out $route"},
           "children": [
             {"type": "text", "props": {"text": "screen $route"}},
             ${listOf("push", "modal", "sheet").joinToString(",") { opening ->
            """{"type": "button", "props": {"title": "$opening from $route"}, "onTap": {"type": "navigate", "route": "picker",
                "presentation": "$opening", "onResult": {"type": "custom", "name": "picked", "params": {"value": "${'$'}{result}"}}}}"""
        }},
             {"type": "button", "props": {"title": "choose in $route"}, "onTap": {"type": "back", "result": "が❤️"}},
             {"type": "button", "props": {"title": "root from $route"}, "onTap": {"type": "navigate", "route": "other", "presentation": "root"}}
           ]}}
        """,
    )

    private fun show(actions: SduiActionHandler = this.actions, content: @Composable () -> Unit) {
        rule.activityRule.scenario.onActivity { activity ->
            activity.setContentView(
                ComposeView(activity).apply { setContent { SduiConfiguration(actionHandler = actions, dataFetcher = fetcher, content = content) } },
            )
        }
        rule.waitForIdle()
    }

    private val host: @Composable () -> Unit = {
        SduiNavigationHost(root = "home") { entry, nav ->
            navigator = nav
            SduiView(remember(entry.id) { document(entry.route) })
        }
    }

    private fun recreate(actions: SduiActionHandler = this.actions, content: @Composable () -> Unit) {
        rule.activityRule.scenario.recreate()
        show(actions, content)
    }

    private fun tap(title: String) {
        waitFor(title)
        // シートの中は Robolectric では指の位置の当たりが合わないので、読み上げの操作で押す。
        rule.onNodeWithText(title).performSemanticsAction(SemanticsActions.OnClick)
        rule.waitForIdle()
    }

    private fun waitFor(text: String) = rule.waitUntil(5_000) { rule.onAllNodes(hasText(text)).fetchSemanticsNodes().isNotEmpty() }

    private fun picked() = events.filter { it.startsWith("picked") }

    private fun resultSurvives(opening: String) {
        show(content = host)
        tap("$opening from home")
        // 続けて 2 回作り直しても待ち続ける。
        recreate(content = host)
        recreate(content = host)
        tap("choose in picker")
        waitFor("screen home")
        rule.waitUntil(5_000) { picked().isNotEmpty() }
        assertEquals(listOf("picked が❤️"), picked())
        // 受け取った後に作り直しても、もう一度は走らない。
        recreate(content = host)
        waitFor("screen home")
        assertEquals(listOf("picked が❤️"), picked())
    }

    @Test
    fun aPushedScreenStillReturnsItsResult() = resultSurvives("push")

    @Test
    fun aModalStillReturnsItsResult() = resultSurvives("modal")

    @Test
    fun aSheetStillReturnsItsResult() = resultSurvives("sheet")

    @Test
    fun aTabStillReturnsItsResult() {
        val app = SduiAppDocument.parse(
            """{"tabs": [{"id": "a", "label": "A", "route": "home"}, {"id": "b", "label": "B", "route": "b"}]}""",
        )
        val tabs: @Composable () -> Unit = {
            SduiTabHost(app) { entry, _ -> SduiView(remember(entry.id, entry.route) { document(entry.route) }) }
        }
        show(content = tabs)
        tap("modal from home")
        recreate(content = tabs)
        tap("choose in picker")
        rule.waitUntil(5_000) { picked().isNotEmpty() }
        assertEquals(listOf("picked が❤️"), picked())
    }

    @Test
    fun aCoveredScreenDoesNotDisappear() {
        show(content = host)
        tap("modal from home")
        assertEquals(listOf("in home", "in picker"), events)
        recreate(content = host)
        waitFor("screen picker")
        recreate(content = host)
        waitFor("screen picker")
        assertEquals(listOf("in home", "in picker"), events)
        rule.runOnUiThread { navigator.back() }
        waitFor("screen home")
        rule.waitForIdle()
        // 下の画面は出たままだったので、onAppear は走らず、データも読み直さない。
        assertEquals(listOf("in home", "in picker", "out picker"), events)
        assertEquals(1, fetches)
    }

    @Test
    fun aCoveredScreenDisappearsWhenItLeavesTheStackLater() {
        show(content = host)
        tap("modal from home")
        recreate(content = host)
        tap("root from picker")
        waitFor("screen other")
        rule.waitForIdle()
        assertEquals(listOf("in home", "in other", "in picker", "out home", "out picker"), events.sorted())
    }

    /** 覆われた画面の列も、作り直した後の Activity が渡したハンドラに届く（前の Activity のものを持ち続けない）。 */
    @Test
    fun aCoveredScreenSendsToTheCurrentHandler() {
        show(content = host)
        tap("modal from home")
        val later = mutableListOf<String>()
        recreate(
            SduiActionHandler { action ->
                later += (action as SduiAction.Track).name.stringValue.orEmpty()
                SduiActionResult.Handled()
            },
            host,
        )
        tap("root from picker")
        waitFor("screen other")
        rule.waitForIdle()
        assertEquals(listOf("in home", "in picker"), events)
        assertEquals(listOf("in other", "out home", "out picker"), later.sorted())
    }

    @Test
    fun aCoveredScreenDoesNotKeepTheOldActivity() {
        show(content = host)
        tap("modal from home")
        var first: WeakReference<ComponentActivity>? = null
        rule.activityRule.scenario.onActivity { first = WeakReference(it) }
        recreate(content = host)
        recreate(content = host)
        waitFor("screen picker")
        ShadowLooper.idleMainLooper(10, TimeUnit.SECONDS)
        val released = (0 until 50).any {
            System.gc()
            System.runFinalization()
            ShadowLooper.idleMainLooper(100, TimeUnit.MILLISECONDS)
            Thread.sleep(20)
            first?.get() == null
        }
        assertTrue("前の Activity が残っている", released)
    }

    /** 前の作り直しの期限が、次の作り直しの預かりを消えたことにしない。 */
    @Test
    fun theTimeLimitStartsAgainOnEachRecreation() {
        val keeper = SduiNavigationKeeper()
        val covers = ScreenCovers(outer = null)
        rule.runOnUiThread {
            keeper.adoptCovers("k", covers)
            keeper.keepCovers("k", covers)
        }
        ShadowLooper.idleMainLooper(4_900, TimeUnit.MILLISECONDS)
        rule.runOnUiThread {
            assertSame(covers, keeper.keptCovers("k"))
            keeper.adoptCovers("k", covers)
            keeper.keepCovers("k", covers)
        }
        ShadowLooper.idleMainLooper(4_900, TimeUnit.MILLISECONDS)
        assertFalse(covers.away)
        assertSame(covers, keeper.keptCovers("k"))
        ShadowLooper.idleMainLooper(200, TimeUnit.MILLISECONDS)
        assertTrue(covers.away)
        // 後から開いたタブが受け取れるように、預かりは残す。
        assertSame(covers, keeper.keptCovers("k"))
    }

    /** 印は、同じ入れ物の同じ値にだけ当たる。別のプロセスの印・印の無い保存は、保存した形から読み戻す（結果は失ったと分かる）。 */
    @Test
    fun aSavedHistoryFallsBackWithoutTheKeptOne() {
        val scope = SaverScope { true }
        val stack = checkNotNull(
            SduiNavigationStack("home", JsonValue.Null).navigate(
                "picker", JsonValue.Null, SduiPresentation.Push(), SduiActionList(listOf(SduiAction.OpenSettings)), 0,
            ),
        )
        val keeper = SduiNavigationKeeper()
        val saver = keeper.saver(STACK_SAVER)
        val before = with(saver) { scope.save(stack) }
        val saved = with(saver) { scope.save(stack) }
        assertEquals("続けて 2 回保存しても同じ印", before, saved)
        assertSame(stack, keeper.saver(STACK_SAVER).restore(checkNotNull(saved)))
        for (other in listOf(saved, with(STACK_SAVER) { scope.save(stack) })) {
            val restored = checkNotNull(SduiNavigationKeeper().saver(STACK_SAVER).restore(checkNotNull(other)))
            assertEquals(stack.entries, restored.entries)
            assertTrue(restored.losesResult(1))
        }
    }

    @Test
    fun aCoveredScreenDisappearsWhenTheHostDoesNotComeBack() {
        show(content = host)
        tap("modal from home")
        rule.activityRule.scenario.recreate()
        show { }
        assertFalse("out home" in events)
        ShadowLooper.idleMainLooper(6, TimeUnit.SECONDS)
        rule.waitForIdle()
        assertTrue("out home" in events)
        val before = fetches
        ShadowLooper.idleMainLooper(61, TimeUnit.SECONDS)
        assertEquals(before, fetches)
    }

    /** 上に画面を積まれて外れたまま回転した画面も、閉じたら列を取り消す（選んでいないタブの中でも）。 */
    @Test
    fun aHiddenScreenStopsWhenItIsClosedAfterwards() {
        val app = SduiAppDocument.parse("""{"tabs": [{"id": "a", "label": "A", "route": "home"}, {"id": "b", "label": "B", "route": "b"}]}""")
        for (leavesTab in listOf(false, true)) {
            events.clear()
            val gate = CompletableDeferred<JsonValue>()
            val content: @Composable () -> Unit = {
                SduiConfiguration(actionHandler = actions, dataFetcher = remember { SduiDataFetcher { gate.await() } }) {
                    SduiTabHost(app) { entry, nav ->
                        navigator = nav
                        SduiView(
                            remember(entry.id) {
                                SduiDocument.parse(
                                    """{"body": {"type": "text", "props": {"text": "screen ${entry.route}"},
                                      "onAppear": [{"type": "request", "request": {}}, {"type": "track", "name": "late ${entry.route}"}]}}""",
                                )
                            },
                        )
                    }
                }
            }
            show(content = content)
            fun go(route: String, presentation: SduiPresentation) {
                rule.runOnUiThread { navigator.navigate(route, presentation = presentation) }
                waitFor("screen $route")
            }
            go("m$leavesTab", SduiPresentation.Modal())
            go("p$leavesTab", SduiPresentation.Push())
            if (leavesTab) tap("B")
            recreate(content = content)
            rule.waitForIdle()
            if (leavesTab) {
                waitFor("screen b")
                // 作り直しの引き継ぎを待つ時間が過ぎた後でも。
                ShadowLooper.idleMainLooper(10, TimeUnit.SECONDS)
                tap("A")
                waitFor("screen p$leavesTab")
            }
            rule.runOnUiThread { navigator.dismiss() }
            waitFor("screen home")
            rule.waitForIdle()
            rule.runOnUiThread { gate.complete(JsonValue.Null) }
            rule.waitForIdle()
            assertEquals(if (leavesTab) listOf("late b", "late home") else listOf("late home"), events.sorted())
            if (!leavesTab) rule.activityRule.scenario.recreate()
        }
    }

    /** 外側の画面に別の画面を積んで戻った後も、中のホストで閉じた画面の列を取り消す。 */
    @Test
    fun aHiddenScreenStopsAfterItsHostComesBack() {
        val gate = CompletableDeferred<JsonValue>()
        val outer = arrayOfNulls<SduiNavigator>(1)
        show {
            SduiConfiguration(actionHandler = actions, dataFetcher = remember { SduiDataFetcher { gate.await() } }) {
                SduiNavigationHost(root = "outer") { place, nav ->
                    outer[0] = nav
                    if (place.route == "outer") {
                        SduiNavigationHost(root = "home") { entry, inner ->
                            navigator = inner
                            SduiView(
                                remember(entry.id) {
                                    SduiDocument.parse(
                                        """{"body": {"type": "text", "props": {"text": "screen ${entry.route}"},
                                          "onAppear": [{"type": "request", "request": {}}, {"type": "track", "name": "late ${entry.route}"}]}}""",
                                    )
                                },
                            )
                        }
                    } else {
                        SduiView(remember { SduiDocument.parse("""{"body": {"type": "text", "props": {"text": "screen top"}}}""") })
                    }
                }
            }
        }
        rule.runOnUiThread { navigator.navigate("m", presentation = SduiPresentation.Modal()) }
        waitFor("screen m")
        rule.runOnUiThread { navigator.navigate("p") }
        waitFor("screen p")
        rule.runOnUiThread { outer[0]?.navigate("top") }
        waitFor("screen top")
        rule.waitForIdle()
        rule.runOnUiThread { outer[0]?.back() }
        waitFor("screen p")
        rule.waitForIdle()
        rule.runOnUiThread { navigator.dismiss() }
        waitFor("screen home")
        rule.waitForIdle()
        rule.runOnUiThread { gate.complete(JsonValue.Null) }
        rule.waitForIdle()
        assertEquals(listOf("late home"), events)
    }

    /** ホストごと消した・タブの並びを変えたら、積んでいた画面の列も取り消す。 */
    @Test
    fun screensStopWhenTheirHostIsRemoved() {
        fun app(second: String) = SduiAppDocument.parse(
            """{"tabs": [{"id": "a", "label": "A", "route": "home"}, {"id": "$second", "label": "B", "route": "b"}]}""",
        )
        for (tabs in listOf(false, true)) {
            events.clear()
            val gate = CompletableDeferred<JsonValue>()
            val step = mutableStateOf(0)
            val document = { route: String ->
                SduiDocument.parse(
                    """{"body": {"type": "text", "props": {"text": "screen $route"},
                      "onAppear": [{"type": "request", "request": {}}, {"type": "track", "name": "late"}]}}""",
                )
            }
            show {
                SduiConfiguration(actionHandler = actions, dataFetcher = remember { SduiDataFetcher { gate.await() } }) {
                    if (tabs) {
                        SduiTabHost(remember(step.value) { app("b${step.value}") }) { entry, nav ->
                            navigator = nav
                            if (step.value == 0) SduiView(remember(entry.id) { document(entry.route) })
                        }
                    } else if (step.value == 0) {
                        SduiNavigationHost(root = "home") { entry, nav ->
                            navigator = nav
                            SduiView(remember(entry.id) { document(entry.route) })
                        }
                    }
                }
            }
            for ((route, presentation) in listOf("m" to SduiPresentation.Modal(), "p" to SduiPresentation.Push())) {
                rule.runOnUiThread { navigator.navigate(route, presentation = presentation) }
                waitFor("screen $route")
            }
            rule.runOnUiThread { step.value = 1 }
            rule.waitForIdle()
            rule.runOnUiThread { gate.complete(JsonValue.Null) }
            rule.waitForIdle()
            assertEquals(emptyList<String>(), events)
        }
    }

    /** シートの下で回転したパネルの中の一覧（行の中のパネルも）は、出し直しても末尾に届いたことにしない。 */
    @Test
    fun aListInAPanelUnderASheetDoesNotReachItsEndAgain() {
        val panel = """{"type": "panel", "props": {"bind": "open"}, "children": [{"type": "list", "props": {"items": [1, 2], "height": 100},
            "onEndReached": {"type": "track", "name": "end"}, "template": {"type": "text", "props": {"text": "行"}}}]}"""
        val screens = listOf(panel, """{"type": "list", "props": {"items": ["が❤️"], "key": "${'$'}{item}"}, "template": {"type": "column", "children": [$panel]}}""")
            .map { SduiDocument.parse("""{"state": {"open": true}, "body": {"type": "column", "children": [$it]}}""") }
        for (screen in screens) {
            events.clear()
            val content: @Composable () -> Unit = {
                SduiNavigationHost(root = "home") { entry, nav ->
                    navigator = nav
                    SduiView(if (entry.route == "home") screen else remember { document("picker") })
                }
            }
            show(content = content)
            rule.runOnUiThread { navigator.navigate("picker", presentation = SduiPresentation.Sheet()) }
            waitFor("screen picker")
            assertEquals(listOf("end", "in picker"), events)
            recreate(content = content)
            waitFor("screen picker")
            rule.runOnUiThread { navigator.back() }
            waitFor("行")
            rule.waitForIdle()
            assertEquals(listOf("end", "in picker", "out picker"), events)
        }
    }

    /** 画面の中に置いたホスト（入れ子）で開いたモーダルの下の画面も、回転では出入りしない。 */
    @Test
    fun aCoveredScreenInANestedHostStaysShown() {
        val nested: @Composable () -> Unit = {
            SduiNavigationHost(root = "outer") { _, _ -> host() }
        }
        show(content = nested)
        tap("modal from home")
        repeat(2) {
            recreate(content = nested)
            waitFor("screen picker")
        }
        ShadowLooper.idleMainLooper(6, TimeUnit.SECONDS)
        assertEquals(listOf("in home", "in picker"), events)
        rule.runOnUiThread { navigator.back() }
        waitFor("screen home")
        rule.waitForIdle()
        assertEquals(listOf("in home", "in picker", "out picker"), events)
        assertEquals(1, fetches)
    }

    /** 覆われたまま回転しても、下の画面の `refreshInterval` は止まらない（iOS は画面を作り直さない）。裏に回れば止まる。 */
    @Test
    fun aCoveredScreenKeepsRefreshingAfterRecreation() {
        show(content = host)
        tap("modal from home")
        recreate(content = host)
        waitFor("screen picker")
        val before = fetches
        ShadowLooper.idleMainLooper(65, TimeUnit.SECONDS)
        assertEquals("回転した後も取得し直す", before + 1, fetches)

        rule.activityRule.scenario.moveToState(Lifecycle.State.CREATED)
        ShadowLooper.idleMainLooper(130, TimeUnit.SECONDS)
        assertEquals("裏にいる間は取得し直さない", before + 1, fetches)
    }
}
