package io.github.flockstead.sdui.compose

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.junit4.StateRestorationTester
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.unit.dp
import io.github.flockstead.sdui.core.document.SduiDocument
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * 縦の `scroll` の中に高さを決めた縦の `list` を置いたとき・`onRefresh` があるときも、`scrollEdge` のバーの背景を付け間違えない
 * （[SduiScrollEcho]。中の並びが動いた量を、外の並びが二重に返さない）。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w360dp-h640dp-mdpi")
class SduiScrollEdgeNestedTest {
    @get:Rule
    val rule = createComposeRule()
    private lateinit var bar: SduiNavigationBarState
    private val tester by lazy { StateRestorationTester(rule) }
    private val d = "${'$'}"

    private fun arr(p: String, n: Int) = (0 until n).joinToString(",", "[", "]") { "\"$p$it\"" }

    private fun show(content: String) {
        val document = SduiDocument.parse(
            """{"navigation":{"title":"t"},"state":{"gone":false,"page":0,"xs":${arr("x", 60)}},"body":{"type":"column","props":{"width":"fill","height":"fill","spacing":0},"children":[
            {"type":"button","props":{"title":"上へ","height":40},"onTap":{"type":"scrollTo","target":"o","to":"top","animated":false}},
            {"type":"button","props":{"title":"減らす","height":40},"onTap":{"type":"setState","path":"xs","value":${arr("x", 12)}}},
            $content]}}""",
        )
        tester.setContent {
            bar = rememberSduiNavigationBarState()
            CompositionLocalProvider(LocalSduiNavigationBarState provides bar) {
                Box(Modifier.testTag("host").size(320.dp, 500.dp).nestedScroll(bar.nestedScrollConnection)) { SduiView(document, Modifier.fillMaxSize()) }
            }
        }
        rule.waitForIdle()
    }

    /** 払わずに、止めてから離す。 */
    private fun drag(from: Float, to: Float) {
        rule.onNodeWithTag("host").performTouchInput {
            down(Offset(150f, from))
            repeat(20) { moveBy(Offset(0f, (to - from) / 20), 16) }
            repeat(5) { moveBy(Offset.Zero, 100) }
            up()
        }
        rule.waitForIdle()
    }

    private val nested = """{"id":"o","type":"scroll","props":{"width":"fill","height":"fill"},"children":[
        {"type":"list","props":{"items":"$d{state.xs}","width":"fill","height":200},"template":{"type":"text","props":{"text":"$d{item}","height":40}}},
        {"type":"text","props":{"text":"tail","height":1500}}]}"""

    @Test
    fun restoringKeepsTheBarWhenOnlyTheInnerListIsScrolled() {
        show(nested)
        drag(270f, 100f)
        assertTrue("中の list を送った", bar.isScrolled)
        tester.emulateSavedInstanceStateRestore()
        rule.waitForIdle()
        assertTrue("戻した後も、中の list は送ったまま", bar.isScrolled)
    }

    @Test
    fun theInnerListReturningDoesNotClearTheBarOfAScrolledScreen() {
        show(nested)
        drag(270f, 100f)
        drag(480f, 300f)
        rule.onNodeWithText("上へ").performClick()
        rule.waitForIdle()
        drag(480f, 400f)
        assertTrue("外を送った", bar.isScrolled)
        drag(90f, 220f)
        assertTrue("外はまだ送ったまま", bar.isScrolled)
    }

    private fun refresh(on: String) {
        show("""{"id":"o","type":"list","props":{"items":"$d{state.xs}","width":"fill","height":"fill"},$on"template":{"type":"text","props":{"text":"$d{item}","height":40}}}""")
        repeat(4) { drag(480f, 100f) }
        rule.onNodeWithText("減らす").performClick()
        rule.waitForIdle()
        drag(150f, 350f)
        rule.onNodeWithText("x0").assertExists()
        assertFalse("先頭にいるのに背景が残る", bar.isScrolled)
    }

    @Test
    fun pullingPastTheTopOfAShrunkListWithRefresh() = refresh(""""onRefresh":{"type":"setState","path":"z","value":1},""")

    @Test
    fun pullingPastTheTopOfAShrunkList() = refresh("")

    /** 送った一覧の項目が無くなり、空の部品に替わったとき。 */
    @Test
    fun aScrolledListThatBecomesEmpty() = empties("")

    @Test
    fun aScrolledListWithAHeadThatBecomesEmpty() = empties(""""header":{"type":"text","props":{"text":"頭"}},""")

