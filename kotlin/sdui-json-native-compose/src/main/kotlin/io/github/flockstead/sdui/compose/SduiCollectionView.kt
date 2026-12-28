package io.github.flockstead.sdui.compose

import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.gestures.Orientation
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.calculateEndPadding
import androidx.compose.foundation.layout.calculateStartPadding
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.grid.rememberLazyGridState
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.key
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.SduiIssue
import io.github.flockstead.sdui.core.action.SduiScrollRequest
import io.github.flockstead.sdui.core.component.SduiAxis
import io.github.flockstead.sdui.core.component.SduiListAnchor
import io.github.flockstead.sdui.core.component.SduiListEntry
import io.github.flockstead.sdui.core.component.SduiListSection
import io.github.flockstead.sdui.core.component.SduiShownItems
import io.github.flockstead.sdui.core.document.SduiNode
import io.github.flockstead.sdui.core.document.SduiScrollAlign
import io.github.flockstead.sdui.core.style.SduiStyle
import kotlinx.coroutines.launch

/**
 * スロットの `visible` を、並びの外のスコープ（[locals] を足したもの）で評価して見えるか（無ければ見える）。報告はノードを描くときに出すので、
 * ここでは出さない。並びの文脈の `state`・`data`・`env` は並びのノードが描き始めたときの値のことがあるので、子の出入りと同じく
 * スロットが読む範囲を Store の今の値にしてから評価する（data が届く前の偽が残って末尾が出ないままにならないように。仕様 14.1 節）。
 */
private fun SduiRenderContext.slotShown(slotNode: SduiNode, locals: Map<String, JsonValue>): Boolean {
    val visible = slotNode.visible ?: return true
    val fresh = refreshing(model.document.readsNow && slotNode.readsNow, slotNode.stateReads, slotNode.dataReads, slotNode.envReads)
    val scope = if (locals.isEmpty()) fresh.scope else fresh.scope.adding(locals)
    return visible.evaluate(scope, null).isTruthy
}

/**
 * [entries] のうち、[node] の [template] の `visible` が真で描くもの（仕様 14.1 節）。評価の範囲は [slotShown] と同じく Store の今の値。
 * 購読するのは並びのノードが読む範囲（スロットの `visible` を含む）だけにする。行のほかの式が読む値が変わっても、
 * 並びごと描き直して全部の項目を評価し直さない。
 * 外した項目は描かれず、式の誤りを報告する所が無くなるので、ここで報告する（描く項目は自分で報告する）。
 */
private fun SduiRenderContext.shownItems(node: SduiNode, template: SduiNode, entries: List<SduiListEntry>, locals: Map<String, JsonValue>): SduiShownItems {
    val visible = template.visible ?: return SduiShownItems(entries.size)
    val scope = refreshing(model.document.readsNow && node.readsNow, node.stateReads, node.dataReads, node.envReads).scope
    val hidden = HashSet<Int>()
    val issues = mutableListOf<SduiIssue>()
    entries.forEachIndexed { index, entry ->
        issues.clear()
        if (visible.evaluate(scope.adding(locals + entry.locals)) { issues += it }.isTruthy) return@forEachIndexed
        hidden += index
        issues.forEach { report?.invoke(it) }
    }
    return SduiShownItems(entries.size, hidden)
}

/**
 * `list`・`grid`（仕様 14.1 節）。項目ごとに `template` を `item`・`index` を足したスコープで描き、空なら `empty`。
 * 自分でスクロールし、見えている項目だけを描く（Lazy の並び。描けないときは [canBeLazy]）。
 * 項目の同一性はコアが決めたキー（重ならない）。縦は start 揃え、横は上揃え。
 * [refresh] があれば、縦に Lazy で描くときに引っ張って更新できる（項目が無く `empty` を描くときは引っ張れない。仕様 14.1 節）。
 * [endReached] があれば、末尾に近づいたとき（`onEndReached`）の列を、[startReached] があれば先頭に近づいたとき
 * （`onStartReached`）の列を実行する。
 * 縦の `list` を Lazy で描くとき、[sections] が空でなくスロット `sectionHeader` があれば、かたまりごとに `stickyHeader` と
 * `items` にする（見出しを上端に貼り付ける。仕様 14.1 節。`stickyHeader` は Compose の版によっては試験的な API なので印を付けておく）。
 */
