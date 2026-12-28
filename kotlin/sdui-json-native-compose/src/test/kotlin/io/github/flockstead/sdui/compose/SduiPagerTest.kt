package io.github.flockstead.sdui.compose

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.width
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertLeftPositionInRootIsEqualTo
import androidx.compose.ui.test.assertTopPositionInRootIsEqualTo
import androidx.compose.ui.test.hasScrollAction
import androidx.compose.ui.test.isDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.swipe
import androidx.compose.ui.test.swipeLeft
import androidx.compose.ui.test.swipeRight
import androidx.compose.ui.unit.dp
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.action.SduiActionHandler
import io.github.flockstead.sdui.core.action.SduiActionResult
import io.github.flockstead.sdui.core.document.SduiAction
import io.github.flockstead.sdui.core.document.SduiDocument
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** `pager`（仕様 14.3 節）: `bind` の値のページを出し、めくって止まったら書いてから `onChange`、`setState` ではそのページへ動く。 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w320dp-h480dp-mdpi")
class SduiPagerTest {
    @get:Rule
    val rule = createComposeRule()

    private val document = SduiDocument.parse(
        """
        {"version": 1, "state": {"p": 1}, "body": {"type": "column", "props": {"width": "fill", "height": "fill"}, "children": [
          {"type": "text", "props": {"text": "page:${'$'}{state.p}"}},
          {"type": "button", "props": {"title": "go"}, "onTap": {"type": "setState", "path": "p", "value": 0}},
          {"type": "pager", "props": {"items": ["あ", "い", "う"], "bind": "p", "height": 200},
           "template": {"type": "text", "props": {"text": "${'$'}{item}"}},
           "onChange": {"type": "track", "name": "changed", "params": {"page": "${'$'}{state.p}"}}}
        ]}}
        """,
    )

    /** アプリが置き場所の幅を 0 に畳んで戻しても、触っていないページは動かず、値も書かない。 */
    @Test
    fun foldingTheWidthToZeroKeepsThePage() {
        var width by mutableStateOf(300.dp)
        val tracked = mutableListOf<JsonValue>()
        rule.setContent { SduiConfiguration(actionHandler = trackInto(tracked)) { Box(Modifier.width(width)) { SduiView(document) } } }
        rule.onNodeWithText("い").assertIsDisplayed()
        for (next in listOf(0.dp, 300.dp)) {
            rule.runOnIdle { width = next }
            rule.waitForIdle()
        }
        rule.onNodeWithText("い").assertIsDisplayed()
        rule.onNodeWithText("page:1").assertIsDisplayed()
        assertEquals(emptyList<JsonValue>(), tracked)
    }

    /** 払った勢いの途中に置き場所の幅が替わっても、ページの途中で止まらない。 */
    @Test
    fun changingTheWidthWhileFlingingSettlesOnAPage() {
        var width by mutableStateOf(300.dp)
        rule.setContent { Box(Modifier.width(width)) { SduiView(pagerDocument(state = "{}", bind = "null")) } }
        rule.waitForIdle()
        rule.mainClock.autoAdvance = false
        rule.onNode(hasScrollAction()).performTouchInput { swipe(Offset(250f, 50f), Offset(50f, 50f), 120) }
        frames(48)
        rule.runOnUiThread { width = 200.dp }
        rule.mainClock.autoAdvance = true
        rule.waitForIdle()
        rule.onNodeWithText("い").assertLeftPositionInRootIsEqualTo(0.dp)
    }

