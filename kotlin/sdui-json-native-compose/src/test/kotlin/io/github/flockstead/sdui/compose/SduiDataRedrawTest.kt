package io.github.flockstead.sdui.compose

import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import io.github.flockstead.sdui.core.SduiIssue
import io.github.flockstead.sdui.core.document.SduiDocument
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * 画面の `data` が変わったときは、変わったデータソースの名前を読むノードだけを描き直す（仕様 2.2 節。SwiftUI の
 * `SduiDataRedrawTests` の `testReloadRedrawsOnlyReaders` と同じ項目）。モデルの合図の進み方は [SduiDataRevisionTest]。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class SduiDataRedrawTest {
    @get:Rule
    val rule = createComposeRule()

    /**
     * 1 つのデータソースを読み直すと、それを読む部品と、その名前を `source` に書いた `async` だけが描き直し、ほかのデータソースを
     * 読む部品・何も読まない部品は描き直さない。ノードの `data` の中で画面の `data` を読む部品は、ノードの値を残したまま新しい値で描く。
     */
    @Test
    fun reloadRedrawsOnlyReaders() {
        val document = SduiDocument.parse(
            """
            {"data":{"feed":{"request":{"path":"feed"}},"other":{"request":{"path":"other"}}},
             "body":{"type":"column","children":[
              {"type":"probe","props":{"label":"feed: ${'$'}{data.feed.value}"}},
              {"type":"counter"},
              {"type":"probe","props":{"label":"other: ${'$'}{data.other.value}"}},
              {"type":"async","source":"feed","loading":{"type":"probe","props":{"label":"読み込み中"}},
               "content":{"type":"probe","props":{"label":"中身"}}},
              {"type":"column","data":{"detail":{"request":{"path":"detail"}}},"children":[
               {"type":"probe","props":{"label":"中: ${'$'}{data.feed.value} / ${'$'}{data.detail.value}"}}]},
              {"type":"trigger","onTap":[{"type":"reload","source":"feed"}]}
            ]}}
            """.trimIndent(),
        )
        val log = DrawLog()
        val seen = log.seen
        val fetcher = PathCountingFetcher()
        val issues = mutableListOf<SduiIssue>()
        rule.setContent {
            SduiConfiguration(dataFetcher = fetcher, issueReporter = { issues += it }, components = log.components) { SduiView(document) }
        }
        fun waitFor(condition: () -> Boolean) = rule.waitFor({ "seen=$seen counts=$fetcher issues=${issues.map { it.key }}" }, condition)
        waitFor { "feed: feed 1❤️" in seen && "other: other 1❤️" in seen && "中身" in seen && "中: feed 1❤️ / detail 1❤️" in seen }
        rule.waitForIdle()
        val before = log.draws
        val othersBefore = log.count("other: ")

        rule.onNodeWithText("押す").performClick()
        // ノードの data の中の部品も、画面の feed を今の値で、ノードの detail はそのまま読む。
        waitFor { "feed: feed 2❤️" in seen && "中: feed 2❤️ / detail 1❤️" in seen }
        rule.waitForIdle()
        assertEquals(before, log.draws)
        assertEquals(othersBefore, log.count("other: "))
    }

    /**
     * ノードの `data` を読み直すと、その名前を読む部品だけが描き直し、同じノードの中の何も読まない部品・画面の `data` を読む部品・
     * 外の部品は描き直さない（前は画面ごと描き直していた。SwiftUI の `testNodeDataReloadRedrawsOnlyReaders` と同じ項目）。
     */
    @Test
    fun nodeDataReloadRedrawsOnlyReaders() {
        val document = SduiDocument.parse(
            """
            {"data":{"feed":{"request":{"path":"feed"}}},
             "body":{"type":"column","children":[
              {"type":"probe","props":{"label":"feed: ${'$'}{data.feed.value}"}},
              {"type":"counter"},
              {"type":"column","data":{"detail":{"request":{"path":"detail"}},"メモ":{"request":{"path":"memo"}}},"children":[
               {"type":"probe","props":{"label":"中: ${'$'}{data.detail.value}"}},
               {"type":"probe","props":{"label":"メモ: ${'$'}{data['メモ'].value}"}},
               {"type":"async","source":"detail","loading":{"type":"probe","props":{"label":"読み込み中"}},
                "content":{"type":"probe","props":{"label":"中身"}}},
               {"type":"counter"},
               {"type":"trigger","onTap":[{"type":"reload","source":"detail"}]}]}
            ]}}
            """.trimIndent(),
        )
        val log = DrawLog()
        val seen = log.seen
        val fetcher = PathCountingFetcher()
        rule.setContent {
            SduiConfiguration(dataFetcher = fetcher, components = log.components) { SduiView(document) }
        }
        fun waitFor(condition: () -> Boolean) = rule.waitFor({ "seen=$seen counts=$fetcher" }, condition)
        waitFor { "feed: feed 1❤️" in seen && "中: detail 1❤️" in seen && "メモ: memo 1❤️" in seen && "中身" in seen }
        rule.waitForIdle()
        val before = log.draws
        val feedsBefore = log.count("feed: ")
        val memosBefore = log.count("メモ: ")

        rule.onNodeWithText("押す").performClick()
        waitFor { "中: detail 2❤️" in seen }
        rule.waitForIdle()
        assertEquals(before, log.draws)
        assertEquals(feedsBefore, log.count("feed: "))
        assertEquals(memosBefore, log.count("メモ: "))
    }

    /**
     * 購読の後に初めて出るノード（`visible` で後から出す）の `data` も、取得前の値で描き、取得した値に描き直す
     * （画面ごとの描き直しに頼らない。SwiftUI の `testNodeDataShownLaterIsDrawn` と同じ項目）。
     */
    @Test
    fun nodeDataShownLaterIsDrawn() {
        val document = SduiDocument.parse(
            """
            {"state":{"shown":false},
             "body":{"type":"column","children":[
              {"type":"column","visible":"${'$'}{state.shown}","data":{"detail":{"request":{"path":"detail"},"initial":"待ち"}},"children":[
               {"type":"probe","props":{"label":"中: ${'$'}{data.detail.value ?? data.detail}"}}]},
              {"type":"trigger","onTap":[{"type":"setState","path":"shown","value":true}]}
            ]}}
            """.trimIndent(),
        )
        val log = DrawLog()
        val seen = log.seen
        val fetcher = PathCountingFetcher()
        rule.setContent {
            SduiConfiguration(dataFetcher = fetcher, components = log.components) { SduiView(document) }
        }
        fun waitFor(condition: () -> Boolean) = rule.waitFor({ "seen=$seen counts=$fetcher" }, condition)
        rule.waitForIdle()
        assertEquals(false, seen.any { it.startsWith("中: ") })
        rule.onNodeWithText("押す").performClick()
        waitFor { "中: detail 1❤️" in seen }
    }
}