@OptIn(ExperimentalFoundationApi::class)
@Composable
internal fun SduiCollectionView(
    node: SduiNode,
    location: String,
    locals: Map<String, JsonValue>,
    itemKeys: List<String>,
    context: SduiRenderContext,
    entries: List<SduiListEntry>,
    layout: SduiCollectionLayout,
    style: SduiStyle,
    slot: SduiChildSlot,
    modifier: Modifier,
    refresh: SduiRefresh? = null,
    endReached: SduiEndReached? = null,
    startReached: SduiEndReached? = null,
    sections: List<SduiListSection> = emptyList(),
    scrollState: SduiScrollStateSink? = null,
    reorder: SduiReorder? = null,
) {
    // ノードの padding は、項目の並びの外側に、スクロールする範囲の内側として付ける（項目は枠の端までスクロールする。仕様 14.1 節）。
    // [modifier] には padding を入れずに来る。empty を描くときは、その周りに付ける。
    val padding = style.padding?.let { PaddingValues(start = it.start.dp, top = it.top.dp, end = it.end.dp, bottom = it.bottom.dp) }
        ?: PaddingValues(0.dp)
    // 頭・末尾（仕様 14.1 節）。項目と一緒にスクロールし、grid では全部の列にまたがる。項目の item・index は持たない。
    // 隠れている（visible が偽の）ものは置かない（Lazy の並びは大きさ 0 の要素の前後にも間隔を入れるので、要素ごと外す。SwiftUI と同じ）。
    val head = node.slots[HEADER]?.takeIf { context.slotShown(it, locals) }
    val foot = node.slots[FOOTER]?.takeIf { context.slotShown(it, locals) }
    val drawHead: (@Composable () -> Unit)? = head?.let { { SduiNodeView(it, "$location.$HEADER", locals, itemKeys, context) } }
    val drawFoot: (@Composable () -> Unit)? = foot?.let { { SduiNodeView(it, "$location.$FOOTER", locals, itemKeys, context) } }
    val scrollEcho = rememberSduiScrollEcho()
    if (entries.isEmpty()) {
        // 送った後で項目が無くなったら、先頭に戻ったのと同じ（空の部品はスクロールしない）。
        SduiScrollEchoTopEffect(scrollEcho) { true }
        val outer = modifier.sduiScrollEcho(scrollEcho).padding(padding)
        val drawEmpty: (@Composable (Modifier) -> Unit)? = node.slots["empty"]?.let { { m -> EmptySlot(it, "$location.empty", locals, itemKeys, context, m) } }
        if (head == null && foot == null) drawEmpty?.invoke(outer) else EmptyCollection(drawHead, drawEmpty, drawFoot, layout.spacing, outer)
        return
    }
    // template が無いのはパースの問題（報告済み）なので何も描かない。
    val template = node.slots["template"] ?: return
    val count = entries.size
    // `visible` が偽の項目は並びから外す（場所も間隔も取らない。Lazy の並びは大きさ 0 の要素にも間隔を入れ、先頭の大きさ 0 の要素を
    // 通り過ぎたとみなして、出し直した項目を枠の外に置く）。指で並べ替える並びは、`bind` の配列と番号をそろえるので外さない。
    val shown = if (reorder == null) context.shownItems(node, template, entries, locals) else SduiShownItems(count)
    val drawn = if (shown.indices.size == count) entries else shown.indices.map { entries[it] }
    // 縦の list の行に swipeActions があれば、払うとボタンを出す（仕様 14.1 節）。開いている行は 1 つにする。
    val swipeActions = template.swipeActions.takeIf { layout is SduiCollectionLayout.List && layout.axis == SduiAxis.VERTICAL }
    val swipe = rememberSduiSwipeCoordinator()
    val drawEntry: @Composable (SduiListEntry) -> Unit = { entry ->
        if (swipeActions != null) {
            SwipeableRow(template, swipeActions, swipe, entry, location, locals, itemKeys, context)
        } else {
            SduiNodeView(template, "$location.template", locals + entry.locals, itemKeys + entry.key, context)
        }
        // 項目が描かれた・消えたことを伝え、末尾に近づいたら onEndReached を実行する（仕様 14.1 節）。
        // 隠した項目があれば、端から描いている項目だけを数える。
        if (endReached != null) shown.endIndex(entry.index)?.let { SduiEndReachedEffect(endReached, it, count) }
        if (startReached != null) shown.startIndex(entry.index)?.let { SduiEndReachedEffect(startReached, it, count) }
    }
    // 全部の項目を隠していても、続きは取りに行く（次のページに描く項目があるかもしれない）。
    if (drawn.isEmpty() && endReached != null) SduiEndReachedEffect(endReached, count - 1, count)
    // 区切って描くときの、かたまりと、項目の Lazy の並びの中の位置
    // （見出しも 1 つの並びの要素になるので、scrollTo は項目の番号をこの位置に直して動かす）。
    val header = node.slots["sectionHeader"]
    // 項目の数に比例するので、項目・かたまりが変わらない間は使い回す（コアは同じ項目なら同じ実体を返す）。
    val vertical = layout is SduiCollectionLayout.List && layout.axis == SduiAxis.VERTICAL
    val groups = remember(entries, drawn, sections, header != null, vertical) {
        if (header == null || !vertical) emptyList() else sectionGroups(sections, entries, shown)
    }
    val lazyIndex = remember(groups, drawn) { lazyIndices(groups, drawn) }
    // 頭は Lazy の並びの先頭の要素になるので、項目の位置はその分ずれる（scrollTo・下端に付けたままにする位置）。
    val headOffset = if (head != null) 1 else 0
    val scope = rememberCoroutineScope()
    // 下から並べる縦の list（仕様 14.1 節）は、並びを末尾の項目から作る（最初のフレームから下端が見える）。
    val bottom = vertical && (layout as? SduiCollectionLayout.List)?.anchor == SduiListAnchor.BOTTOM
    val lastLazyIndex = maxOf(0, if (groups.isEmpty()) drawn.lastIndex else groups.sumOf { it.size } - 1) + headOffset
    val listState = rememberLazyListState(initialFirstVisibleItemIndex = initialBottomIndex(bottom, lastLazyIndex))
    val gridState = rememberLazyGridState()
    // 読むデータソースの 1 ページ目が別の `request` の結果に替わったら（並べ替え・絞り込みを変えた）、先頭に戻す
    // （仕様 14.1 節。前の位置のままだと、新しい並びの先頭が隠れる）。下から並べる並びは下端に付けたままなので戻さない。
    val reset = if (bottom || node.dataReads.isEmpty) 0 else context.model.dataResets.read(node.dataReads)
    val drawnReset = remember { reset }
    val bottomRunner = remember(listState) { SduiBottomAnchorRunner() }
    // key で動かすとき、前の側の余白を枠の外へ出して、項目を枠の端に合わせる（SwiftUI と同じ）。
    val horizontalList = layout is SduiCollectionLayout.List && layout.axis == SduiAxis.HORIZONTAL
    val layoutDirection = LocalLayoutDirection.current
    val before = with(LocalDensity.current) {
        (if (horizontalList) padding.calculateStartPadding(layoutDirection) else padding.calculateTopPadding()).roundToPx()
    }
    BoxWithConstraints(modifier.then(slot.crossFill())) {
        val lazy = layout.canBeLazy(constraints.hasBoundedWidth, constraints.hasBoundedHeight)
        // 自分でスクロールする（Lazy で描く）ときだけ戻す（同じ向きの scroll の中では外の scroll が動く。SwiftUI と同じ）。
        LaunchedEffect(reset) {
            if (reset == drawnReset || !lazy) return@LaunchedEffect
            if (layout is SduiCollectionLayout.Grid) gridState.scrollToItem(0) else listState.scrollToItem(0)
        }
        // scrollTo の動きを外（大きなタイトルのバー・scrollEdge）へ伝える。自分でスクロールする縦の並びだけ。
        val echo = scrollEcho.takeIf { lazy && !horizontalList }
        SduiScrollEchoTopEffect(echo) { if (layout is SduiCollectionLayout.Grid) gridState.restsAtTop else listState.restsAtTop }
        // scrollState にスクロールの様子を書く（自分でスクロールする縦の list・grid だけ。仕様 13 節）。
        val lazyOffset = rememberSduiLazyOffset()
        // 上端に貼り付けて描く見出し（stickyHeader）のキー。位置・scrollTo の距離を測るのに使わない。
        val pinned: Set<Any> = remember(groups, header) {
            if (header == null) emptySet() else groups.mapNotNull { group -> group.header?.let { "h" + it.key } }.toSet()
        }
        SduiScrollStateEffect(scrollState.takeIf { lazy && !horizontalList }) {
            if (layout is SduiCollectionLayout.Grid) lazyOffset.of(gridState) else lazyOffset.of(listState, pinned)
        }
        // scrollTo の target になる（仕様 9 節）。自分でスクロールする（Lazy で描く）ときだけ。項目が無い間は入らない。
        SduiScrollTarget(node.id.takeIf { lazy }) { position, animated ->
            val target = when (position) {
                // 並びの本当の先頭（最初の見出し）へ。
                SduiScrollRequest.Position.Top -> 0
                // 末尾のスロットまで（あれば）。
                SduiScrollRequest.Position.Bottom -> lastLazyIndex + (if (foot != null) 1 else 0)
                // 項目の番号を、見出しを含む並びの位置に直す。隠した項目へは動かない（scroll の隠した子と同じ）。
                is SduiScrollRequest.Position.Key -> {
                    val index = SduiScrollRequest.entryIndex(position.key, entries) ?: return@SduiScrollTarget false
                    if (!shown.isShown(index)) return@SduiScrollTarget true
                    (lazyIndex[entries[index].key] ?: shown.startIndex(index) ?: index) + headOffset
                }
            }
            val toEnd = position == SduiScrollRequest.Position.Bottom
            val offset = if (position is SduiScrollRequest.Position.Key) before else 0
            val center = (position as? SduiScrollRequest.Position.Key)?.align == SduiScrollAlign.CENTER
            scope.launch {
                if (layout is SduiCollectionLayout.Grid) {
                    gridState.sduiScrollTo(target, offset, toEnd, animated, echo, center)
                } else {
                    // 下から並べる並びは、動き終わった位置で下端にいるかを覚え直す（下端へなら追い直し、ほかへなら追うのをやめる）。
                    bottomRunner.programmatic { listState.sduiScrollTo(target, offset, toEnd, animated, echo, pinned, center) }
                }
            }
            true
        }
        // 下端に付けたままにする。自分でスクロールするとき（Lazy で描くとき）だけ。
        if (bottom && lazy) SduiBottomAnchorEffect(listState, bottomRunner, lastLazyIndex, drawn.lastOrNull()?.key, drawn.size, echo)
        // onStartReached の無い並びは、先頭にいる間に前へ項目や頭が入っても先頭に留める（SwiftUI と同じ）。
        if (lazy && startReached == null) {
            val firstKey = Pair(head != null, drawn.firstOrNull()?.key)
            if (layout is SduiCollectionLayout.Grid) {
                SduiKeepAtStart(firstKey, { gridState.firstVisibleItemIndex == 0 && gridState.firstVisibleItemScrollOffset == 0 }, gridState::requestScrollToItem)
            } else if (!bottom) {
                SduiKeepAtStart(firstKey, { listState.firstVisibleItemIndex == 0 && listState.firstVisibleItemScrollOffset == 0 }, listState::requestScrollToItem)
            }
        }
        // Lazy の並びは枠いっぱいに置く（項目の外をなぞってもスクロールする。SwiftUI の ScrollView と同じ）。
        val full = Modifier.fillMaxSize()
        // 始まりの余白が無ければ、空の先頭を通り過ぎないようにする（onStartReached の並びは前の側の位置を保つので要らない）。
        val pads = before == 0 && startReached == null
        val lazyModifier = remember(pads, horizontalList) {
            if (pads) full.sduiLazyStart(if (horizontalList) Orientation.Horizontal else Orientation.Vertical) else full
        }
        val lazyPadding = if (pads) padding.withStart(sduiPixel, horizontalList, layoutDirection) else padding
        CompositionLocalProvider(LocalSduiScrollEcho provides (echo ?: LocalSduiScrollEcho.current)) {
            if (!lazy) {
                val drawSection: @Composable (SduiListEntry) -> Unit = { entry ->
                    if (header != null) SduiNodeView(header, "$location.sectionHeader", locals + entry.locals, itemKeys + entry.key, context)
                }
                StaticCollection(layout, CollectionParts(drawHead, drawFoot, drawn, groups, drawSection, drawEntry), padding, constraints.hasBoundedWidth)
                return@CompositionLocalProvider
            }
            val gap = Arrangement.spacedBy(layout.spacing.dp)
            if (layout is SduiCollectionLayout.Grid) {
                // list と同じく、onStartReached のある grid だけ、頭が見えていても頭の次の項目の位置を保つ。
                if (head != null && startReached != null) {
                    SduiKeepUnderHead(
                        gridState,
                        drawn.firstOrNull()?.key,
                        isSlot = { it == HEADER_KEY || it == FOOTER_KEY },
                        indexOf = { key -> drawn.indexOfFirst { it.key == key }.takeIf { it >= 0 }?.plus(headOffset) },
                    )
                }
                SduiRefreshBox(refresh, full) {
                    LazyVerticalGrid(layout.cells(), lazyModifier.sduiScrollEcho(echo), state = gridState, contentPadding = lazyPadding, verticalArrangement = gap, horizontalArrangement = gap) {
                        // 升の幅は決め打ちで渡るので、箱で包む（包まないと width を書いた頭・末尾が全幅に広がる）。
                        drawHead?.let { item(key = HEADER_KEY, span = { GridItemSpan(maxLineSpan) }, contentType = HEADER) { Box(Modifier.fillMaxWidth()) { it() } } }
                        items(drawn, key = { it.key }) { Box(Modifier.fillMaxWidth()) { drawEntry(it) } }
                        drawFoot?.let { item(key = FOOTER_KEY, span = { GridItemSpan(maxLineSpan) }, contentType = FOOTER) { Box(Modifier.fillMaxWidth()) { it() } } }
                    }
                }
            } else if (horizontalList) {
                LazyRow(lazyModifier, state = listState, contentPadding = lazyPadding, horizontalArrangement = gap, verticalAlignment = Alignment.Top) {
                    drawHead?.let { item(key = HEADER_KEY, contentType = HEADER) { it() } }
                    items(drawn, key = { it.key }) { drawEntry(it) }
                    drawFoot?.let { item(key = FOOTER_KEY, contentType = FOOTER) { it() } }
                }
            } else {
                // 位置を保つのは onStartReached のある list だけ（仕様 14.1 節。SwiftUI と同じ。頭の並べ替えのボタンなどで
                // 先頭が替わったときは、頭を見せたままにする）。
                if (head != null && startReached != null) {
                    SduiKeepUnderHead(
                        listState,
                        drawn.firstOrNull()?.key,
                        isSlot = { it == HEADER_KEY || it == FOOTER_KEY || (groups.isNotEmpty() && (it as? String)?.startsWith("h") == true) },
                        indexOf = { key ->
                            val text = key as? String
                            val index = when {
                                text == null -> null
                                groups.isNotEmpty() -> lazyIndex[text.removePrefix("r")]
                                else -> drawn.indexOfFirst { it.key == text }.takeIf { it >= 0 }
                            }
                            index?.plus(headOffset)
                        },
                    )
                }
                val moving = rememberSduiReorderState(reorder, entries, listState, echo, bottomRunner.takeIf { bottom })
                SduiRefreshBox(refresh, full) {
                    LazyColumn(lazyModifier.sduiScrollEcho(echo).sduiReorder(moving, reorder, entries), state = listState, contentPadding = lazyPadding, verticalArrangement = gap, horizontalAlignment = Alignment.Start) {
                        drawHead?.let { item(key = HEADER_KEY, contentType = HEADER) { it() } }
                        if (header != null && groups.isNotEmpty()) {
                            groups.forEach { group ->
                                // 見出しと項目のキーは、頭の 1 文字で分ける（項目のキーはどんな文字列でもよいので、そのままだと重なりうる）。
                                // Lazy の並びのキーは Android では保存できる型（文字列）にする。
                                group.header?.let { entry ->
                                    stickyHeader(key = "h" + entry.key, contentType = SECTION_HEADER) {
                                        Box(Modifier.graphicsLayer { translationY = listState.pinnedShift("h" + entry.key) }) {
                                            SduiNodeView(header, "$location.sectionHeader", locals + entry.locals, itemKeys + entry.key, context)
                                        }
                                    }
                                }
                                items(group.rows, key = { "r" + it.key }, contentType = { SECTION_ROW }) { drawEntry(it) }
                            }
                        } else if (node.writes("reorder")) {
                            // 指で並べ替えている間は、その間だけの並びで描く（仕様 14.1 節）。reorder を式で付け外ししても行を
                            // 作り直さないよう、今は並べ替えられない list の行も、同じ包みに入れる。
                            items(if (moving != null) moving.order ?: entries else drawn, key = { it.key }) { entry ->
                                SduiReorderRow(moving, reorder, entry, count, "$location.template") { drawEntry(entry) }
                            }
                        } else {
                            items(drawn, key = { it.key }) { drawEntry(it) }
                        }
                        drawFoot?.let { item(key = FOOTER_KEY, contentType = FOOTER) { it() } }
                    }
                }
            }
        }
    }
}