    /** 払った勢いの途中に項目が減っても、ページの途中で止まらない。 */
    @Test
    fun removingItemsWhileFlingingSettlesOnAPage() {
        val pager = SduiDocument.parse(
            """{"version": 1, "body": {"type": "pager", "props": {"items": "${'$'}{env.items}", "width": 300, "height": 200},
                "template": {"type": "text", "props": {"text": "${'$'}{item}"}}}}""",
        )
        var env by mutableStateOf(JsonValue.parse("""{"items": ["あ", "い", "う", "え"]}"""))
        rule.setContent { SduiView(pager, env = env) }
        repeat(2) {
            rule.onNode(hasScrollAction()).performTouchInput { swipeLeft() }
            rule.waitForIdle()
        }
        rule.onNodeWithText("う").assertLeftPositionInRootIsEqualTo(0.dp)
        rule.mainClock.autoAdvance = false
        rule.onNode(hasScrollAction()).performTouchInput { swipe(Offset(50f, 50f), Offset(250f, 50f), 120) }
        frames(48)
        rule.runOnUiThread { env = JsonValue.parse("""{"items": ["あ", "い"]}""") }
        rule.mainClock.autoAdvance = true
        rule.waitForIdle()
        rule.onNodeWithText("い").assertLeftPositionInRootIsEqualTo(0.dp)
    }

    @Test
    fun followsTheBoundPageAndWritesWhenSwiped() {
        val tracked = mutableListOf<JsonValue>()
        rule.setContent {
            SduiConfiguration(
                actionHandler = SduiActionHandler { action ->
                    (action as? SduiAction.Track)?.let { tracked += it.params }
                    SduiActionResult.Handled()
                },
            ) {
                SduiView(document)
            }
        }
        rule.waitForIdle()
        // 初めは bind の値（1）のページ。
        rule.onNodeWithText("い").assertIsDisplayed()
        rule.onNodeWithText("page:1").assertIsDisplayed()

        // めくって止まったら、番号を書いてから onChange（書いた後の値を読む）。
        rule.onNode(hasScrollAction()).performTouchInput { swipeLeft() }
        rule.waitForIdle()
        rule.onNodeWithText("page:2").assertIsDisplayed()
        rule.onNodeWithText("う").assertIsDisplayed()
        assertEquals(listOf<JsonValue>(JsonValue.Object(mapOf("page" to JsonValue.Number(2.0)))), tracked)

        // setState で値が変わったら、そのページへ動く（onChange は実行しない）。
        rule.onNodeWithText("go").performClick()
        rule.waitForIdle()
        rule.onNodeWithText("page:0").assertIsDisplayed()
        rule.onNodeWithText("あ").assertIsDisplayed()
        assertEquals(1, tracked.size)
    }

    /** 縦の scroll の中で高さを aspectRatio で決めた pager は、幅と比の大きさで出て、めくれる。 */
    @Test
    fun anAspectRatioGivesThePagerItsHeightInsideAVerticalScroll() {
        val ratio = SduiDocument.parse(
            """
            {"version": 1, "state": {"p": 0}, "body": {"type": "scroll", "props": {"width": "fill", "height": "fill"}, "children": [
              {"type": "column", "props": {"width": "fill"}, "children": [
                {"type": "pager", "props": {"items": ["あ", "い"], "bind": "p", "aspectRatio": 2},
                 "template": {"type": "text", "props": {"text": "${'$'}{item}", "width": "fill", "height": "fill"}}},
                {"type": "text", "props": {"text": "page:${'$'}{state.p}"}}
              ]}
            ]}}
            """,
        )
        rule.setContent { SduiView(ratio) }
        rule.waitForIdle()
        rule.onNodeWithText("あ").assertIsDisplayed()
        rule.onNodeWithText("page:0").assertTopPositionInRootIsEqualTo(160.dp)
        // 外の scroll と pager の 2 つがスクロールできるので、pager の真ん中の高さを画面の座標で払う。
        rule.onRoot().performTouchInput { swipe(Offset(280f, 80f), Offset(40f, 80f), 200) }
        rule.waitForIdle()
        rule.onNodeWithText("い").assertIsDisplayed()
        rule.onNodeWithText("page:1").assertIsDisplayed()
    }

