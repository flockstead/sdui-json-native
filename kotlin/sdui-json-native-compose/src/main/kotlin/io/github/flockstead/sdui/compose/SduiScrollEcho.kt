package io.github.flockstead.sdui.compose

import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.grid.LazyGridState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.Saver
import androidx.compose.runtime.saveable.listSaver
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.input.nestedscroll.NestedScrollConnection
import androidx.compose.ui.input.nestedscroll.NestedScrollDispatcher
import androidx.compose.ui.input.nestedscroll.NestedScrollSource
import androidx.compose.ui.input.nestedscroll.nestedScroll

/**
 * 指でない動き（`scrollTo`・先頭に戻る・中身が減って詰められる）を、外の入れ子のスクロール（大きなタイトルのバー・`scrollEdge`）へ
 * 伝える口。自分でスクロールする縦の並びが持ち、[sduiScrollEcho] で付ける。
 *
 * 外は動いた量の足し合わせで先頭かを決めるので、この並びが動いて外へ渡した量（指で動かした分を含む）を数えておき、先頭に着いたら
 * 残りを返して 0 に戻す（遠くへ飛んだ量は正しく測れない）。中に入れ子にした並びの量は、その並びが自分で返すので数えない
 * （中は [LocalSduiScrollEcho] で外を知り、渡す前に [fromInner] へ知らせる）。
 */
internal open class SduiScrollEcho(passed: Float = 0f) {
    protected val dispatcher: NestedScrollDispatcher = NestedScrollDispatcher()

    /** この並びを囲む、自分でスクロールする縦の並び（無ければ `null`）。 */
    var outer: SduiScrollEcho? = null

    /** 画面のいちばん外のもの（この並びがほかの並びの中にあっても。無ければ `null`）。 */
    val screen: SduiScreenScrollEcho?
        get() = generateSequence(outer) { it.outer }.filterIsInstance<SduiScreenScrollEcho>().firstOrNull()

    /** この並びが外へ渡した量の合計（px。0 が先頭、先へ進むと負。`SduiNavigationBarState` と同じ数え方）。 */
    var passed: Float = passed
        private set

    /** これから届く量のうち、中の並びが動いた分（px）。 */
    private var fromInner = 0f

    private val counter = object : NestedScrollConnection {
        override fun onPostScroll(consumed: Offset, available: Offset, source: NestedScrollSource): Offset {
            // 余り（available）は見ない。外の「引っ張って更新」が使い切ると、バーには届かない。余分に返しても、バーは 0 で止める。
            count(consumed.y)
            return Offset.Zero
        }
    }

    val modifier: Modifier = Modifier.nestedScroll(counter, dispatcher)

    /** 外へ [consumed] を渡す（指の向き。先へ進むと負）。 */
    private fun count(consumed: Float) {
        val before = passed
        passed = (passed + consumed - fromInner).coerceAtMost(0f)
        fromInner = 0f
        outer?.let {
            it.fromInner += consumed
        }
        screen?.innerMoved(passed - before)
    }

    /** 中身が先へ [forward] px 動いたことを、外の入れ子のスクロールへ渡す。 */
    fun echo(forward: Float) {
        // 戻る分は、渡した量まで（先頭に着いて返した後に、測り直した量をもう一度返さない）。
        val moved = forward.coerceAtLeast(passed)
        if (moved == 0f) return
        // 入れ子のスクロールの向きは、指の向き（先へ進むと負）。
        // 指で動かしたときと同じに、外が pre で受けた分（大きなタイトルが縮んだ分）を除いた残りを、中身が動いた分として post で渡す。
        val delta = Offset(0f, -moved)
        val taken = if (moved > 0f) dispatcher.dispatchPreScroll(delta, NestedScrollSource.SideEffect) else Offset.Zero
        val rest = delta - taken
        // 外の並びは渡した中で数えるので、先に知らせる。
        count(rest.y)
        dispatcher.dispatchPostScroll(rest, Offset.Zero, NestedScrollSource.SideEffect)
    }

    /** 中身が先頭に着いた。まだ返していない量を返す（縮んだ大きなタイトルは広げない。[echoScroll] と同じ）。 */
    fun settleAtTop() = echo(passed)
}

/**
 * 画面（`SduiView`）でいちばん外の [SduiScrollEcho]。今出ている並びの量の合計と、バーに渡っている量をそろえる。送った並びが
 * 読み込み中の表示に替わる・`visible` で消えると、バーには「送った」ままの量が残るため。
 *
 * 画面ごと外れたとき（別の画面を開いた・回転）はそろえず、渡した量を並び・バーと一緒に保存する。
 */
