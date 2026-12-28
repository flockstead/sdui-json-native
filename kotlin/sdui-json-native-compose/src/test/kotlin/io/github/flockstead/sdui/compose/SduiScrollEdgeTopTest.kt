package io.github.flockstead.sdui.compose

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.size
import androidx.compose.ui.Modifier
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.swipeUp
import androidx.compose.ui.unit.dp
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.action.SduiDataFetcher
import io.github.flockstead.sdui.core.document.SduiDocument
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * 中身が指でない動きで先頭に戻っても、`scrollEdge` のバーの背景が消える（仕様 1.4 節「スクロールの先頭にある間は透かす」。
 * SwiftUI は中身の位置で決める）。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w360dp-h640dp-mdpi")
class SduiScrollEdgeTopTest {
    @get:Rule
    val rule = createComposeRule()

    private val bar = SduiNavigationBarState()

    private val fetcher = SduiDataFetcher { request ->
        val sort = request["sort"]?.stringValue ?: "?"
        val items = (0 until 100).map { JsonValue.Object(mapOf("id" to JsonValue.Str("$sort-$it"), "name" to JsonValue.Str("$sort $it"))) }
        JsonValue.Object(mapOf("items" to JsonValue.Array(items)))
    }

    private fun render(content: String) {
        val document = SduiDocument.parse(
            """{"state":{"sort":"新着","all":true},
              "data":{"p":{"request":{"sort":"${'$'}{state.sort}"},"reloadOn":["state.sort"],"initial":{"items":[]}}},
              "body":{"type":"column","props":{"width":"fill","height":"fill"},"children":[
                {"type":"button","props":{"title":"安い順"},"onTap":{"type":"setState","path":"sort","value":"安い順"}},
                {"type":"button","props":{"title":"減らす"},"onTap":{"type":"setState","path":"all","value":false}},
                {"type":"button","props":{"title":"すぐ上へ"},"onTap":{"type":"scrollTo","target":"items","to":"top","animated":false}},
                {"type":"button","props":{"title":"上へ"},"onTap":{"type":"scrollTo","target":"items","to":"top"}},
                $content
              ]}}""",
        )
        rule.setContent {
            SduiConfiguration(dataFetcher = fetcher) {
                Box(Modifier.testTag("host").size(320.dp, 500.dp).nestedScroll(bar.nestedScrollConnection)) { SduiView(document, Modifier.fillMaxSize()) }
            }
        }
        rule.waitFor("最初の取得") { rule.shown("新着 0") }
    }

    /** 指で何画面分も先へ送る。 */
    private fun swipeFar() {
        repeat(6) { rule.onNodeWithTag("host").performTouchInput { swipeUp(startY = bottom - 10f, endY = top + 260f, durationMillis = 100) } }
        rule.waitFor("先へ動かない") { !rule.shown("新着 0") }
        assertTrue(bar.isScrolled)
    }

    private fun returns(content: String, button: String, first: String = "新着 0") {
        render(content)
        assertFalse(bar.isScrolled)
        swipeFar()
        rule.onNodeWithText(button).performClick()
        rule.waitFor("先頭が見えない") { rule.shown(first) }
        assertFalse("先頭にいるのに背景が残る", bar.isScrolled)
        // もう一度先へ送れば、また付く。
        if (button != "減らす") {
            rule.onNodeWithTag("host").performTouchInput { swipeUp(startY = bottom - 10f, endY = top + 260f, durationMillis = 100) }
            rule.waitForIdle()
            assertTrue(bar.isScrolled)
        }
    }

    @Test
    fun jumpingAListToTheTop() = returns(LIST, "すぐ上へ")

    @Test
    fun animatingAListToTheTop() = returns(LIST, "上へ")

    @Test
    fun jumpingAGridToTheTop() = returns(GRID, "すぐ上へ")

    @Test
    fun jumpingAScrollToTheTop() = returns(SCROLL, "すぐ上へ")

    /** 並べ替え・絞り込みで `request` が替わり、一覧が先頭に戻ったとき。 */
    @Test
    fun aListThatReturnsForANewRequest() = returns(LIST, "安い順", first = "安い順 0")

    @Test
    fun aGridThatReturnsForANewRequest() = returns(GRID, "安い順", first = "安い順 0")

    /** 中身が減って、先頭に詰められたとき。 */
    @Test
    fun aScrollWhoseContentShrinks() = returns(SCROLL, "減らす")

    private companion object {
        const val ITEMS = """"items":"${'$'}{data.p.value.items}""""
        const val TEMPLATE = """"template":{"type":"text","props":{"text":"${'$'}{item.name}","height":60}}"""
        const val LIST = """{"id":"items","type":"list","props":{$ITEMS,"key":"id","width":"fill","height":"fill"},$TEMPLATE}"""
        const val GRID = """{"id":"items","type":"grid","props":{$ITEMS,"columns":2,"key":"id","width":"fill","height":"fill"},$TEMPLATE}"""
        const val SCROLL = """{"id":"items","type":"scroll","props":{"width":"fill","height":"fill"},"children":[
            {"type":"text","props":{"text":"新着 0","height":60}},
            {"type":"list","visible":"${'$'}{state.all}","props":{$ITEMS,"key":"id","width":"fill"},
             "template":{"type":"text","props":{"text":"行 ${'$'}{item.name}","height":60}}}]}"""
    }
}