    /** 範囲外の値は最後のページを描き、めくらない限り書き戻さない。めくると書いて onChange。 */
    @Test
    fun anOutOfRangeValueIsNotWrittenBackUntilSwiped() {
        val tracked = mutableListOf<JsonValue>()
        rule.setContent {
            SduiConfiguration(actionHandler = trackInto(tracked)) { SduiView(pagerDocument(state = "{\"p\": 5}", bind = "\"p\"")) }
        }
        rule.waitForIdle()
        rule.onNodeWithText("う").assertIsDisplayed()
        rule.onNodeWithText("page:5").assertIsDisplayed()
        assertEquals(0, tracked.size)
        rule.onNode(hasScrollAction()).performTouchInput { swipeRight() }
        rule.waitForIdle()
        rule.onNodeWithText("page:1").assertIsDisplayed()
        assertEquals(1, tracked.size)
    }

    /** bind が無ければ、めくっても書かず onChange も実行しない（ページは描き直しで 0 に戻らない）。 */
    @Test
    fun withoutBindSwipingWritesNothing() {
        val tracked = mutableListOf<JsonValue>()
        rule.setContent {
            SduiConfiguration(actionHandler = trackInto(tracked)) { SduiView(pagerDocument(state = "{\"p\": 1}", bind = "null")) }
        }
        rule.waitForIdle()
        rule.onNodeWithText("あ").assertIsDisplayed()
        rule.onNode(hasScrollAction()).performTouchInput { swipeLeft() }
        rule.waitForIdle()
        rule.onNodeWithText("い").assertIsDisplayed()
        rule.onNodeWithText("page:1").assertIsDisplayed()
        assertEquals(0, tracked.size)
        // 描き直し（state の変化）でも、めくったページのまま。
        rule.onNodeWithText("go").performClick()
        rule.waitForIdle()
        rule.onNodeWithText("page:0").assertIsDisplayed()
        rule.onNodeWithText("い").assertIsDisplayed()
    }

    /** `setState` で動いている途中に指で元のページへ戻したら、そのページを書く（表示と Store をずらさない）。 */
    @Test
    fun swipingBackWhileMovingWritesTheShownPage() {
        val tracked = mutableListOf<JsonValue>()
        rule.setContent {
            SduiConfiguration(actionHandler = trackInto(tracked)) { SduiView(twoButtons) }
        }
        midway("2") { rule.onNode(hasScrollAction()).performTouchInput { swipeRight(durationMillis = 90) } }
        rule.onNodeWithText("あ").assertIsDisplayed()
        rule.onNodeWithText("page:0").assertIsDisplayed()
        assertEquals(1, tracked.size)
    }

    /** 動きの途中で、行き先を今見えているページに替えても、ページの間で止まらない。 */
    @Test
    fun changingThePageMidwayDoesNotStopBetweenPages() {
        rule.setContent { SduiView(twoButtons) }
        for (delay in 32L..160L step 16) {
            midway("2", delay) { press("1") }
            rule.onNodeWithText("page:1").assertIsDisplayed()
            rule.onNodeWithText("い").assertLeftPositionInRootIsEqualTo(0.dp)
        }
    }

    /** ページの中の横の scroll から流れた指で動いている間は、指を離すまで pager が自分で動かない。 */
    @Test
    fun aFingerFromAnInnerScrollKeepsHoldingThePager() {
        val doc = SduiDocument.parse(
            """
            {"version": 1, "state": {"p": 0}, "body": {"type": "column", "props": {"width": "fill", "height": "fill"}, "children": [
              {"type": "pager", "props": {"items": "${'$'}{env.items}", "bind": "p", "height": 200},
               "template": {"type": "scroll", "props": {"axis": "horizontal", "width": "fill", "height": 200}, "children": [
                 {"type": "text", "props": {"text": "${'$'}{item}", "width": 340, "height": 200}}]}}
            ]}}
            """,
        )
        var env by mutableStateOf(JsonValue.parse("""{"items": ["あ", "い"]}"""))
        rule.setContent { SduiView(doc, env = env) }
        rule.waitForIdle()
        rule.mainClock.autoAdvance = false
        rule.onRoot().performTouchInput { down(Offset(300f, 100f)) }
        repeat(23) {
            rule.onRoot().performTouchInput { moveBy(Offset(-10f, 0f)) }
            frames(16)
        }
        val held = rule.onNodeWithText("い").fetchSemanticsNode().positionInRoot.x
        assertTrue("半分を越えて止まっていない: $held", held in 1f..159f)
        frames(400)
        assertEquals(held, rule.onNodeWithText("い").fetchSemanticsNode().positionInRoot.x, 0.5f)
        // 持っている間に項目が増えても動かない。
        rule.runOnUiThread { env = JsonValue.parse("""{"items": ["あ", "い", "う"]}""") }
        frames(400)
        assertEquals(held, rule.onNodeWithText("い").fetchSemanticsNode().positionInRoot.x, 0.5f)
    }