    private fun empties(head: String) {
        show(
            """{"type":"button","props":{"title":"空にする","height":40},"onTap":{"type":"setState","path":"xs","value":[]}},
            {"id":"o","type":"list","props":{"items":"$d{state.xs}","width":"fill","height":"fill"},$head
            "empty":{"type":"text","props":{"text":"空"}},"template":{"type":"text","props":{"text":"$d{item}","height":40}}}""",
        )
        drag(480f, 100f)
        assertTrue(bar.isScrolled)
        rule.onNodeWithText("空にする").performClick()
        rule.waitForIdle()
        rule.onNodeWithText("空").assertExists()
        assertFalse("空なのに背景が残る", bar.isScrolled)
    }

    /** 送った一覧が、部品ごと消えて別の部品に替わったとき（`async` の読み込み中・`visible`）。戻ってきた一覧は先頭から始まる。 */
    @Test
    fun aScrolledListThatIsReplaced() {
        show(
            """{"type":"button","props":{"title":"替える","height":40},"onTap":{"type":"setState","path":"gone","value":"$d{!state.gone}"}},
            {"type":"list","visible":"$d{!state.gone}","props":{"items":"$d{state.xs}","width":"fill","height":"fill"},
             "template":{"type":"text","props":{"text":"$d{item}","height":40}}},
            {"type":"text","visible":"$d{state.gone == true}","props":{"text":"読み込み中"}}""",
        )
        drag(480f, 100f)
        assertTrue(bar.isScrolled)
        rule.onNodeWithText("替える").performClick()
        rule.waitForIdle()
        rule.onNodeWithText("読み込み中").assertExists()
        assertFalse("一覧が無いのに背景が残る", bar.isScrolled)
        rule.onNodeWithText("替える").performClick()
        rule.waitForIdle()
        drag(480f, 300f)
        assertTrue(bar.isScrolled)
        // 保存から戻しても、送ったまま。
        tester.emulateSavedInstanceStateRestore()
        rule.waitForIdle()
        assertTrue(bar.isScrolled)
    }

    /** 送ったページから、先頭のままのページへめくると消え、戻ると付く。 */
    @Test
    fun aPagerOfListsFollowsTheShownPage() {
        show(
            """{"type":"button","props":{"title":"次","height":40},"onTap":{"type":"setState","path":"page","value":"$d{state.page == 2 ? 0 : 2}"}},
            {"type":"pager","props":{"items":[0,1,2],"bind":"page","width":"fill","height":"fill"},
             "template":{"type":"list","props":{"items":"$d{state.xs}","width":"fill","height":"fill"},
              "template":{"type":"text","props":{"text":"$d{item}","height":40}}}}""",
        )
        drag(480f, 100f)
        assertTrue(bar.isScrolled)
        rule.onNodeWithText("次").performClick()
        rule.waitForIdle()
        assertFalse(bar.isScrolled)
        rule.onNodeWithText("次").performClick()
        rule.waitForIdle()
        assertTrue(bar.isScrolled)
    }

    /** 送ったページから離れている間に中身が減り、先頭に戻っていたら、めくって戻っても付かない。 */
    @Test
    fun aPageThatShrankWhileAwayDoesNotScrollTheBar() {
        show(
            """{"type":"button","props":{"title":"三つにする","height":40},"onTap":{"type":"setState","path":"xs","value":${arr("x", 3)}}},
            {"type":"pager","props":{"items":[0,1],"width":"fill","height":"fill"},
             "template":{"type":"list","props":{"items":"$d{state.xs}","width":"fill","height":"fill"},
              "template":{"type":"text","props":{"text":"$d{item}","height":40}}}}""",
        )
        drag(480f, 200f)
        assertTrue(bar.isScrolled)
        turn(300f, 20f)
        assertFalse(bar.isScrolled)
        rule.onNodeWithText("三つにする").performClick()
        rule.waitForIdle()
        turn(20f, 300f)
        assertFalse("先頭なのに背景が付く", bar.isScrolled)
    }

    private fun turn(from: Float, to: Float) {
        rule.onNodeWithTag("host").performTouchInput {
            down(Offset(from, 300f))
            repeat(20) { moveBy(Offset((to - from) / 20, 0f), 16) }
            up()
        }
        rule.waitForIdle()
    }

    /** 外の scroll は先頭のまま、中の送った一覧だけが消えたとき。 */
    @Test
    fun aScrolledInnerListThatIsRemoved() {
        show(
            """{"type":"button","props":{"title":"消す","height":40},"onTap":{"type":"setState","path":"gone","value":true}},
            {"type":"scroll","props":{"width":"fill","height":"fill"},"children":[
              {"type":"list","visible":"$d{!state.gone}","props":{"items":"$d{state.xs}","width":"fill","height":200},
               "template":{"type":"text","props":{"text":"$d{item}","height":40}}},
              {"type":"text","props":{"text":"tail","height":1500}}]}""",
        )
        drag(300f, 150f)
        assertTrue(bar.isScrolled)
        rule.onNodeWithText("消す").performClick()
        rule.waitForIdle()
        assertFalse("外は先頭なのに背景が残る", bar.isScrolled)
    }
}
