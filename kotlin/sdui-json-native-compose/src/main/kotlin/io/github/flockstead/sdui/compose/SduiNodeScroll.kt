package io.github.flockstead.sdui.compose

import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.gestures.Orientation
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.onPlaced
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.zIndex
import io.github.flockstead.sdui.core.action.SduiScrollRequest
import io.github.flockstead.sdui.core.component.SduiAlignment
import io.github.flockstead.sdui.core.component.SduiAxis
import io.github.flockstead.sdui.core.component.SduiComponent
import io.github.flockstead.sdui.core.component.SduiScrollSection
import io.github.flockstead.sdui.core.document.SduiNode
import io.github.flockstead.sdui.core.document.SduiScrollEffect
import kotlinx.coroutines.launch

/**
 * `scroll`（仕様 13 節）。親の残り（`column` / `row` の中では主軸の残り、それ以外では親いっぱい）に広がり、
 * 子は間隔 0、縦は start 揃え・横は上揃えで並べる。`showsIndicators` は Compose に標準のスクロールバーが無いので使わない（8 節）。
 *
 * 同じ向きに大きさの上限が無いとき（同じ向きの `scroll` の中や、アプリのスクロールの中）は、スクロールさせずに並べるだけにする
 * （Compose は上限の無い向きにスクロールさせると例外を投げる。壊れても落ちない）。
 * [refresh] があれば、縦にスクロールするときに引っ張って更新できる（仕様 14.1 節）。
 * 自分でスクロールする縦の `scroll` は `LazyColumn` で描き、見えている子だけを組み立てる（[sections] は空にならない。貼り付く子は `stickyHeader`。
 * 仕様 1.1・13 節。`stickyHeader` は Compose の版によっては試験的な API なので印を付けておく）。
 */