    /** 幅が 0 の間に `setState` でページを替えても元へ戻さず、幅が付いたらそのページを出す。 */
    @Test
    fun aPagerWithoutWidthKeepsTheNewPage() {
        val doc = SduiDocument.parse(
            """
            {"version": 1, "state": {"p": 0, "w": 300}, "body": {"type": "column", "props": {"width": "fill", "height": "fill"}, "children": [
              {"type": "text", "props": {"text": "page:${'$'}{state.p}"}},
              {"type": "button", "props": {"title": "2"}, "onTap": {"type": "setState", "path": "p", "value": 1}},
              {"type": "button", "props": {"title": "隠す"}, "onTap": {"type": "setState", "path": "w", "value": 0}},
              {"type": "button", "props": {"title": "出す"}, "onTap": {"type": "setState", "path": "w", "value": 300}},
              {"type": "pager", "props": {"items": ["あ", "い", "う"], "bind": "p", "height": 200, "width": "${'$'}{state.w}"},
               "template": {"type": "text", "props": {"text": "${'$'}{item}"}}}
            ]}}
            """,
        )
        rule.setContent { SduiView(doc) }
        for (title in listOf("隠す", "2", "出す")) {
            press(title)
            rule.waitForIdle()
        }
        rule.onNodeWithText("page:1").assertIsDisplayed()
        rule.onNodeWithText("い").assertIsDisplayed()
    }

    /** 値へ動いている途中に幅が変わっても（0 に畳んで戻す・狭める・広げる）、その値のページで止まり、書かない。 */
    @Test
    fun resizingMidwayStillStopsAtTheNewPage() {
        var width by mutableStateOf(300.dp)
        val tracked = mutableListOf<JsonValue>()
        rule.setContent { SduiConfiguration(actionHandler = trackInto(tracked)) { Box(Modifier.width(width)) { SduiView(twoButtons) } } }
        for ((folded, back) in listOf(0 to 300, 0 to 100, 100 to 100, 200 to 300, 300 to 50)) {
            for ((title, page) in listOf("1" to "い", "0" to "あ")) {
                midway(title) {
                    width = folded.dp
                    frames(32)
                    width = back.dp
                }
                assertEquals("$folded→$back", listOf(page), listOf("あ", "い", "う").filter { rule.onNodeWithText(it).isDisplayed() })
                rule.onNodeWithText("page:$title").assertExists()
            }
            rule.runOnIdle { width = 300.dp }
        }
        assertEquals(emptyList<JsonValue>(), tracked)
    }

    /** 初めから幅 0 でも、幅が付いたら `bind` のページを出す。 */
    @Test
    fun startingWithoutWidthShowsTheBoundPage() {
        var width by mutableStateOf(0.dp)
        rule.setContent {
            Box(Modifier.width(width)) { SduiView(document) }
        }
        rule.runOnIdle { width = 300.dp }
        rule.waitForIdle()
        rule.onNodeWithText("い").assertIsDisplayed()
        rule.onNodeWithText("page:1").assertIsDisplayed()
    }

