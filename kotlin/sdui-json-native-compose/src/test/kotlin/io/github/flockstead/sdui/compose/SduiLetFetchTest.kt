package io.github.flockstead.sdui.compose

import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.action.SduiDataFetcher
import io.github.flockstead.sdui.core.document.SduiDocument
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * ノードの `data` の `request` が読む `let` は、取得を始めるときの `state` で評価し直す（仕様 11.1 節）。`setState` のすぐ後の取得は
 * 描き直しより先に走るので、画面ごと動かして見る。SwiftUI の `SduiLetFetchTests` と同じ項目。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class SduiLetFetchTest {
    @get:Rule
    val rule = createComposeRule()

    private val sent = mutableListOf<String?>()

    /** [body] を出して「変える」を押し、送った `request` を順に返す。 */
    private fun requests(body: String, components: String = "{}"): List<String?> {
        val document = SduiDocument.parse("""{"version":1,"state":{"q":"が"},"components":$components,"body":$body}""")
        assertEquals(emptyList<Any>(), document.issues)
        val fetcher = SduiDataFetcher {
            sent += it.stringValue
            JsonValue.Null
        }
        rule.setContent { SduiConfiguration(dataFetcher = fetcher) { SduiView(document) } }
        rule.waitForIdle()
        rule.onNodeWithText("変える").performClick()
        rule.waitForIdle()
        return sent
    }

    private fun button(actions: String = "") =
        """{"type":"button","props":{"title":"変える"},"onTap":[{"type":"setState","path":"q","value":"❤️"}$actions]}"""

    @Test
    fun reloadOnReadsTheNewValue() {
        val body = """{"type":"column","let":{"q":"${'$'}{state.q}"},"children":[${button()},
            {"type":"column","let":{"p":"${'$'}{let.q}!"},"data":{"s":{"request":"${'$'}{let.p}","reloadOn":["state.q"]}},"children":[]}]}"""
        assertEquals(listOf<String?>("が!", "❤️!"), requests(body))
    }

    @Test
    fun reloadRightAfterSetStateReadsTheNewValue() {
        val body = """{"type":"column","let":{"q":"${'$'}{state.q}"},"children":[
            {"type":"column","data":{"s":{"request":"${'$'}{let.q}"}},"children":[${button(""",{"type":"reload","source":"s"}""")}]}]}"""
        assertEquals(listOf<String?>("が", "❤️"), requests(body))
    }

    /** 部品の中で付けた名前も今の値で読む。使う所の名前は見えない（`null`）。 */
    @Test
    fun aNameInsideAComponentIsAlsoCurrent() {
        val components = """{"c":{"body":{"type":"column","let":{"p":"${'$'}{state.q}・${'$'}{let.q ?? '無い'}"},
            "data":{"s":{"request":"${'$'}{let.p}","reloadOn":["state.q"]}},"children":[]}}}"""
        val body = """{"type":"column","let":{"q":"外"},"children":[${button()},{"type":"@component/c"}]}"""
        assertEquals(listOf<String?>("が・無い", "❤️・無い"), requests(body, components))
    }

    /** 名前の値が変わっただけでは取得し直さない。 */
    @Test
    fun aChangedNameAloneDoesNotFetch() {
        val body = """{"type":"column","let":{"q":"${'$'}{state.q}"},"children":[${button()},
            {"type":"column","data":{"s":{"request":"${'$'}{let.q}"}},"children":[]}]}"""
        assertEquals(listOf<String?>("が"), requests(body))
    }
}
