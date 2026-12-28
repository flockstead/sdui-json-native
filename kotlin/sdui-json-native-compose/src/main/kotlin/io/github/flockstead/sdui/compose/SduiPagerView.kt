package io.github.flockstead.sdui.compose

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.PagerState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.layout
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.unit.constrainHeight
import androidx.compose.ui.unit.dp
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.component.SduiComponent
import io.github.flockstead.sdui.core.component.SduiListEntry
import io.github.flockstead.sdui.core.document.SduiNode
import io.github.flockstead.sdui.core.style.SduiStyle
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.drop
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.flow.first

/**
 * `pager`（仕様 14.3 節）。1 項目を 1 ページとして、`template` を `item`・`index` を足したスコープで描き、空なら `empty`。
 * 枠いっぱいのページを横にめくる。今のページは `bind` の値（[SduiComponent.Pager.page]）で、値が変わればそのページへ動かし、
 * めくって止まったページが値と違えば [commit] で書く（`onChange` も [commit] の側で実行する）。
 * 点（ページの印）は行き先のページを濃くし、下の中央に重ねる（ページが 2 つ以上で `showsIndicators` のとき）。
 */
@Composable
internal fun SduiPagerView(
    node: SduiNode,
    location: String,
    locals: Map<String, JsonValue>,
    itemKeys: List<String>,
    context: SduiRenderContext,
    pager: SduiComponent.Pager,
    propsLocation: String,
    style: SduiStyle,
    slot: SduiChildSlot,
    modifier: Modifier,
    commit: (Int) -> Unit,
) {
    val entries = pager.entries
    if (entries.isEmpty()) {
        val empty = node.slots["empty"] ?: return
        EmptySlot(empty, "$location.empty", locals, itemKeys, context, modifier)
        return
    }
    // template が無いのはパースの問題（報告済み）なので何も描かない。
    val template = node.slots["template"] ?: return
    val drawEntry: @Composable (SduiListEntry) -> Unit = { entry ->
        SduiNodeView(template, "$location.template", locals + entry.locals, itemKeys + entry.key, context)
    }
    val store = context.model.store
    val value = pager.bind?.let { store.value(it) } ?: JsonValue.Null
    val page = SduiComponent.Pager.page(value, entries.size, "$propsLocation.bind", context.report)
    val latestCount by rememberUpdatedState(entries.size)
    val bound = pager.bind != null
    // bind が無いときの、止まったページ。別の画面・一覧の外から戻ったときに、そのページから始める（SwiftUI の @State と同じ）。
    // 画面の中身が替わったとき（文書の差し替え）は、保存した値は使われず最初から。
    var localPage by rememberSaveable { mutableIntStateOf(0) }
    // bind があるときは保存したページを使わない（rememberPagerState は使う。Store と違うページを、めくったものとして書いてしまう）。
    val state = remember {
        PagerState(currentPage = if (bound) page else localPage.coerceIn(entries.indices)) { latestCount }
    }
    val latestCommit by rememberUpdatedState(commit)
    // 今の Store の値から決めたページ（描き直しを待たずに読む）。
    val latestValue by rememberUpdatedState { pager.bind?.let { store.value(it) } ?: JsonValue.Null }
    // Store の値が変わったら、そのページへ動かす（bind が無ければ、いつも利用者がめくったページのまま）。
    // 大きさを測るだけの写し（firstFit）は、動かしも書きもしない。
    val measureOnly = LocalSduiMeasureOnly.current
    // Store の値へ動かしている途中か（指に止められたら終わり）。
    var driving by remember { mutableStateOf(false) }
    // めくって書いた回数。書いた値がすぐ戻されて page が変わらなくても、もう一度 Store のページに合わせる。
    var writes by remember { mutableIntStateOf(0) }
    LaunchedEffect(state, page, bound, writes) {
        if (measureOnly) return@LaunchedEffect
        // 前の動きが途中で替わったのなら、行き先のページが半分より多く見えていても、ずれを無くす所まで動かす。
        val unfinished = driving && state.currentPageOffsetFraction != 0f
        driving = true
        if (bound && (state.currentPage != page || unfinished)) {
            try {
                // まだ幅が付いたことが無い（幅 0 で始まった）間は動けない。付くまで待つ（待つ間は、元のページを書かない）。
                snapshotFlow { state.layoutInfo.pageSize }.first { it > 0 }
                // 動く距離は始めの幅で決まり、途中で幅が変わると別の所で止まる。着くまで動かし直す（幅が変わり続けても止まるよう回数で切る）。
                repeat(5) { if (state.currentPage != page || state.currentPageOffsetFraction != 0f) state.animateScrollToPage(page) }
            } catch (_: CancellationException) {
                // 次の値に替わったときはここで抜け、driving は次の動きが戻す。
                ensureActive()
            }
        }
        driving = false
    }
    // めくって止まったページを書くか、コアの settle で決める（Store から動かしたときは同じなので書かない）。
    // 動いている間（setState が続いて途中で止められたときを含む）の値は見ない。
    // 1 つ目の値は始めのページなので捨てる（settledPage は止まる直前に変わりうるので、動いているかと組で読む）。
    LaunchedEffect(state, bound) {
        if (measureOnly) return@LaunchedEffect
        val settledPages = snapshotFlow { if (driving || state.isScrollInProgress) null else state.settledPage }
        settledPages.filterNotNull().drop(1).collect { settled ->
            localPage = settled
            val write = SduiComponent.Pager.settle(settled, latestValue(), latestCount, bound) ?: return@collect
            latestCommit(write)
            writes++
        }
    }
    // 動いている途中に数・幅が替わり、まだページに合わせていないか（幅が続けて替わっても忘れない）。
    var unsettled by remember { mutableStateOf(false) }
    BoxWithConstraints(modifier.then(slot.crossFill())) {
        val bounded = constraints.hasBoundedWidth
        val lastWidth = remember { intArrayOf(0) }
        // 払った勢いの途中に項目の数・幅が替わると、HorizontalPager はページの途中で止まる。止まってから、見えているページに合わせる。
        // 動いていなければ何もしない（ページの中の横の scroll から流れた指が、途中で持っていることがある）。
        LaunchedEffect(state, entries.size, constraints.maxWidth) {
            if (driving || state.isScrollInProgress) unsettled = true
            if (measureOnly || !unsettled) return@LaunchedEffect
            snapshotFlow { driving || state.isScrollInProgress }.first { !it }
            if (state.currentPageOffsetFraction != 0f) state.animateScrollToPage(state.currentPage)
            unsettled = false
        }
        if (bounded) {
            HorizontalPager(state, Modifier.neverZeroWide(lastWidth).fillMaxSize(), key = { entries.getOrNull(it)?.key ?: it }) { index ->
                val current by remember(state, index) { derivedStateOf { state.currentPage == index } }
                CompositionLocalProvider(LocalSduiPageShown provides (LocalSduiPageShown.current && current)) {
                    Box(Modifier.fillMaxSize()) { entries.getOrNull(index)?.let { drawEntry(it) } }
                }
            }
        } else {
            // 幅に上限が無い（横の scroll の中など。仕様では置かないもの）ときは、めくれないので今のページだけを描く（壊れても落ちない）。
            entries.getOrNull(page)?.let { drawEntry(it) }
        }
        if (pager.showsIndicators && entries.size >= 2) {
            // 濃くする点は行き先のページ（動いている間も。SwiftUI の選択と同じ）。めくれない描き方では Store の値のページ。
            val active = if (bounded) state.targetPage else page
            Row(
                Modifier.align(Alignment.BottomCenter).padding(bottom = INDICATOR_MARGIN.dp).clearAndSetSemantics {},
                horizontalArrangement = Arrangement.spacedBy(INDICATOR_GAP.dp),
            ) {
                for (i in entries.indices) {
                    val color = if (i == active) pager.indicatorActiveColor else pager.indicatorColor
                    Box(Modifier.size(INDICATOR_DOT.dp).background(color.compose, CircleShape))
                }
            }
        }
    }
}

/**
 * 幅 0 の間は前の幅 [lastWidth] のまま測り、置かない（初めから 0 なら測らない）。`HorizontalPager` は幅 0 で測ると最後のページを
 * 今のページとみなし、幅が戻ってもそのままになる（触っていないのに `bind` に書いてしまう）。
 */
private fun Modifier.neverZeroWide(lastWidth: IntArray) = layout { measurable, constraints ->
    if (constraints.maxWidth > 0) {
        val placeable = measurable.measure(constraints)
        lastWidth[0] = placeable.width
        layout(placeable.width, placeable.height) { placeable.place(0, 0) }
    } else {
        val height = if (lastWidth[0] > 0) measurable.measure(constraints.copy(maxWidth = lastWidth[0])).height else 0
        layout(0, constraints.constrainHeight(height)) {}
    }
}

/** 点の直径・間隔・下の余白（pt / dp。SwiftUI と同じ）。 */
private const val INDICATOR_DOT = 8
private const val INDICATOR_GAP = 8
private const val INDICATOR_MARGIN = 8
