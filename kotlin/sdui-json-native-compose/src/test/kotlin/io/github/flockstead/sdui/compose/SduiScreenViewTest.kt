package io.github.flockstead.sdui.compose

import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.assertIsFocused
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.StateRestorationTester
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.swipeUp
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.SduiIssue
import io.github.flockstead.sdui.core.action.SduiDataFetcher
import io.github.flockstead.sdui.core.action.SduiError
import io.github.flockstead.sdui.core.component.SduiAsyncPhase
import io.github.flockstead.sdui.core.document.SduiComponentLibrary
import io.github.flockstead.sdui.core.document.SduiDocument
import io.github.flockstead.sdui.core.document.SduiMemoryScreenCache
import io.github.flockstead.sdui.core.document.SduiScreenCache
import io.github.flockstead.sdui.core.document.SduiScreenCacheEntry
import io.github.flockstead.sdui.core.document.SduiScreenLoader
import io.github.flockstead.sdui.core.expression.SduiLocale
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.cancel
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * `SduiScreenView` が、アプリの fetcher で画面を取得して描き、無ければプレースホルダ・フォールバックを描くこと。
 * 出すものの決め方はコアのテスト（`ScreenLoaderTest`）で確かめるので、ここではつなぎ方を見る。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class SduiScreenViewTest {
    @get:Rule
    val rule = createComposeRule()

    private val request = JsonValue.parse("""{"screen": "ホーム"}""")
    private val network = JsonValue.parse("""{"body": {"type": "text", "props": {"text": "取得 が ❤️"}}}""")
    private val bundled = JsonValue.parse("""{"body": {"type": "text", "props": {"text": "同梱"}}}""")

    @Test
    fun fetchesAndRendersTheDocument() {
        val seen = mutableListOf<JsonValue>()
        val fetcher = SduiDataFetcher { seen += it; network }
        rule.setContent {
            SduiConfiguration(dataFetcher = fetcher) { SduiScreenView(request) }
        }
        rule.waitUntil(2_000) { rule.shown("取得 が ❤️") }
        assertEquals(listOf(request), seen)
    }

    /** 渡した部品の束を、取得した画面のパースに使う。束が中身で同じなら読み込み役はそのまま、違えば作り直してパースし直す。 */
    @Test
    fun componentLibraryIsUsedAndComparedByValue() {
        fun library(suffix: String) = SduiComponentLibrary.parse(
            """{"version": 1, "components": {"greeting": {"args": {"name": "名無し"},
              "body": {"type": "text", "props": {"text": "${'$'}{args.name} が ❤️ $suffix"}}}}}""",
        )
        val screen = JsonValue.parse("""{"body": {"type": "@component/greeting", "args": {"name": "ゆき"}}}""")
        var calls = 0
        val fetcher = SduiDataFetcher { calls += 1; screen }
        var current by mutableStateOf(library("1"))
        rule.setContent {
            SduiConfiguration(dataFetcher = fetcher) { SduiScreenView(request, componentLibrary = current) }
        }
        rule.waitUntil(2_000) { rule.shown("ゆき が ❤️ 1") }
        // 同じ JSON から読み直した束は等しいので、取得し直さない。
        current = library("1")
        rule.waitForIdle()
        assertEquals(1, calls)
        current = library("2")
        rule.waitUntil(2_000) { rule.shown("ゆき が ❤️ 2") }
        assertEquals(2, calls)
    }

    /**
     * キャッシュの画面を触った（押した・打った）後に、取得し直した違う画面が届いても、入力した値を失わないよう替えない（仕様 3 節の `touched`）。
     * 触っていなければ替える（画面が出たときの `onAppear` は、触ったことにしない）。
     */
    @Test
    fun aTouchedScreenIsNotReplacedByTheRevalidation() {
        val old = JsonValue.parse(
            """{"state": {"name": "", "count": 0, "seen": 0}, "body": {"type": "column",
              "onAppear": {"type": "setState", "path": "seen", "value": 1}, "children": [
              {"type": "text", "props": {"text": "控え ${'$'}{state.count}"}},
              {"type": "button", "props": {"title": "足す"}, "onTap": {"type": "setState", "path": "count", "value": "${'$'}{state.count + 1}"}},
              {"type": "textField", "props": {"bind": "name", "placeholder": "名前"}},
              {"type": "own"}, {"type": "inner"}]}}""",
        )
        // own はイベントの列の無い部品、inner は別の画面を読んで描く部品（触ると、外側の画面も触ったことになる）。
        val nodes = mutableMapOf<String, SduiCustomNode>()
        val keep: SduiComponentBuilder = { node -> SideEffect { nodes[node.type] = node } }
        val components = SduiComponents(
            mapOf(
                "own" to keep,
                "innerOwn" to keep,
                "inner" to { _ -> SduiScreenView(JsonValue.parse("""{"screen": "中"}""")) },
            ),
        )
        val inner = JsonValue.parse("""{"body": {"type": "innerOwn"}}""")
        var touch by mutableStateOf<String?>(null)
        var reply = CompletableDeferred<JsonValue>()
        val written = mutableListOf<JsonValue>()
        rule.setContent {
            // 触り方ごとに、初めから出し直す。
            if (touch != null) {
                key(touch) {
                    val cache = remember {
                        object : SduiScreenCache {
                            override suspend fun read(request: JsonValue) = SduiScreenCacheEntry(old, 0)
                            override suspend fun write(request: JsonValue, document: JsonValue) { written += document }
                        }
                    }
                    val fetcher = remember { SduiDataFetcher { if (it == request) reply.await() else inner } }
                    SduiConfiguration(dataFetcher = fetcher, components = components) { SduiScreenView(request, cache = cache) }
                }
            }
        }
        for (way in listOf("", "tap", "type", "own", "innerOwn")) {
            reply = CompletableDeferred()
            nodes.clear()
            written.clear()
            touch = way
            rule.waitUntil(2_000) { rule.shown("控え 0") }
            when (way) {
                "tap" -> {
                    rule.onNodeWithText("足す").performClick()
                    rule.waitUntil(2_000) { rule.shown("控え 1") }
                }
                "type" -> {
                    rule.onNode(hasSetTextAction()).performTextInput("山田か\u3099")
                    rule.waitUntil(2_000) { rule.shown("山田か\u3099") }
                }
            }
            rule.waitUntil(2_000) { nodes.size == 2 }
            rule.runOnIdle { nodes[way]?.fire("onChange") }
            reply.complete(network)
            rule.waitUntil(2_000) { written.size == 1 }
            rule.waitForIdle()
            assertEquals(way, way == "", rule.shown("取得 か\u3099 ❤️"))
            assertEquals(way, way == "tap", rule.shown("控え 1"))
            assertEquals(way, way == "type", rule.shown("山田か\u3099"))
        }
    }

    /**
     * キャッシュの画面を流した・欄を選んだだけの間に、違う画面が届いても、見ている間は替えない（先頭へ戻らない・キーボードが閉じない）。
     * 消えてもう一度出たら、取得し直して替える。指が触れていなければ、届いたらすぐ替える。
     */
    @Test
    fun aScreenUnderAFingerIsReplacedWhenShownAgain() {
        val old = JsonValue.parse(
            """{"state": {"name": ""}, "body": {"type": "scroll", "children": [
              {"type": "text", "props": {"text": "控え"}}, {"type": "textField", "props": {"bind": "name"}},
              {"type": "stack", "props": {"height": 3000}}]}}""",
        )
        var way by mutableStateOf("")
        var visible by mutableStateOf(false)
        val replies = mutableListOf<CompletableDeferred<JsonValue>>()
        rule.setContent {
            key(way) {
                val cache = remember {
                    object : SduiScreenCache {
                        override suspend fun read(request: JsonValue) = SduiScreenCacheEntry(old, 0)
                        override suspend fun write(request: JsonValue, document: JsonValue) = Unit
                    }
                }
                val fetcher = remember { SduiDataFetcher { CompletableDeferred<JsonValue>().also { replies += it }.await() } }
                // 選んでいないタブと同じ：残したまま、見えないことにする。
                val visibility = if (visible) SduiScreenVisibility.SHOWN else SduiScreenVisibility.HIDDEN
                CompositionLocalProvider(LocalSduiScreenVisibility provides visibility) {
                    SduiConfiguration(dataFetcher = fetcher) { SduiScreenView(request, cache = cache) }
                }
            }
        }
        for (next in listOf("none", "scroll", "focus")) {
            replies.clear()
            visible = false
            way = next
            rule.waitForIdle()
            visible = true
            rule.waitForIdle()
            when (next) {
                "scroll" -> rule.onRoot().performTouchInput { swipeUp() }
                "focus" -> rule.onNode(hasSetTextAction()).performClick()
            }
            rule.waitForIdle()
            replies.single().complete(network)
            rule.waitForIdle()
            assertEquals(next, next == "none", rule.shown("取得 か\u3099 ❤️"))
            if (next == "none") continue
            if (next == "focus") rule.onNode(hasSetTextAction()).assertIsFocused()
            visible = false
            rule.waitForIdle()
            visible = true
            rule.waitForIdle()
            replies.last().complete(network)
            rule.waitForIdle()
            assertEquals(next, 2, replies.size)
            assertEquals(next, true, rule.shown("取得 か\u3099 ❤️"))
        }
    }

    /** プロセスの作り直しの後に、初めの値と違う `state` を戻した画面は、触った後の画面として始める（戻した入力を失わない）。 */
    @Test
    fun aRestoredScreenIsNotReplacedByTheRevalidation() {
        val old = JsonValue.parse("""{"state": {"name": ""}, "body": {"type": "text", "props": {"text": "控え"}}}""")
        for ((restored, kept) in listOf(null to false, """{"name": ""}""" to false, """{"name": "山田か\u3099"}""" to true)) {
            val scope = CoroutineScope(Dispatchers.Unconfined)
            val reply = CompletableDeferred<JsonValue>()
            val loader = SduiScreenLoader(
                request, SduiDataFetcher { reply.await() }, scope,
                cache = object : SduiScreenCache {
                    override suspend fun read(request: JsonValue) = SduiScreenCacheEntry(old, 0)
                    override suspend fun write(request: JsonValue, document: JsonValue) = Unit
                },
            )
            loader.start()
            val document = checkNotNull(loader.snapshot.value.document)
            val model = SduiScreenModel(document, JsonValue.Null, scope, restoredState = restored?.let(JsonValue::parse))
            model.screenTouch = SduiScreenTouch(loader, null)
            reply.complete(network)
            assertEquals(restored, if (kept) 1 else 2, loader.snapshot.value.documentRevision)
            scope.cancel()
        }
    }

    /** 取得している間は `LOADING` のプレースホルダを描く。 */
    @Test
    fun placeholderShowsLoading() {
        val fetcher = SduiDataFetcher { awaitCancellation() }
        rule.setContent {
            SduiConfiguration(dataFetcher = fetcher, asyncPlaceholder = { phase, _ -> BasicText("phase=${phase.rawValue}") }) {
                SduiScreenView(request)
            }
        }
        rule.waitUntil(2_000) { rule.shown("phase=loading") }
    }

    /** 何も出せずに失敗したら `ERROR` のプレースホルダを描く。 */
    @Test
    fun placeholderShowsError() {
        val fetcher = SduiDataFetcher { throw SduiError("offline") }
        rule.setContent {
            SduiConfiguration(dataFetcher = fetcher, asyncPlaceholder = { phase, _ -> BasicText("phase=${phase.rawValue}") }) {
                SduiScreenView(request)
            }
        }
        rule.waitUntil(2_000) { rule.shown("phase=error") }
    }

    /** `ERROR` に渡る `retry` で取得し直し、成功したら画面を描く。 */
    @Test
    fun retryFetchesAgain() {
        var calls = 0
        val fetcher = SduiDataFetcher { if (++calls == 1) throw SduiError("offline") else network }
        var retry: (() -> Unit)? = null
        rule.setContent {
            SduiConfiguration(
                dataFetcher = fetcher,
                asyncPlaceholder = { phase, again ->
                    if (phase == SduiAsyncPhase.ERROR) SideEffect { retry = again }
                    BasicText("phase=${phase.rawValue}")
                },
            ) { SduiScreenView(request) }
        }
        rule.waitUntil(2_000) { rule.shown("phase=error") }
        rule.runOnIdle { retry?.invoke() }
        rule.waitUntil(2_000) { rule.shown("取得 か\u3099 ❤️") }
        assertEquals(2, calls)
    }

    /** 選んでいないタブ（残しているだけ）から戻ったら、出し直したときと同じく、失敗していた取得をやり直す（iOS と同じ）。 */
    @Test
    fun comingBackFromAnotherTabFetchesAgainAfterAFailure() {
        var calls = 0
        val fetcher = SduiDataFetcher { if (++calls == 1) throw SduiError("offline") else network }
        var visibility by mutableStateOf(SduiScreenVisibility.SHOWN)
        rule.setContent {
            SduiConfiguration(dataFetcher = fetcher, asyncPlaceholder = { phase, _ -> BasicText("phase=${phase.rawValue}") }) {
                CompositionLocalProvider(LocalSduiScreenVisibility provides visibility) { SduiScreenView(request) }
            }
        }
        rule.waitUntil(2_000) { rule.shown("phase=error") }
        visibility = SduiScreenVisibility.HIDDEN
        rule.waitForIdle()
        assertEquals(1, calls)
        visibility = SduiScreenVisibility.SHOWN
        rule.waitUntil(2_000) { rule.shown("取得 か\u3099 ❤️") }
        assertEquals(2, calls)
    }

    /** `async` の既定の表示の `retry` は、その `source` のデータソースを読み直す。 */
    @Test
    fun asyncRetryReloadsTheSource() {
        var calls = 0
        val fetcher = SduiDataFetcher { if (++calls == 1) throw SduiError("offline") else JsonValue.Str("か\u3099 ❤️") }
        val document = SduiDocument.parse(
            """{"data": {"一覧": {"request": "a"}}, "body": {"type": "async", "source": "一覧",
              "content": {"type": "text", "props": {"text": "${'$'}{data['一覧'].value}"}}}}""",
        )
        var retry: (() -> Unit)? = null
        rule.setContent {
            SduiConfiguration(
                dataFetcher = fetcher,
                asyncPlaceholder = { phase, again ->
                    if (phase == SduiAsyncPhase.ERROR) SideEffect { retry = again }
                    BasicText("phase=${phase.rawValue}")
                },
            ) { SduiView(document) }
        }
        rule.waitUntil(2_000) { rule.shown("phase=error") }
        rule.runOnIdle { retry?.invoke() }
        rule.waitUntil(2_000) { rule.shown("か\u3099 ❤️") }
        assertEquals(2, calls)
    }

    /** fetcher が無ければ `no fetcher` の失敗と報告になり、フォールバックを描く。 */
    @Test
    fun withoutAFetcherTheFallbackIsShown() {
        val issues = mutableListOf<SduiIssue>()
        rule.setContent {
            SduiConfiguration(issueReporter = { issues += it }) { SduiScreenView(request, fallback = bundled) }
        }
        rule.waitUntil(2_000) { rule.shown("同梱") }
        rule.waitForIdle()
        assertTrue(issues.map { it.key }.toString(), "screenLoadFailed@screen" in issues.map { it.key })
    }

    /** 回転（状態の保存と戻し）の後も、画面の履歴に置いた読み込み役のまま、取得し直さずに同じドキュメントを出す。 */
    @Test
    fun rotationKeepsTheLoader() {
        var calls = 0
        val fetcher = SduiDataFetcher { calls += 1; network }
        val tester = StateRestorationTester(rule)
        tester.setContent {
            SduiConfiguration(dataFetcher = fetcher) { SduiScreenView(request) }
        }
        rule.waitUntil(2_000) { rule.shown("取得 か\u3099 ❤️") }
        tester.emulateSavedInstanceStateRestore()
        rule.waitForIdle()
        rule.waitUntil(2_000) { rule.shown("取得 か\u3099 ❤️") }
        assertEquals(1, calls)
    }

    /**
     * 言語を切り替えたら、その言語のリクエストで取り直して描き直す。言語はリクエストと `env.locale` に入れる。
     * キャッシュの鍵もリクエストなので、前の言語の版を出さない。戻したときは前の言語の版を出す。
     */
    @Test
    fun switchingTheLocaleFetchesThatLanguage() {
        val seen = mutableListOf<String?>()
        val fetcher = SduiDataFetcher { request ->
            val locale = request["locale"]?.stringValue
            seen += locale
            val text = if (locale == "en") "Cart ❤️" else "カート か\u3099 ❤️"
            JsonValue.parse("""{"body": {"type": "text", "props": {"text": "$text ${'$'}{env.locale}"}}}""")
        }
        val cache = SduiMemoryScreenCache()
        var locale by mutableStateOf(SduiLocale.parse("ja_JP") ?: SduiLocale.FALLBACK)
        rule.setContent {
            val request = JsonValue.parse("""{"screen": "cart", "locale": "${locale.language}"}""")
            val env = JsonValue.parse("""{"locale": "${locale.tag}"}""")
            SduiConfiguration(dataFetcher = fetcher) { SduiScreenView(request, cache = cache, env = env) }
        }
        rule.waitUntil(2_000) { rule.shown("カート か\u3099 ❤️ ja-JP") }
        locale = SduiLocale.parse("en-us") ?: SduiLocale.FALLBACK
        rule.waitUntil(2_000) { rule.shown("Cart ❤️ en-US") }
        assertTrue(!rule.shown("カート か\u3099 ❤️ ja-JP"))
        assertEquals(listOf("ja", "en"), seen.take(2))
        locale = SduiLocale.parse("ja-JP") ?: SduiLocale.FALLBACK
        rule.waitUntil(2_000) { rule.shown("カート か\u3099 ❤️ ja-JP") }
        assertTrue(!rule.shown("Cart ❤️ en-US"))
    }
}