internal class SduiScreenScrollEcho(passed: Float = 0f, given: Float = 0f) : SduiScrollEcho(passed) {
    /** 出ている並び（ほかの並びの中にあるものも、自分の分だけを数える）。 */
    private val shown = LinkedHashSet<SduiScrollEcho>()

    /** 並びが出た・消えた回数。 */
    var changes: Int by mutableIntStateOf(0)
        private set

    /** 並びからバーに渡っている量（px）。 */
    var given: Float = given
        private set

    fun innerMoved(by: Float) {
        // バーと同じに 0 で止める（測り直した並びは、渡した量より多く返すことがある）。
        given = (given + by).coerceAtMost(0f)
    }

    fun enter(echo: SduiScrollEcho) {
        shown += echo
        changes++
    }

    fun leave(echo: SduiScrollEcho) {
        shown -= echo
        changes++
    }

    fun reconcile() {
        val target = shown.fold(0f) { sum, echo -> sum + echo.passed }
        val rest = target - given
        given = target
        if (rest != 0f) dispatcher.dispatchPostScroll(Offset(0f, rest), Offset.Zero, NestedScrollSource.SideEffect)
    }
}

private val SCREEN_ECHO_SAVER = listSaver<SduiScreenScrollEcho, Float>(
    save = { listOf(it.passed, it.given) },
    restore = { SduiScreenScrollEcho(it[0], it[1]) },
)

/** 画面のいちばん外に置く [SduiScreenScrollEcho]。バーのホストが無い・ほかの並びの中の画面では `null`（そろえる相手がいない）。 */
@Composable
internal fun rememberSduiScreenScrollEcho(): SduiScreenScrollEcho? {
    if (LocalSduiNavigationBarState.current == null || LocalSduiScrollEcho.current != null) return null
    val echo = rememberSaveable(saver = SCREEN_ECHO_SAVER) { SduiScreenScrollEcho() }
    LaunchedEffect(echo) {
        snapshotFlow { echo.changes }.collect {
            // 替わった並びが置かれるまで待つ。
            withFrameNanos { }
            echo.reconcile()
        }
    }
    return echo
}

private val ECHO_SAVER = Saver<SduiScrollEcho, Float>(save = { it.passed }, restore = { SduiScrollEcho(it) })

/** [SduiScrollEcho] を作る。別の画面から戻ったとき・回転では、渡した量をバーと一緒に引き継ぐ。 */
@Composable
internal fun rememberSduiScrollEcho(): SduiScrollEcho {
    val echo = rememberSaveable(saver = ECHO_SAVER) { SduiScrollEcho() }
    val outer = LocalSduiScrollEcho.current
    echo.outer = outer
    val screen = echo.screen
    if (screen != null && LocalSduiPageShown.current && !LocalSduiMeasureOnly.current) {
        DisposableEffect(screen, echo) {
            screen.enter(echo)
            onDispose { screen.leave(echo) }
        }
    }
    return echo
}

/** 今見せている `pager` のページの中か（`pager` の外は真）。前後のページは、見えていなくても組み立てたまま残る。 */
internal val LocalSduiPageShown = compositionLocalOf { true }

/** 中身を囲む、自分でスクロールする縦の並びの [SduiScrollEcho]。 */
internal val LocalSduiScrollEcho = staticCompositionLocalOf<SduiScrollEcho?> { null }

/** 中身が動きを止めて先頭にいる（[atTop]）ようになるたびに、外へ伝える（[SduiScrollEcho.settleAtTop]）。 */
@Composable
internal fun SduiScrollEchoTopEffect(echo: SduiScrollEcho?, atTop: () -> Boolean) {
    if (echo == null) return
    val latest by rememberUpdatedState(atTop)
    LaunchedEffect(echo) { snapshotFlow { latest() }.collect { top -> if (top) echo.settleAtTop() } }
}

/** 止まっていて、先頭にいるか（先頭の子の高さが 0 なら、その次から始まる）。測る前は、保存から戻った位置が分からないので `false`。 */
internal val LazyListState.restsAtTop: Boolean
    get() = layoutInfo.totalItemsCount > 0 && !canScrollBackward && !isScrollInProgress

/** [LazyListState.restsAtTop] と同じ。 */
internal val LazyGridState.restsAtTop: Boolean
    get() = layoutInfo.totalItemsCount > 0 && !canScrollBackward && !isScrollInProgress

/** [echo] を入れ子のスクロールの連鎖につなぐ（受け取る側にはならない）。[echo] が `null` なら何もしない。 */
internal fun Modifier.sduiScrollEcho(echo: SduiScrollEcho?): Modifier = if (echo == null) this else then(echo.modifier)
