package io.github.flockstead.sdui.compose

import androidx.compose.foundation.ScrollState
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.ui.unit.LayoutDirection
import io.github.flockstead.sdui.core.action.SduiScrollRequest
import io.github.flockstead.sdui.core.component.SduiAxis
import io.github.flockstead.sdui.core.component.SduiScrollSection
import io.github.flockstead.sdui.core.component.SduiScrollSpy
import io.github.flockstead.sdui.core.document.SduiScrollAlign
import kotlin.math.roundToInt

/** `scroll` の今の位置の読み方と動かし方。見えている子だけを描く並び（[SduiLazyScrollBody]）と、全部描く並び（[SduiPlainScrollBody]）で違う。 */
internal sealed interface SduiScrollBody {
    /** 止まっていて、先頭にいるか。 */
    val restsAtTop: Boolean

    /** 末尾まで送ったか（中身が枠に収まるなら `false`）。 */
    val atEnd: Boolean

    /** `scrollState` に書く位置（px。まだ分からなければ NaN）。 */
    val offset: Float

    /** 子の添字ごとの、枠の上端から測った上端と下端（px）。 */
    fun frames(): Map<Int, Pair<Float, Float>>

    /** 中身が [index] 番目の子の上端を越えて上へ送られた長さ（px）。置かれていなければ `null`。 */
    fun scrolledPast(index: Int): Float?

    /** [position] へ動かす処理（[index] は `key` で指した子）。まだ動かせなければ `null`。 */
    fun scrolling(position: SduiScrollRequest.Position, index: Int?, animated: Boolean, echo: SduiScrollEcho?): (suspend () -> Unit)?
}

private val SduiScrollRequest.Position.centers: Boolean
    get() = (this as? SduiScrollRequest.Position.Key)?.align == SduiScrollAlign.CENTER

/**
 * `LazyColumn` の位置。項目のキーは子の添字（貼り付く子も同じ）。[insetPx] は上に重ねた固定のヘッダーの高さ（`stickyInset`）、
 * [headerSizes] は貼り付く子の、最後に測れた高さ（px）。
 */
internal class SduiLazyScrollBody(
    private val state: LazyListState,
    private val sections: List<SduiScrollSection>,
    private val headers: Set<Int>,
    private val headerSizes: MutableMap<Int, Int>,
    private val lastIndex: Int,
    private val insetPx: Float,
    private val lazyOffset: SduiLazyOffset,
) : SduiScrollBody {
    override val restsAtTop: Boolean get() = state.restsAtTop
    override val atEnd: Boolean get() = !state.canScrollForward && state.canScrollBackward
    override val offset: Float get() = lazyOffset.of(state, pinned = headers)

    /** 貼り付く子は、`stickyInset` の分だけずらして描いた位置で測る。 */
    override fun frames(): Map<Int, Pair<Float, Float>> = state.layoutInfo.visibleItemsInfo.mapNotNull { item ->
        (item.key as? Int)?.let {
            val shift = if (it in headers) state.stickyShift(it, headers, insetPx) else 0f
            it to (item.offset + shift to item.offset + item.size + shift)
        }
    }.toMap()

    override fun scrolledPast(index: Int): Float? = state.layoutInfo.visibleItemsInfo.firstOrNull { it.key == index }?.let { -it.offset.toFloat() }

    override fun scrolling(position: SduiScrollRequest.Position, index: Int?, animated: Boolean, echo: SduiScrollEcho?): (suspend () -> Unit)? {
        val item = when (position) {
            SduiScrollRequest.Position.Top -> 0
            SduiScrollRequest.Position.Bottom -> lastIndex
            is SduiScrollRequest.Position.Key -> index ?: 0
        }
        if (item < 0) return null
        // 節の子へは、そのかたまりの見出しの高さと stickyInset だけ手前で止める（貼り付いた見出しの直下に出す。見出しへは
        // stickyInset だけ。SwiftUI と同じ。仕様 9 節）。
        val stop = if (position is SduiScrollRequest.Position.Key) stickyInset(item, sections, state, headerSizes) + insetPx.roundToInt() else 0
        val toEnd = position == SduiScrollRequest.Position.Bottom
        return { state.sduiScrollTo(item, -stop, toEnd, animated, echo, pinned = headers, center = position.centers) }
    }
}

/** 子を全部並べる `Column` / `Row` の位置。子の位置は [placed] が測った、中身の中の位置から決める。 */
internal class SduiPlainScrollBody(
    private val state: ScrollState,
    private val placed: SduiScrollChildren,
    private val axis: SduiAxis,
    private val layoutDirection: LayoutDirection,
    private val density: Float,
    private val insetPx: Float,
) : SduiScrollBody {
    override val restsAtTop: Boolean get() = state.value == 0 && !state.isScrollInProgress

    /** 置く前の `maxValue` は `Int.MAX_VALUE`。ゆらぎは Swift と同じ 0.5（dp）。 */
    override val atEnd: Boolean
        get() = state.maxValue in 1 until Int.MAX_VALUE && state.value >= state.maxValue - SduiScrollSpy.TOLERANCE * density
    override val offset: Float get() = state.sduiOffset()

    override fun frames(): Map<Int, Pair<Float, Float>> {
        val scrolled = state.value.toFloat()
        return placed.verticalFrames().mapValues { (_, f) -> (f.first - scrolled) to (f.second - scrolled) }
    }

    override fun scrolledPast(index: Int): Float? = placed.offset(index, SduiAxis.VERTICAL, layoutDirection)?.let { (state.value - it).toFloat() }

    override fun scrolling(position: SduiScrollRequest.Position, index: Int?, animated: Boolean, echo: SduiScrollEcho?): (suspend () -> Unit)? {
        // 中身の先頭の側からの位置が、そのままスクロールの量になる。まだ置かれていない子は動かさない。
        // 縦なら stickyInset だけ手前で止める（上に重ねたヘッダーの裏に潜らない）。
        val target = index?.let {
            val start = placed.offset(it, axis, layoutDirection) ?: return null
            // 真ん中に合わせるときは、枠全体の真ん中（stickyInset は見ない。SwiftUI と同じ）。
            start - if (position.centers) (state.viewportSize - (placed.size(it, axis) ?: 0)) / 2 else insetPx.roundToInt()
        }
        return { state.sduiScrollTo(position, target, animated, echo) }
    }
}