    private val twoButtons = SduiDocument.parse(
        """
        {"version": 1, "state": {"p": 0}, "body": {"type": "column", "props": {"width": "fill", "height": "fill"}, "children": [
          {"type": "text", "props": {"text": "page:${'$'}{state.p}"}},
          {"type": "button", "props": {"title": "0"}, "onTap": {"type": "setState", "path": "p", "value": 0}},
          {"type": "button", "props": {"title": "1"}, "onTap": {"type": "setState", "path": "p", "value": 1}},
          {"type": "button", "props": {"title": "2"}, "onTap": {"type": "setState", "path": "p", "value": 2}},
          {"type": "pager", "props": {"items": ["あ", "い", "う"], "bind": "p", "height": 200},
           "template": {"type": "text", "props": {"text": "${'$'}{item}"}},
           "onChange": {"type": "track", "name": "changed", "params": {"page": "${'$'}{state.p}"}}}
        ]}}
        """,
    )

    private fun press(title: String) = rule.onNodeWithText(title).performSemanticsAction(SemanticsActions.OnClick)

    /** 1 コマごとに画面を読んで進める（読まないと、変えた state がその間に届かない）。 */
    private fun frames(millis: Long) = repeat((millis / 16).toInt()) {
        rule.mainClock.advanceTimeByFrame()
        rule.onRoot().fetchSemanticsNode()
    }

    /** ボタン [title] を押し、ページが動いている途中（[delay] ミリ秒後）に [interrupt] する。 */
    private fun midway(title: String, delay: Long = 64, interrupt: () -> Unit) {
        rule.waitForIdle()
        rule.mainClock.autoAdvance = false
        press(title)
        frames(delay)
        interrupt()
        frames(100)
        rule.mainClock.autoAdvance = true
        rule.waitForIdle()
    }

    /** `onChange` がページを決め直しても、その後にめくったページを書く。 */
    @Test
    fun swipingWorksAfterOnChangeMovesThePage() {
        val doc = SduiDocument.parse(
            """
            {"version": 1, "state": {"p": 1, "n": 0}, "body": {"type": "column", "props": {"width": "fill", "height": "fill"}, "children": [
              {"type": "text", "props": {"text": "page:${'$'}{state.p} n:${'$'}{state.n}"}},
              {"type": "pager", "props": {"items": ["あ", "い", "う"], "bind": "p", "height": 200},
               "template": {"type": "text", "props": {"text": "${'$'}{item}"}},
               "onChange": [{"type": "setState", "path": "p", "value": 0}, {"type": "setState", "path": "n", "value": "${'$'}{state.n + 1}"}]}
            ]}}
            """,
        )
        rule.setContent { SduiView(doc) }
        repeat(3) {
            rule.onNode(hasScrollAction()).performTouchInput { swipeLeft() }
            rule.waitForIdle()
            rule.onNodeWithText("あ").assertIsDisplayed()
            rule.onNodeWithText("page:0 n:${it + 1}").assertIsDisplayed()
        }
    }

    private fun trackInto(tracked: MutableList<JsonValue>) = SduiActionHandler { action ->
        (action as? SduiAction.Track)?.let { tracked += it.params }
        SduiActionResult.Handled()
    }

    /** 項目「あ・い・う」の pager と、state.p を出す文字・p を 0 にするボタン。 */
    private fun pagerDocument(state: String, bind: String) = SduiDocument.parse(
        """
        {"version": 1, "state": $state, "body": {"type": "column", "props": {"width": "fill", "height": "fill"}, "children": [
          {"type": "text", "props": {"text": "page:${'$'}{state.p}"}},
          {"type": "button", "props": {"title": "go"}, "onTap": {"type": "setState", "path": "p", "value": 0}},
          {"type": "pager", "props": {"items": ["あ", "い", "う"], "bind": $bind, "height": 200},
           "template": {"type": "text", "props": {"text": "${'$'}{item}"}},
           "onChange": {"type": "track", "name": "changed"}}
        ]}}
        """,
    )
}
