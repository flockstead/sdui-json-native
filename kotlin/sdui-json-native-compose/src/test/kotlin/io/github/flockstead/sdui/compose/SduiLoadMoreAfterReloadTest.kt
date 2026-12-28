package io.github.flockstead.sdui.compose

import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.hasScrollAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollToNode
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.action.SduiDataFetcher
import io.github.flockstead.sdui.core.document.SduiDocument
import kotlinx.coroutines.awaitCancellation
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** 続きを読んだ一覧で並びを替えて最初のページに戻っても、末尾が見えていれば続きを読む（仕様 14.1 節の `onEndReached`）。 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w360dp-h640dp-mdpi")
class SduiLoadMoreAfterReloadTest {
    @get:Rule
    val rule = createComposeRule()

    @Test
    fun theNextPageIsReadAfterChangingTheSort() = check(stuckPage = null)

    /** 続きを取得している間に並びを替えると、その取得は取り消されるが、替えた後の続きは読む（仕様 11.2 節）。 */
    @Test
    fun theNextPageIsReadAfterChangingTheSortWhileReadingIt() = check(stuckPage = "a1")

    /** [stuckPage] の返事は来ない。 */
    private fun check(stuckPage: String?) {
        val pages = mutableListOf<String>()
        val fetcher = SduiDataFetcher { request ->
            val sort = request["sort"]?.stringValue
            val page = (request["page"] as JsonValue.Number).value.toInt()
            pages += "$sort$page"
            if ("$sort$page" == stuckPage) awaitCancellation()
            // 1 ページ 10 件。最初のページは、枠（高さ 400）に 8 件見えて、末尾の範囲（5 件）に入っている。
            val items = (page * 10 until page * 10 + 10).map { JsonValue.Object(mapOf("id" to JsonValue.Str("$it"))) }
            JsonValue.Object(mapOf("items" to JsonValue.Array(items), "hasMore" to JsonValue.Bool(page == 0)))
        }
        val document = SduiDocument.parse(
            """{"state":{"sort":"a"},"data":{"feed":{"request":{"sort":"§{state.sort}","page":"§{page.index}"},"reloadOn":["state.sort"],
                "paging":{"items":"items","hasMore":"hasMore"}}},
              "body":{"type":"column","children":[
                {"type":"button","props":{"title":"並べ替え"},"onTap":{"type":"setState","path":"sort","value":"b"}},
                {"type":"list","props":{"items":"§{data.feed.value.items}","key":"id","width":"fill","height":400},
                 "onEndReached":{"type":"loadMore","source":"feed"},
                 "template":{"type":"text","props":{"text":"§{state.sort}-§{item.id}","height":50}}}
              ]}}""".replace('§', '$'),
        )
        rule.setContent { SduiConfiguration(dataFetcher = fetcher) { SduiView(document) } }
        rule.waitForIdle()
        assertEquals(listOf("a0", "a1"), pages)

        rule.onNodeWithText("並べ替え").performClick()
        rule.waitForIdle()
        assertEquals(listOf("a0", "a1", "b0", "b1"), pages)
        rule.onNode(hasScrollAction()).performScrollToNode(hasText("b-19"))
        rule.onNodeWithText("b-19").assertIsDisplayed()
    }
}
