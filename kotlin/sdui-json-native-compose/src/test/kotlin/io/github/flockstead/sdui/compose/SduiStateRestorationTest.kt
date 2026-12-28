package io.github.flockstead.sdui.compose

import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.hasScrollToIndexAction
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.junit4.StateRestorationTester
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollToIndex
import androidx.compose.ui.test.performTextInput
import androidx.lifecycle.ViewModelStore
import androidx.lifecycle.ViewModelStoreOwner
import androidx.lifecycle.viewmodel.compose.LocalViewModelStoreOwner
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.SduiIssue
import io.github.flockstead.sdui.core.action.SduiDataFetcher
import io.github.flockstead.sdui.core.document.SduiDocument
import io.github.flockstead.sdui.core.document.SduiMemoryScreenCache
import kotlinx.coroutines.awaitCancellation
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * プロセスの作り直しで `state` を戻す（仕様 2.1 節）。ViewModel（画面のモデル）も消えた後に、保存した状態から作り直す。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class SduiStateRestorationTest {
    @get:Rule
    val rule = createComposeRule()

    private fun document(initial: Int, label: String = "n=", extra: String = "") = SduiDocument.parse(
        """
        {"version": 1, "state": {"n": $initial, "name": "たろう❤️"$extra}, "body": {"type": "column", "children": [
          {"type": "text", "props": {"text": "$label${'$'}{state.n} ${'$'}{state.name}"}},
          {"type": "button", "props": {"title": "add"}, "onTap": {"type": "setState", "path": "n", "value": "${'$'}{state.n + 1}"}}
        ]}}
        """,
    )

    private class Owner : ViewModelStoreOwner {
        override val viewModelStore = ViewModelStore()
    }

    @Test
    fun stateComesBackAfterTheProcessIsRecreated() {
        val tester = StateRestorationTester(rule)
        var owner = Owner()
        tester.setContent {
            CompositionLocalProvider(LocalViewModelStoreOwner provides owner) {
                SduiConfiguration { SduiView(document(0)) }
            }
        }
        rule.onNodeWithText("add").performClick()
        rule.onNodeWithText("add").performClick()
        rule.onNodeWithText("n=2 たろう❤️").assertExists()
        // プロセスが消えた: ViewModel も消え、保存した状態だけが残る。
        rule.runOnIdle {
            owner.viewModelStore.clear()
            owner = Owner()
        }
        tester.emulateSavedInstanceStateRestore()
        rule.onNodeWithText("n=2 たろう❤️").assertExists()
    }

    /**
     * 送信の返事を待っている間にプロセスが作り直されたら、送信中の印は書く前に戻し、もう一度押せる。列は続かないので、
     * 印のまま戻すと、消す人がいない。入力した値と、書き直さない値は残す。
     */
    @Test
    fun aSendingMarkIsNotLeftBehindWhenTheProcessIsRecreated() {
        val document = SduiDocument.parse(
            """{"state": {"busy": false, "step": 1, "name": ""}, "body": {"type": "column", "children": [
              {"type": "textField", "props": {"bind": "name"}},
              {"type": "text", "props": {"text": "手順 ${'$'}{state.step} ${'$'}{state.busy ? '送信中' : '送信できる'}"}},
              {"type": "button", "props": {"title": "送る", "enabled": "${'$'}{!state.busy}"}, "onTap": {
                "do": [{"type": "setState", "path": "step", "value": "${'$'}{state.step + 1}"}, {"type": "setState", "path": "busy", "value": true},
                  {"type": "request", "request": {"path": "send"}}],
                "finally": [{"type": "setState", "path": "busy", "value": false}]}}]}}""",
        )
        val tester = StateRestorationTester(rule)
        var owner = Owner()
        var sent = 0
        val fetcher = SduiDataFetcher {
            sent += 1
            awaitCancellation()
        }
        tester.setContent {
            CompositionLocalProvider(LocalViewModelStoreOwner provides owner) {
                SduiConfiguration(dataFetcher = fetcher) { SduiView(document) }
            }
        }
        rule.onNode(hasSetTextAction()).performTextInput("山田か\u3099")
        rule.onNodeWithText("送る").performClick()
        rule.onNodeWithText("手順 2 送信中").assertExists()
        // 保存してから、プロセスが消える。
        rule.runOnIdle { owner = Owner() }
        tester.emulateSavedInstanceStateRestore()
        rule.onNodeWithText("手順 2 送信できる").assertExists()
        rule.onNodeWithText("山田か\u3099").assertExists()
        rule.onNodeWithText("送る").performClick()
        rule.onNodeWithText("手順 3 送信中").assertExists()
        assertEquals(2, sent)
    }

    /** サーバが画面を変えた（初めの state が違う）ときは、前の値を戻さず、初めから描く（報告しない）。 */
    @Test
    fun aChangedDocumentStartsFromItsInitialState() {
        val tester = StateRestorationTester(rule)
        val issues = mutableListOf<SduiIssue>()
        var owner = Owner()
        var initial = 0
        tester.setContent {
            CompositionLocalProvider(LocalViewModelStoreOwner provides owner) {
                SduiConfiguration(issueReporter = { issues += it }) { SduiView(document(initial)) }
            }
        }
        rule.onNodeWithText("add").performClick()
        rule.onNodeWithText("n=1 たろう❤️").assertExists()
        rule.runOnIdle {
            owner.viewModelStore.clear()
            owner = Owner()
            initial = 10
        }
        tester.emulateSavedInstanceStateRestore()
        rule.onNodeWithText("n=10 たろう❤️").assertExists()
        assertEquals(emptyList<SduiIssue>(), issues)
    }

    /** スクロールの位置は、文書が同じときだけ戻す。初めの `state` が変わった・同じでも別の文書になったら先頭から。 */
    @Test
    fun theScrollPositionComesBackOnlyForTheSameDocument() {
        val tester = StateRestorationTester(rule)
        var document = longList(0, "行")
        tester.setContent {
            CompositionLocalProvider(LocalViewModelStoreOwner provides remember { Owner() }) {
                SduiConfiguration { SduiView(document) }
            }
        }
        for ((next, row) in listOf(longList(0, "行") to "行 30 0", longList(1, "行") to "行 0 1", longList(1, "別") to "別 0 1")) {
            rule.onNode(hasScrollToIndexAction()).performScrollToIndex(30)
            rule.runOnIdle { document = next }
            tester.emulateSavedInstanceStateRestore()
            rule.onNodeWithText(row).assertExists()
        }
    }

    /**
     * キャッシュの画面を出した後に取得した画面に替わってから、プロセスが作り直されても（キャッシュは新しいほう）、`state` も
     * スクロールの位置も戻る。
     */
    @Test
    fun aScreenReplacedByTheNetworkComesBackAfterTheProcessIsRecreated() {
        val tester = StateRestorationTester(rule)
        val request = JsonValue.parse("""{"screen": "a"}""")
        val cache = SduiMemoryScreenCache()
        var network = longListJson(0, "古い")
        val fetcher = SduiDataFetcher { JsonValue.parse(network) }
        tester.setContent {
            CompositionLocalProvider(LocalViewModelStoreOwner provides remember { Owner() }) {
                SduiConfiguration(dataFetcher = fetcher) { SduiScreenView(request, cache = cache) }
            }
        }
        rule.waitUntil(2_000) { rule.onAllNodesWithText("古い 0 0").fetchSemanticsNodes().isNotEmpty() }
        // 次の起動は、古いキャッシュを出してから新しい画面に替わる。
        network = longListJson(0, "新しい")
        tester.emulateSavedInstanceStateRestore()
        rule.waitUntil(2_000) { rule.onAllNodesWithText("新しい 0 0").fetchSemanticsNodes().isNotEmpty() }
        rule.onNodeWithText("新しい 0 0").performClick()
        rule.onNode(hasScrollToIndexAction()).performScrollToIndex(30)
        rule.onNodeWithText("新しい 30 1").assertExists()
        tester.emulateSavedInstanceStateRestore()
        rule.waitUntil(2_000) { rule.onAllNodesWithText("新しい 30 1").fetchSemanticsNodes().isNotEmpty() }
    }

    private fun longList(initial: Int, name: String) = SduiDocument.parse(longListJson(initial, name))

    /** 60 行の一覧。行を押すと `n` を 1 増やす。 */
    private fun longListJson(initial: Int, name: String) = """
        {"version": 1, "state": {"n": $initial}, "body": {"type": "list", "props": {"items": [${(0..60).joinToString()}], "width": "fill", "height": "fill"},
          "template": {"type": "text", "props": {"text": "$name ${'$'}{item} ${'$'}{state.n}", "height": 60},
            "onTap": {"type": "setState", "path": "n", "value": "${'$'}{state.n + 1}"}}}}
    """

    /**
     * 上に画面を積んだ（前の画面は外れて保存された）後でプロセスが消えても、戻ると state が戻る。
     * 外れるときの保存は、`SduiView` の後始末より後に走るので、保存の登録を外すのを遅らせている。
     */
    @Test
    fun stateComesBackWhenTheProcessDiesWhileAnotherScreenIsOnTop() = dieWhileAnotherScreenIsOnTop(document(0))

    /** 長い `state` は縮めて保存する（`SduiSavedText`）。本物の保存先に入り、同じように戻る。 */
    @Test
    fun aLongStateComesBackWhenTheProcessDiesWhileAnotherScreenIsOnTop() =
        dieWhileAnotherScreenIsOnTop(document(0, extra = ""","note":"${"がぎぐ❤️".repeat(200)}""""))

    private fun dieWhileAnotherScreenIsOnTop(document: SduiDocument) {
        val tester = StateRestorationTester(rule)
        var owner = Owner()
        var screen by mutableStateOf("first")
        tester.setContent {
            val saveable = rememberSaveableStateHolder()
            CompositionLocalProvider(LocalViewModelStoreOwner provides owner) {
                SduiConfiguration {
                    saveable.SaveableStateProvider(screen) {
                        if (screen == "first") SduiView(document) else BasicText("second")
                    }
                }
            }
        }
        rule.onNodeWithText("add").performClick()
        rule.onNodeWithText("n=1 たろう❤️").assertExists()
        rule.runOnIdle { screen = "second" }
        rule.onNodeWithText("second").assertExists()
        rule.runOnIdle {
            owner.viewModelStore.clear()
            owner = Owner()
        }
        tester.emulateSavedInstanceStateRestore()
        rule.onNodeWithText("second").assertExists()
        rule.runOnIdle { screen = "first" }
        rule.onNodeWithText("n=1 たろう❤️").assertExists()
    }

    /** 回転（ViewModel は残る）でドキュメントが替わったら、初めの state が同じでも前の値を戻さない（仕様 2.1 節）。 */
    @Test
    fun aDocumentReplacedOnRotationStartsFromItsInitialState() {
        val tester = StateRestorationTester(rule)
        val owner = Owner()
        var label = "n="
        tester.setContent {
            CompositionLocalProvider(LocalViewModelStoreOwner provides owner) {
                SduiConfiguration { SduiView(document(0, label)) }
            }
        }
        rule.onNodeWithText("add").performClick()
        rule.onNodeWithText("n=1 たろう❤️").assertExists()
        rule.runOnIdle { label = "count=" }
        tester.emulateSavedInstanceStateRestore()
        rule.onNodeWithText("count=0 たろう❤️").assertExists()
    }

    /** 保存の上限（65,536 バイト）を超える state は保存せず、報告する（保存のたびに重ねず、画面ごとに 1 回）。 */
    @Test
    fun aTooLargeStateIsReportedOnce() {
        val tester = StateRestorationTester(rule)
        val issues = mutableListOf<SduiIssue>()
        val owner = Owner()
        // "あ" は UTF-8 で 3 バイト。22,000 字で上限を超える。
        val big = ", \"big\": \"" + "あ".repeat(22_000) + "\""
        tester.setContent {
            CompositionLocalProvider(LocalViewModelStoreOwner provides owner) {
                SduiConfiguration(issueReporter = { issues += it }) { SduiView(document(0, extra = big)) }
            }
        }
        rule.onNodeWithText("add").performClick()
        rule.onNodeWithText("n=1 たろう❤️").assertExists()
        tester.emulateSavedInstanceStateRestore()
        tester.emulateSavedInstanceStateRestore()
        rule.onNodeWithText("n=1 たろう❤️").assertExists()
        rule.waitForIdle()
        assertEquals(listOf("invalidState@state"), issues.map { it.key })
    }
}
