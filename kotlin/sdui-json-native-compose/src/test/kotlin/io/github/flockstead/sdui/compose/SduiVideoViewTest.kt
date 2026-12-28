package io.github.flockstead.sdui.compose

import android.graphics.Bitmap
import android.graphics.Canvas
import android.os.Handler
import android.os.Looper
import android.view.Choreographer
import android.view.View
import androidx.activity.ComponentActivity
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshots.Snapshot
import androidx.compose.ui.platform.AndroidUiDispatcher
import androidx.compose.ui.platform.ComposeView
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.SduiIssue
import io.github.flockstead.sdui.core.document.SduiDocument
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.fail
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.android.controller.ActivityController
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowDialog
import java.time.Duration
import kotlin.coroutines.CoroutineContext

/**
 * `video` のビューとアプリの動画のプロバイダのつなぎ（仕様 13 節）。偽のプロバイダが受け取る [SduiVideoState] を見る。
 *
 * `createComposeRule` は効果の文脈に `InfiniteAnimationPolicy` を置く（スクショのテストと同じく、プロバイダを描かない）ので、
 * ふつうの Activity に `ComposeView` を置いて描き、メインの Looper を 16 ミリ秒ずつ進める。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class SduiVideoViewTest {
    /** 上から a（autoplay）・b（autoplay）・c（autoplay でない）。a は env.showA が偽なら描かない。 */
    private val document = SduiDocument.parse(
        """
        {"body":{"type":"column","children":[
          {"type":"video","visible":"${'$'}{env.showA}","props":{"url":"https://example.com/a.mp4","autoplay":true,"width":200,"height":100}},
          {"type":"video","props":{"url":"https://example.com/b.mp4","autoplay":true,"width":200,"height":100}},
          {"type":"video","props":{"url":"https://example.com/c.mp4","width":200,"height":100}}
        ]}}
        """.trimIndent(),
    )

    /** 動画ごと（URL の末尾）の、プロバイダが最後に受け取った様子。 */
    private val states = mutableMapOf<String, SduiVideoState>()
    private val issues = mutableListOf<SduiIssue>()

    /** 今プロバイダが描いている動画（URL の末尾）。 */
    private val drawn = mutableSetOf<String>()

    /** 作ったプロバイダ（同じ動画を作り直すと増える）。 */
    private val made = mutableListOf<String>()
    private var showA by mutableStateOf(true)
    private var env: () -> JsonValue = { JsonValue.Object(mapOf("showA" to JsonValue.Bool(showA))) }
    private var screen by mutableStateOf(SduiScreenVisibility.SHOWN)
    private var controller: ActivityController<ComponentActivity>? = null
    private var view: View? = null

    /**
     * ウィンドウの既定の Recomposer は、メインのスレッドで初めに作った Choreographer に結び付いた文脈（`AndroidUiDispatcher` の
     * スレッドごとの値）を使い続ける。Robolectric はテストごとに Choreographer を作り直すので、2 つ目のテストからコマが来ない。
     * テストの前に、その値を捨てて今の Choreographer で作り直させる。
     */
    @Before
    fun forgetTheOldChoreographer() {
        val field = AndroidUiDispatcher::class.java.getDeclaredField("currentThread")
        field.isAccessible = true
        @Suppress("UNCHECKED_CAST")
        val local = field.get(null) as ThreadLocal<CoroutineContext>
        // テストごとに Choreographer が作り直されるので、このテストの Choreographer に結び直す。
        val constructor = AndroidUiDispatcher::class.java.getDeclaredConstructor(Choreographer::class.java, Handler::class.java)
        constructor.isAccessible = true
        val dispatcher = constructor.newInstance(Choreographer.getInstance(), Handler(Looper.getMainLooper()))
        val context = dispatcher + dispatcher.frameClock
        local.set(context)
        // メインスレッドでは AndroidUiDispatcher.Main（初めに作った 1 つ）を使うので、その中身も入れ替える。
        val main = AndroidUiDispatcher::class.java.getDeclaredField("Main\$delegate")
        main.isAccessible = true
        val lazy = main.get(null)
        val value = lazy.javaClass.getDeclaredField("_value")
        value.isAccessible = true
        value.set(lazy, context)
    }

    @After
    fun tearDown() {
        controller?.pause()?.stop()?.destroy()
    }

    /**
     * 上に near、窓よりずっと下に far（どちらも描く。scroll の中の column は遅延しない）。窓の中の near と、高さ [gap] の stack の下の far。長さの上限は 10000 なので、それより大きい [gap] は読めずに
     * stack の高さが無くなり、far も窓に入る（#636 の「20000 で再現」はこれ。描き方の不具合ではない）。
     */
    private fun farDocument(gap: Int = 2000) = SduiDocument.parse(
        """
        {"body":{"type":"scroll","children":[{"type":"column","children":[
          {"type":"video","props":{"url":"https://example.com/near.mp4","width":200,"height":100}},
          {"type":"stack","props":{"width":10,"height":$gap}},
          {"type":"video","props":{"url":"https://example.com/far.mp4","width":200,"height":100}}
        ]}]}}
        """.trimIndent(),
    )

    private fun show(shown: SduiDocument = document, env: (() -> JsonValue)? = null) {
        env?.let { this.env = it }
        val built = Robolectric.buildActivity(ComponentActivity::class.java).setup()
        controller = built
        place(built.get(), shown)
    }

    /** 回転と同じに Activity を作り直し、画面を置き直す（画面のモデルは残る）。 */
    private fun recreate(shown: SduiDocument = document) {
        controller?.recreate()
        controller?.get()?.let { place(it, shown) }
    }

    private fun place(activity: ComponentActivity, shown: SduiDocument) {
        val view = ComposeView(activity).apply {
            setContent {
                SduiConfiguration(
                    videoProvider = { state ->
                        val name = state.video.url.orEmpty().substringAfterLast('/')
                        states[name] = state
                        DisposableEffect(name) {
                            drawn += name
                            made += name
                            onDispose { drawn -= name }
                        }
                    },
                    issueReporter = { issues += it },
                ) {
                    CompositionLocalProvider(LocalSduiScreenVisibility provides screen) {
                        SduiView(shown, env = env())
                    }
                }
            }
        }
        activity.setContentView(view)
        this.view = view
    }

    /** 今描いている動画ごとの shouldPlay。描かなくなった動画は除く。 */
    private fun playing(): Map<String, Boolean> =
        states.filterKeys { it in drawn }.mapValues { it.value.shouldPlay }

    /**
     * メインの Looper を 16 ミリ秒ずつ進め、[condition] が満たされるのを待つ。2 秒（125 コマ）で満たされなければ落とす。
     * Robolectric は窓を描かない（`onGloballyPositioned` が来ない）ので、コマごとにビューを画像に描く。
     */
    private fun awaitUntil(what: String, condition: () -> Boolean) {
        repeat(FRAMES) {
            if (condition()) return
            Snapshot.sendApplyNotifications()
            shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(16))
            // パネルは別の窓（Dialog）なので、開いていればその窓も描く。
            val dialog = ShadowDialog.getLatestDialog()?.takeIf { it.isShowing }?.window?.decorView
            listOfNotNull(view, dialog).filter { it.width > 0 && it.height > 0 }.forEach { v ->
                v.draw(Canvas(Bitmap.createBitmap(v.width, v.height, Bitmap.Config.ARGB_8888)))
            }
        }
        if (!condition()) fail("時間切れ（$what）: ${playing()} prepare=${states.mapValues { it.value.shouldPrepare }} drawn=$drawn")
    }

    /** 後から変わらないことを見るために、数コマ進める。 */
    private fun idle() {
        var left = 10
        awaitUntil("数コマ") { left-- == 0 }
    }

    @Test
    fun providerReceivesShouldPlayForTheTopVisibleAutoplayVideo() {
        show()
        awaitUntil("a だけを再生する") { playing() == mapOf("a.mp4" to true, "b.mp4" to false, "c.mp4" to false) }
    }

    @Test
    fun goingToTheBackgroundStopsAndComingBackPlaysAgain() {
        show()
        awaitUntil("a を再生する") { states["a.mp4"]?.shouldPlay == true }
        controller?.pause()?.stop()
        awaitUntil("裏では止める") { playing().values.none { it } }
        controller?.restart()?.resume()
        awaitUntil("前に戻ったら a をまた再生する") { states["a.mp4"]?.shouldPlay == true && states["b.mp4"]?.shouldPlay == false }
    }

    /** 回転で作り直しても、利用者が再生した動画は続け、止めた動画は止めたまま（iOS は回転でビューを作り直さない）。 */
    @Test
    fun recreatingKeepsWhatTheUserPlayedAndPaused() {
        show()
        awaitUntil("a を再生する") { states["a.mp4"]?.shouldPlay == true }
        states.getValue("c.mp4").userDidPlay()
        awaitUntil("c を再生する") { states["c.mp4"]?.shouldPlay == true }
        states.clear()
        recreate()
        awaitUntil("作り直した後も描く") { playing().size == 3 }
        idle()
        assertEquals(mapOf("a.mp4" to false, "b.mp4" to false, "c.mp4" to true), playing())

        states.getValue("c.mp4").userDidPause()
        idle()
        states.getValue("a.mp4").userDidPlay()
        awaitUntil("a を再生する") { states["a.mp4"]?.shouldPlay == true }
        states.getValue("a.mp4").userDidPause()
        awaitUntil("a を止めた") { states["a.mp4"]?.shouldPlay == false }
        states.clear()
        recreate()
        awaitUntil("作り直した後も描く") { playing().size == 3 }
        idle()
        assertEquals(mapOf("a.mp4" to false, "b.mp4" to false, "c.mp4" to false), playing())
    }

    /** 開いたパネルの中の動画も同じ（パネルの開く動きをやり直すと、動画が一度見えなくなって判定を失う）。 */
    @Test
    fun recreatingKeepsTheVideoInAnOpenPanel() {
        val panel = SduiDocument.parse(
            """
            {"state":{"open":true},"body":{"type":"column","children":[{"type":"panel","props":{"bind":"open"},"children":[
              {"type":"video","props":{"url":"https://example.com/p.mp4","autoplay":true,"width":200,"height":100}},
              {"type":"video","props":{"url":"https://example.com/q.mp4","width":200,"height":100}}
            ]}]}}
            """.trimIndent(),
        )
        show(panel)
        awaitUntil("p を再生する") { states["p.mp4"]?.shouldPlay == true }
        states.getValue("q.mp4").userDidPlay()
        awaitUntil("q を再生する") { states["q.mp4"]?.shouldPlay == true }
        states.clear()
        recreate(panel)
        awaitUntil("作り直した後も描く") { playing().size == 2 }
        idle()
        assertEquals(mapOf("p.mp4" to false, "q.mp4" to true), playing())
    }

    /** 作り直した画面に別の画面が乗っていれば止める。 */
    @Test
    fun recreatingUnderAnotherScreenStops() {
        show()
        awaitUntil("a を再生する") { states["a.mp4"]?.shouldPlay == true }
        states.clear()
        screen = SduiScreenVisibility.OVERLAID
        recreate()
        awaitUntil("作り直した後も描く") { playing().size == 3 }
        idle()
        assertEquals(emptyList<String>(), playing().filterValues { it }.keys.toList())
    }

    /** 作り直した後に出直さなかった動画は、外れたことにする（ほかの動画を再生できる）。 */
    @Test
    fun aVideoThatDoesNotComeBackAfterRecreationIsRemoved() {
        show()
        awaitUntil("a を再生する") { states["a.mp4"]?.shouldPlay == true }
        showA = false
        recreate()
        awaitUntil("b を再生する") { "a.mp4" !in drawn && states["b.mp4"]?.shouldPlay == true }
    }

    @Test
    fun aScreenOnTopOrAnotherTabStops() {
        show()
        for (away in listOf(SduiScreenVisibility.OVERLAID, SduiScreenVisibility.HIDDEN)) {
            screen = SduiScreenVisibility.SHOWN
            awaitUntil("a を再生する（$away の前）") { states["a.mp4"]?.shouldPlay == true }
            screen = away
            awaitUntil("$away では止める") { playing().values.none { it } }
        }
        screen = SduiScreenVisibility.SHOWN
        awaitUntil("戻ったら a をまた再生する") { states["a.mp4"]?.shouldPlay == true }
    }

    @Test
    fun noLongerDrawingTheVideoHandsPlaybackToTheNextOne() {
        show()
        awaitUntil("a を再生する") { states["a.mp4"]?.shouldPlay == true }
        showA = false
        // a が描かれなくなった（Removed）ので、b を再生する。a が残っていると、どれも再生しない。
        awaitUntil("b を再生する") { "a.mp4" !in drawn && states["b.mp4"]?.shouldPlay == true }
        assertEquals(false, states["c.mp4"]?.shouldPlay)
    }

    @Test
    fun didFailReportsAndPicksAnotherAutoplayVideo() {
        show()
        awaitUntil("a を再生する") { states["a.mp4"]?.shouldPlay == true }
        states.getValue("a.mp4").didFail("decode error")
        awaitUntil("失敗した a の次に、b を再生する") { states["b.mp4"]?.shouldPlay == true && states["a.mp4"]?.shouldPlay == false }
        assertEquals(listOf(SduiIssue.Code.MEDIA_FAILED to "body.children.0.props.url"), issues.map { it.code to it.location })
        // 失敗した a は、見えている間は再生しない。描き直すと失敗の印が消えるので、b が失敗したら a を再生する
        // （b が見えている間は b を替えない）。
        showA = false
        awaitUntil("a を描かない") { "a.mp4" !in drawn && states["b.mp4"]?.shouldPlay == true }
        showA = true
        awaitUntil("描き直した a を受け取る") { "a.mp4" in drawn && states["a.mp4"]?.shouldPlay == false && states["b.mp4"]?.shouldPlay == true }
        states.getValue("b.mp4").didFail("decode error")
        awaitUntil("描き直した a を再生する") { states["a.mp4"]?.shouldPlay == true && states["b.mp4"]?.shouldPlay == false }
    }

    @Test
    fun aNewUrlAfterAFailurePlaysAndAChangedAutoplayIsFollowed() {
        var screenState by mutableStateOf(mapOf("name" to "x", "autoplay" to "true"))
        val shown = SduiDocument.parse(
            """{"body":{"type":"video","props":{"url":"https://example.com/${'$'}{env.name}.mp4","autoplay":"${'$'}{env.autoplay == 'true'}",
                "width":200,"height":100}}}""",
        )
        show(shown) { JsonValue.Object(screenState.mapValues { JsonValue.Str(it.value) }) }
        awaitUntil("x を再生する") { states["x.mp4"]?.shouldPlay == true }
        states.getValue("x.mp4").didFail("404")
        awaitUntil("失敗した x を手放す") { states["x.mp4"]?.shouldPrepare == false }
        screenState = screenState + ("name" to "y")
        awaitUntil("替わった y を再生する") { states["y.mp4"]?.shouldPlay == true }
        states.getValue("y.mp4").didEnd()
        awaitUntil("見終わった y を止める") { states["y.mp4"]?.shouldPlay == false }
        // autoplay を消して別の動画に替えると、自動では再生しない。autoplay が付いたら再生する。
        screenState = mapOf("name" to "z", "autoplay" to "false")
        awaitUntil("z を読み込む") { states["z.mp4"]?.shouldPrepare == true }
        idle()
        assertEquals(false, states["z.mp4"]?.shouldPlay)
        screenState = screenState + ("autoplay" to "true")
        awaitUntil("autoplay の付いた z を再生する") { states["z.mp4"]?.shouldPlay == true }
    }

    @Test
    fun failingInTheBackgroundTriesAgainOnComingBack() {
        show()
        awaitUntil("a を再生する") { states["a.mp4"]?.shouldPlay == true }
        val activity = controller ?: return fail("画面が無い")
        activity.pause().stop()
        states.getValue("a.mp4").didFail("connection lost")
        activity.restart().start().resume()
        awaitUntil("作り直した a を再生する") { made.count { it == "a.mp4" } == 2 && states["a.mp4"]?.shouldPlay == true }
    }

    @Test
    fun aNewUrlTogetherWithRecreationForgetsTheEndOfTheOldVideo() {
        var name by mutableStateOf("x")
        val shown = SduiDocument.parse(
            """{"body":{"type":"video","props":{"url":"https://example.com/${'$'}{env.name}.mp4","autoplay":true,"width":200,"height":100}}}""",
        )
        show(shown) { JsonValue.Object(mapOf("name" to JsonValue.Str(name))) }
        awaitUntil("x を再生する") { states["x.mp4"]?.shouldPlay == true }
        states.getValue("x.mp4").didEnd()
        awaitUntil("見終わった x を止める") { states["x.mp4"]?.shouldPlay == false }
        recreate(shown)
        idle()
        assertEquals("作り直しただけなら止めたまま", false, states["x.mp4"]?.shouldPlay)
        name = "y"
        recreate(shown)
        awaitUntil("替わった y を再生する") { states["y.mp4"]?.shouldPlay == true }
    }

    @Test
    fun onlyVideosOnScreenArePrepared() {
        show(farDocument())
        // 画面の外の far は描くが、読み込ませない。
        awaitUntil("near だけを読み込む") {
            "far.mp4" in drawn && states["near.mp4"]?.shouldPrepare == true && states["far.mp4"]?.shouldPrepare == false
        }
        assertEquals(false, states["far.mp4"]?.shouldPlay)
        assertEquals(emptyList<SduiIssue>(), issues.toList())
    }

    @Test
    fun onlyVideosOnScreenArePreparedInTheTallestScroll() {
        // 長さの上限ちょうどの 10000 の下でも、窓の中の near だけを読み込む（上限を超えた 20000 は読めない値になる）。
        show(farDocument(gap = 10_000))
        awaitUntil("near だけを読み込む（高さ 10000）") {
            "far.mp4" in drawn && states["near.mp4"]?.shouldPrepare == true && states["far.mp4"]?.shouldPrepare == false
        }
        assertEquals(emptyList<SduiIssue>(), issues.toList())
    }

    @Test
    fun aGapOverTheLengthLimitIsReportedAndCollapses() {
        // 上限を 1 つ超えた 10001 は読めない値として報告し、stack は高さを持たない（far も窓に入って読み込む）。
        show(farDocument(gap = 10_001))
        awaitUntil("どちらも読み込む") { states["near.mp4"]?.shouldPrepare == true && states["far.mp4"]?.shouldPrepare == true }
        assertEquals(listOf(SduiIssue.Code.INVALID_PROP), issues.map { it.code }.distinct())
    }

    private companion object {
        const val FRAMES = 125
    }
}