@OptIn(ExperimentalFoundationApi::class)
@Composable
internal fun SduiScrollView(
    node: SduiNode,
    scroll: SduiComponent.Scroll,
    slot: SduiChildSlot,
    modifier: Modifier,
    refresh: SduiRefresh?,
    sections: () -> List<SduiScrollSection>,
    shown: (Int) -> Boolean,
    scrollStateSink: SduiScrollStateSink?,
    hugsCross: Boolean,
    child: @Composable (Int, SduiChildSlot) -> Unit,
) {
    val scope = rememberCoroutineScope()
    val layoutDirection = LocalLayoutDirection.current
    val scrollState = rememberScrollState()
    val lazyState = rememberLazyListState()
    val placed = remember { SduiScrollChildren() }
    // 枠より大きい子は大きさを保ち、枠からはみ出した所を両方の向きで切る（仕様 13 節。SwiftUI の ScrollView と同じ）。
    // horizontalScroll / verticalScroll は交わる向きを影のために 30dp 広げて切るだけなので、ここで枠ちょうどで切る。
    // 子の交わる向きの揃え（仕様 13 節）。中身が枠より小さければ枠の中で、子が中身より小さければ中身の中で、枠より大きい子ははみ出す向きで使う。
    val align = scroll.childAlignment
    BoxWithConstraints(modifier.then(slot.crossFill()).clipToBounds(), contentAlignment = align) {
        // 中身は、スクロールの向きの大きさに上限が無い（その中の column / row は残りを分け合わない）。
        val scrolling = LocalSduiUnboundedAxes.current + scroll.axis
        val horizontal = scroll.axis == SduiAxis.HORIZONTAL
        val bounded = if (horizontal) constraints.hasBoundedWidth else constraints.hasBoundedHeight
        // 引っ張って更新・sticky は、自分でスクロールする縦の scroll だけ（同じ向きの scroll の中では SwiftUI でも効かない）。
        // 縦は貼り付く子が無くてもかたまりが 1 つあり、LazyColumn で見えている子だけを描く（仕様 13 節）。ただし中身の幅を取るとき
        // （親の row が幅を決めない hugsCross・外側の横の scroll か marquee の中）は、貼り付く子が無ければ Column で全部描く
        // （見えていない子の幅を測れない）。決める材料は JSON の形だけにし、SwiftUI と同じにする（測った制約では決めない）。
        val measuresContent = hugsCross || SduiAxis.HORIZONTAL in LocalSduiScrollingAxes.current
        val eager = measuresContent && node.children.none { it.sticky != null }
        val sticky = if (bounded && !horizontal && !eager) sections() else emptyList()
        val echo = rememberSduiScrollEcho().takeIf { bounded && !horizontal } // scrollTo の動きをバーへ伝える（sduiScrollEcho）
        // scrollState にスクロールの様子を書く（自分でスクロールする縦の scroll だけ。仕様 13 節）。
        val lazyOffset = rememberSduiLazyOffset()
        val hold = rememberSduiScrollHold()
        val headers = sticky.mapNotNull { it.header }.toSet()
        // 見出しの子の、最後に測れた高さ（px）。scrollTo で節へ動かすときに、その分だけ手前で止める。子が組み替わったら測り直す。
        val headerSizes = remember(sticky) { HashMap<Int, Int>() }
        // 上に重ねた固定のヘッダーの高さ（stickyInset）。貼り付く位置・scrollTo で止める位置・節の線をこれだけ下げる（仕様 13 節）。
        val density = LocalDensity.current.density
        val inset = if (bounded && !horizontal) scroll.stickyInset else 0.0
        val insetPx = (inset * density).toFloat()
        val body = if (sticky.isNotEmpty()) {
            SduiLazyScrollBody(lazyState, sticky, headers, headerSizes, node.children.lastIndex, insetPx, lazyOffset)
        } else {
            SduiPlainScrollBody(scrollState, placed, scroll.axis, layoutDirection, density, insetPx)
        }
        SduiScrollEchoTopEffect(echo) { body.restsAtTop }
        // 上端に来ている節（すぐ中の、id を書いた子。仕様 13.8 節）。子の枠は、スクロールの枠の上端から測る。
        val spy = SduiScrollSpySource(
            // visible が偽の子は節にしない（id を null で渡す）。
            ids = node.children.mapIndexed { index, child -> child.id.takeIf { shown(index) } },
            sticky = headers,
            lazy = sticky.isNotEmpty(),
            hold = hold,
            frames = { body.frames() },
            atEnd = { body.atEnd },
            inset = inset,
        )
        // scrollEffect（仕様 13.9 節）。自分でスクロールする縦の scroll で、効果のある子があるときだけ。
        val effects = node.children.any { SduiScrollEffect.of(it) != null } && bounded && !horizontal
        val stretchIndex = if (effects) SduiScrollEffect.stretchIndex(node.children, shown, refreshes = refresh != null) else null
        val pull = rememberSduiScrollPull(stretchIndex != null, lazy = sticky.isNotEmpty())
        val reduceMotion = sduiReduceMotion()
        // 組み立て直しのたびに作り直さない（作り直すと、効果のある子の中の木が全部組み立て直される）。
        val currentBody by rememberUpdatedState(body)
        val effectHost = remember(effects, stretchIndex, pull, reduceMotion) {
            if (!effects) return@remember null
            SduiScrollEffectHost(
                scrolled = { index -> currentBody.scrolledPast(index) },
                stretchIndex = stretchIndex,
                pull = pull,
                reduceMotion = reduceMotion,
            )
        }
        val effectChild: @Composable (Int, SduiChildSlot) -> Unit = if (effectHost == null) {
            child
        } else {
            { index, childSlot ->
                val effectSlot = remember(node.children[index], index, effectHost) { SduiScrollEffectSlot(node.children[index], index, effectHost) }
                CompositionLocalProvider(LocalSduiScrollEffectSlot provides effectSlot) { child(index, childSlot) }
            }
        }
        // sticky の有無で位置の出どころが替わるので、替わったら描き始めからやり直す。
        key(sticky.isNotEmpty()) {
            SduiScrollStateEffect(scrollStateSink.takeIf { bounded && !horizontal }, spy) { body.offset }
        }
        // scrollTo の target になる（仕様 9 節）。自分でスクロールするときだけ。
        SduiScrollTarget(node.id.takeIf { bounded }) { position, animated ->
            val index = (position as? SduiScrollRequest.Position.Key)?.let { key ->
                SduiScrollRequest.childIndex(key.key, node.children) ?: return@SduiScrollTarget false
            }
            // 指した子が出ていない（visible が偽）なら動かさない（SwiftUI と同じく、指した先はあるので報告しない）。
            if (index != null && !shown(index)) return@SduiScrollTarget true
            body.scrolling(position, index, animated, echo)?.let { scrolls ->
                // 動かし始めるときに、節へなら着くまで section に行き先を書き、先頭・末尾へなら前の行き先を外す（仕様 13.8 節）。
                hold.start((position as? SduiScrollRequest.Position.Key)?.key, scope)
                scope.launch { scrolls() }
            }
            true
        }
        CompositionLocalProvider(
            LocalSduiUnboundedAxes provides scrolling,
            LocalSduiScrollingAxes provides LocalSduiScrollingAxes.current + scroll.axis,
            LocalSduiFitAxes provides LocalSduiFitAxes.current - scroll.axis,
            LocalSduiScrollEcho provides (echo ?: LocalSduiScrollEcho.current),
        ) {
            // 中身（スクロールで動く層）の座標を覚える。子の位置は、中身の中で測る（スクロールの量に依らない）。
            val content = Modifier.onPlaced { placed.content = it }
            if (horizontal) {
                val scrolls = if (bounded) Modifier.horizontalScroll(scrollState).then(content) else Modifier
                val vertical = when (scroll.alignment) {
                    SduiAlignment.START -> Alignment.Top
                    SduiAlignment.CENTER -> Alignment.CenterVertically
                    SduiAlignment.END -> Alignment.Bottom
                }
                Row(scrolls, verticalAlignment = vertical) { ProbedChildren(node, placed, SduiChildSlot(null, SduiAxis.HORIZONTAL, align), child) }
            } else {
                // 引き伸ばす子があれば、先頭で下へ引っ張った分だけ中身を下げる（端の効果の代わり。仕様 13.9 節）。
                val scrolls = if (bounded) {
                    // ずらす層は中身の座標（onPlaced）より外に置く（引っ張っている間も子の位置の測り値をずらさない）。
                    Modifier.sduiScrollEcho(echo).sduiScrollPull(pull).verticalScroll(scrollState)
                        .then(pull?.contentModifier ?: Modifier).then(content)
                } else {
                    Modifier
                }
                val horizontalAlign = when (scroll.alignment) {
                    SduiAlignment.START -> Alignment.Start
                    SduiAlignment.CENTER -> Alignment.CenterHorizontally
                    SduiAlignment.END -> Alignment.End
                }
                // 枠の幅いっぱいで受ける（中身が狭くても、インジケータは枠の中央に出る）。
                SduiRefreshBox(refresh.takeIf { bounded }, Modifier.fillMaxWidth()) {
                    if (sticky.isNotEmpty()) {
                        // sticky を書いた子があれば、かたまりごとに stickyHeader と items にする（並びは下の Column と同じ。間隔 0・先頭揃え）。
                        // 幅は枠いっぱい（見えている項目だけで幅を決めると、スクロールのたびに変わる。SwiftUI の frame(maxWidth: .infinity) と同じ）。
                        val childSlot = SduiChildSlot(null, SduiAxis.VERTICAL, align)
                        val lazy = Modifier.fillMaxWidth().sduiScrollEcho(echo).sduiScrollPull(pull).then(pull?.contentModifier ?: Modifier)
                            .then(remember { Modifier.sduiLazyStart(Orientation.Vertical, end = true) })
                        LazyColumn(lazy, state = lazyState, contentPadding = PaddingValues(vertical = sduiPixel), horizontalAlignment = horizontalAlign) {
                            sticky.forEach { section ->
                                section.header?.let { header ->
                                    stickyHeader(key = header) {
                                        // stickyInset の所に貼り付ける（描く位置だけをずらし、並びの後の子より手前に描く）。
                                        Box(
                                            Modifier.zIndex(1f).graphicsLayer {
                                                translationY = lazyState.stickyShift(header, headers, insetPx)
                                            },
                                        ) { child(header, childSlot) }
                                    }
                                }
                                items(section.rows, key = { it }, contentType = { node.children[it].type }) { index -> effectChild(index, childSlot) }
                            }
                        }
                    } else {
                        // 引っ張って更新の箱は枠の幅いっぱいなので、そのときは中身も幅いっぱいにして揃えを枠の中で効かせる
                        // （無いときは外の BoxWithConstraints の揃えが効く。子の位置は中身の中で測るので、scrollTo には響かない）。
                        // 幅が決まっている枠では、中身より広い余白でも指を受ける。
                        val wide = if (bounded && (refresh != null || constraints.hasFixedWidth)) Modifier.fillMaxWidth() else Modifier
                        Column(wide.then(scrolls), horizontalAlignment = horizontalAlign) {
                            ProbedChildren(node, placed, SduiChildSlot(null, SduiAxis.VERTICAL, align), effectChild)
                        }
                    }
                }
            }
        }
    }
}

/** `scroll` の子を順に描き、`scrollTo` の `key` で動かせるよう、子ごとに外枠の座標を [placed] に書かせる。 */
@Composable
private fun ProbedChildren(
    node: SduiNode,
    placed: SduiScrollChildren,
    slot: SduiChildSlot,
    child: @Composable (Int, SduiChildSlot) -> Unit,
) {
    node.children.forEachIndexed { index, childNode ->
        key(index) {
            val probe = remember(childNode, placed) { SduiScrollChildProbe(childNode, index, placed) }
            CompositionLocalProvider(LocalSduiScrollChildProbe provides probe) { child(index, slot) }
        }
    }
}