private const val SECTION_HEADER = "sectionHeader"
private const val HEADER = "header"
private const val FOOTER = "footer"

// 頭・末尾の Lazy の並びのキー。項目のキーは文字列なので、数にして重ならないようにする（数は Android で保存できる型）。
private const val HEADER_KEY = -1
private const val FOOTER_KEY = -2
private const val SECTION_ROW = "row"

/** 項目が無いときの並び。頭・末尾があれば、empty の上と下に置く（絞り込みの行などが、項目が無くなっても消えないように。SwiftUI と同じ）。 */
@Composable
private fun EmptyCollection(
    head: (@Composable () -> Unit)?,
    empty: (@Composable (Modifier) -> Unit)?,
    foot: (@Composable () -> Unit)?,
    spacing: Double,
    modifier: Modifier,
) {
    Column(modifier, verticalArrangement = Arrangement.spacedBy(spacing.dp)) {
        head?.invoke()
        // 頭・末尾を先に測り、empty は残りまで（高さが fill でも末尾を押し出さない。SwiftUI の VStack と同じ）。
        empty?.invoke(Modifier.weight(1f, fill = false))
        foot?.invoke()
    }
}

/** 並びの始まりの側（[horizontal] なら行の頭、ほかは上）だけを [start] にした余白。 */
private fun PaddingValues.withStart(start: Dp, horizontal: Boolean, direction: LayoutDirection): PaddingValues =
    PaddingValues(
        start = if (horizontal) start else calculateStartPadding(direction),
        top = if (horizontal) calculateTopPadding() else start,
        end = calculateEndPadding(direction),
        bottom = calculateBottomPadding(),
    )
