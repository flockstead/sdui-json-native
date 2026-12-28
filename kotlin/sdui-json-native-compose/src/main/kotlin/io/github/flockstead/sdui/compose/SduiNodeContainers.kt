package io.github.flockstead.sdui.compose

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.height
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.NonRestartableComposable
import androidx.compose.runtime.key
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.layout
import androidx.compose.ui.unit.dp
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.SduiIssue
import io.github.flockstead.sdui.core.action.SduiEndReachedGate
import io.github.flockstead.sdui.core.component.SduiAxis
import io.github.flockstead.sdui.core.component.SduiComponent
import io.github.flockstead.sdui.core.component.SduiListEntry
import io.github.flockstead.sdui.core.component.SduiListReorder
import io.github.flockstead.sdui.core.component.SduiListSection
import io.github.flockstead.sdui.core.component.SduiScrollSection
import io.github.flockstead.sdui.core.component.SduiScrollStateBinding
import io.github.flockstead.sdui.core.component.SduiSwipeDirection
import io.github.flockstead.sdui.core.component.hugsCrossAxis

/** このノードの大きさで上限のできる向きを外して、中身を描く（[BoundedAxes]）。 */
@Composable
@NonRestartableComposable
internal fun BoundedNode(
    drawing: SduiNodeDrawing,
    scrolls: SduiAxis? = null,
    wraps: Boolean = false,
    content: @Composable (unbounded: Set<SduiAxis>) -> Unit,
) {
    BoundedAxes(drawing.style, drawing.slot.followedAxis(drawing.component, drawing.style), scrolls, wraps, content)
}

/** このノードの子を [slot] で描く（[Children]）。 */
@Composable
@NonRestartableComposable
private fun NodeChildren(drawing: SduiNodeDrawing, slot: SduiChildSlot, entries: List<SduiListEntry> = emptyList(), skipsSpacers: Boolean = false) {
    Children(drawing.node, drawing.location, drawing.locals, drawing.itemKeys, drawing.inner, slot, entries, skipsSpacers)
}

/**
 * `column`。外側の `scroll` がスクロールさせている向きに固定の大きさが無ければ、その向きの大きさに上限が無い。子の `scroll` は
 * そのとき残りを分け合わない（Compose は上限の無い向きでは weight の子に 0 を渡す。SwiftUI は中身の大きさになる）。
 */
@Composable
@NonRestartableComposable
internal fun ColumnNode(component: SduiComponent.Column, drawing: SduiNodeDrawing, modifier: Modifier) {
    val node = drawing.node
    val style = drawing.style
    val slot = drawing.slot
    val theme = drawing.context.theme
    // 折り返すかを式で書いた row のすぐ中の column は、どの並べ方でも同じ置き場所に描く。
    if (SduiAxis.VERTICAL !in LocalSduiFitAxes.current && slot.inWrappableRow && node.mayHaveCrossFollowers(theme)) {
        BoundedNode(drawing) { axes ->
            SduiRearrangingColumn(modifier, component, style, slot.inRow, SduiAxis.VERTICAL in axes) { NodeChildren(drawing, it, component.entries) }
        }
        return
    }
    BoundedNode(drawing) { axes ->
        val unbounded = SduiAxis.VERTICAL in axes
        // row の直接の子で width の無い column に、幅をほかの子に合わせる子がありうれば、その子で幅を広げない並べ方にする
        // （仕様 13 節。横の scroll・marquee の子は除く）。
        if (unbounded && SduiAxis.VERTICAL in LocalSduiFitAxes.current) {
            SduiFitLinear(modifier, SduiAxis.VERTICAL, component.spacing.dp) {
                NodeChildren(drawing, fitLinearSlot(SduiAxis.VERTICAL, component.contentAlignment), component.entries)
            }
        } else if (slot.inRow && (style.leavesCross(SduiAxis.VERTICAL) || node.switchesStyle(theme, "width", "aspectRatio")) && node.mayHaveCrossFollowers(theme)) {
            SduiHuggingLinear(modifier, SduiAxis.VERTICAL, component.spacing.dp, horizontalAlignment = component.alignment.horizontal) {
                val childSlot = SduiChildSlot(
                    SduiMainShare.InHugging, SduiAxis.VERTICAL, component.contentAlignment, unbounded, hugsCross = style.leavesCross(SduiAxis.VERTICAL),
                )
                NodeChildren(drawing, childSlot, component.entries)
            }
        } else {
            Column(modifier, verticalArrangement = spacing(component.spacing), horizontalAlignment = component.alignment.horizontal) {
                NodeChildren(drawing, SduiChildSlot(SduiMainShare.InColumn(this), SduiAxis.VERTICAL, component.contentAlignment, unbounded), component.entries)
            }
        }
    }
}

/** `row`。[SduiComponent.Row.wrap] なら折り返して並べる（仕様 13 節「折り返しの並び」）。 */
@Composable
@NonRestartableComposable
internal fun RowNode(component: SduiComponent.Row, drawing: SduiNodeDrawing, modifier: Modifier) {
    val style = drawing.style
    if (SduiAxis.HORIZONTAL !in LocalSduiFitAxes.current && drawing.node.mayWrap) {
        // 折り返すかを式で書いた row は、どの並べ方でも同じ置き場所に描く。
        BoundedNode(drawing, wraps = component.wrap) { axes ->
            SduiRearrangingRow(modifier, component, style, SduiAxis.HORIZONTAL in axes) { NodeChildren(drawing, it, component.entries, skipsSpacers = component.wrap) }
        }
    } else if (component.wrap) {
        // 子は重ねる並べ方と同じに測り（fill は行の幅いっぱい）、spacer は描かない。
        BoundedNode(drawing, wraps = true) {
            SduiWrapLayout(modifier, component.spacing.dp, component.lineSpacing.dp, component.alignment, component.lineAlignment, component.minColumnWidth) {
                NodeChildren(drawing, SduiChildSlot(null, null), component.entries, skipsSpacers = true)
            }
        }
    } else {
        BoundedNode(drawing) { axes ->
            val unbounded = SduiAxis.HORIZONTAL in axes
            // Compose の Row は使わない。前の子が幅を使い切ると間隔まで消えて、次の子が前の子に重なる（iOS は間隔を先に引く。仕様 13 節）。
            // height の無い row で、高さをほかの子に合わせる子が row を伸ばすのも、この並べ方で防ぐ。
            if (unbounded && SduiAxis.HORIZONTAL in LocalSduiFitAxes.current) {
                SduiFitLinear(modifier, SduiAxis.HORIZONTAL, component.spacing.dp) {
                    NodeChildren(drawing, fitLinearSlot(SduiAxis.HORIZONTAL, component.contentAlignment), component.entries)
                }
            } else {
                SduiHuggingLinear(modifier, SduiAxis.HORIZONTAL, component.spacing.dp, verticalAlignment = component.alignment.vertical) {
                    val childSlot = SduiChildSlot(
                        SduiMainShare.InHugging, SduiAxis.HORIZONTAL, component.contentAlignment, unbounded,
                        hugsCross = style.leavesCross(SduiAxis.HORIZONTAL), inRow = true,
                    )
                    NodeChildren(drawing, childSlot, component.entries)
                }
            }
        }
    }
}

/** `stack`。子を重ねる。 */
@Composable
@NonRestartableComposable
internal fun StackNode(component: SduiComponent.Stack, drawing: SduiNodeDrawing, modifier: Modifier) {
    BoundedNode(drawing) {
        Box(modifier, contentAlignment = component.alignment.alignment) {
            NodeChildren(drawing, SduiChildSlot(null, null, component.alignment.alignment, stack = this), component.entries)
        }
    }
}

/** `firstFit`。入りきる最初の子を描く。 */
@Composable
@NonRestartableComposable
internal fun FirstFitNode(component: SduiComponent.FirstFit, drawing: SduiNodeDrawing, modifier: Modifier) {
    val children = drawing.node.children
    BoundedNode(drawing) { axes ->
        // どの子が出ているか（visible）は、このノードの文脈で見る。候補に数えない子は測らない。
        val shown = children.indices.filter { drawing.shows(children[it]) }
        // 子は、測る向きと交わる向きに並べる column / row に 1 つだけ置いたのと同じに描く（横の scroll は中身の高さになる）。
        val across = if (component.axis == SduiAxis.HORIZONTAL) SduiAxis.VERTICAL else SduiAxis.HORIZONTAL
        // 測る写しは入れ子の段ごとに倍になるので、深いものは測らない。
        val depth = LocalSduiFitDepth.current + 1
        val measures = depth <= SduiComponent.FirstFit.MAX_DEPTH
        if (!measures) drawing.report?.invoke(SduiIssue(SduiIssue.Code.INVALID_NODE, drawing.location, SduiComponent.FirstFit.TOO_DEEP))
        CompositionLocalProvider(LocalSduiFitDepth provides depth) {
            val slot = SduiChildSlot(SduiMainShare.InHugging, across, mainUnbounded = across in axes)
            SduiFirstFitView(component.axis, shown, measures, modifier) { index ->
                SduiNodeView(children[index], "${drawing.location}.children.$index", drawing.locals, drawing.itemKeys, drawing.inner, slot)
            }
        }
    }
}

/** `scroll`。 */
@Composable
@NonRestartableComposable
internal fun ScrollNode(component: SduiComponent.Scroll, drawing: SduiNodeDrawing, frame: SduiNodeFrame) {
    val node = drawing.node
    val style = drawing.style
    val slot = drawing.slot
    val context = drawing.context
    // 貼り付く子（sticky）は、自分でスクロールする縦の scroll だけで読む（仕様 1.1 節）。評価は SduiScrollView がそのときだけする。
    val sections = { SduiScrollSection.sections(node.children, drawing.childScope, drawing.innerFresh.report) }
    // scrollTo の key が指した子が出ているか（出ていなければ動かさない。SwiftUI と同じ）。
    val shown = { index: Int -> node.children.getOrNull(index)?.let(drawing::shows) ?: false }
    // 親の並びと向きの違う scroll で、その向きの大きさ（row なら width）が無ければ、中身の大きさを取る（コアの hugsCrossAxis）。
    // 式で付いたり消えたりするなら、大きさがある間も同じ描き方にして、スクロールの位置と中の状態を残す。
    // 親の row の折り返しが式で替わるなら、折り返している間（向きが渡らない）も、折り返さない間と同じ描き方にする。
    val hugsCross = (slot.axis ?: SduiAxis.HORIZONTAL.takeIf { slot.inWrappableRow })?.let { axis ->
        component.hugsCrossAxis(style, axis) ||
            (axis != component.axis && node.switchesStyle(context.theme, if (axis == SduiAxis.HORIZONTAL) "width" else "height"))
    } ?: false
    BoundedNode(drawing) {
        SduiScrollView(
            node, component, slot.passed(frame), if (style.capped(component.axis)) frame.modifier.fillMain(component.axis) else frame.modifier,
            refreshAction(node, component.axis, drawing.location, drawing.itemKeys, drawing.locals, context), sections, shown,
            SduiScrollStateSink.make(component.scrollState, context.model.store, drawing.propsLocation, drawing.report), hugsCross,
        ) { index, childSlot ->
            // 添字は SduiScrollSection が children から作る。念のため外れたら描かない。
            node.children.getOrNull(index)?.let { Child(it, "${drawing.location}.children.$index", drawing.locals, drawing.itemKeys, drawing.inner, childSlot) }
        }
    }
}

/**
 * 部品の中身に渡す並べ方。`async` の飾りは [SduiNodeFrame.outer] に入れたので、中身には渡さない（2 度掛けない）。`list`・`grid`・`pager` の
 * `empty` も outer から作った modifier で包むので、このノードと `async` の飾りが残る（[EmptySlot]）。
 */
private fun SduiChildSlot.passed(frame: SduiNodeFrame): SduiChildSlot = copy(overflow = frame.place.withinFrame(overflow), around = Modifier, stack = null)

/** `marquee`。中身は横に上限なしで測る（`scroll` の横の中と同じ。同じ向きの `scroll` はスクロールさせずに並べる。SwiftUI と同じ）。 */
@Composable
@NonRestartableComposable
internal fun MarqueeNode(component: SduiComponent.Marquee, drawing: SduiNodeDrawing, modifier: Modifier) {
    BoundedNode(drawing, scrolls = SduiAxis.HORIZONTAL) {
        SduiMarqueeView(component, modifier) {
            CompositionLocalProvider(LocalSduiScrollingAxes provides LocalSduiScrollingAxes.current + SduiAxis.HORIZONTAL) {
                NodeChildren(drawing, SduiChildSlot(null, SduiAxis.HORIZONTAL))
            }
        }
    }
}

/** `list`。 */
@Composable
@NonRestartableComposable
internal fun ListNode(component: SduiComponent.List, drawing: SduiNodeDrawing, modifier: Modifier) {
    val layout = SduiCollectionLayout.List(component.axis, component.spacing, component.anchor)
    CollectionNode(drawing, component.entries, component.axis, layout, component.scrollState, modifier, component.sections, component.reorder)
}

/** `grid`。 */
@Composable
@NonRestartableComposable
internal fun GridNode(component: SduiComponent.Grid, drawing: SduiNodeDrawing, modifier: Modifier) {
    val layout = SduiCollectionLayout.Grid(component.columns, component.spacing, component.minColumnWidth)
    CollectionNode(drawing, component.entries, SduiAxis.VERTICAL, layout, component.scrollState, modifier)
}

/** `list`・`grid` の項目の並び。[axis] へスクロールする。 */
@Composable
@NonRestartableComposable
private fun CollectionNode(
    drawing: SduiNodeDrawing,
    entries: List<SduiListEntry>,
    axis: SduiAxis,
    layout: SduiCollectionLayout,
    scrollState: SduiScrollStateBinding?,
    modifier: Modifier,
    sections: List<SduiListSection> = emptyList(),
    reorder: SduiListReorder? = null,
) {
    val node = drawing.node
    val location = drawing.location
    val propsLocation = drawing.propsLocation
    val locals = drawing.locals
    val itemKeys = drawing.itemKeys
    val context = drawing.context
    BoundedNode(drawing, scrolls = axis.takeIf { entries.isNotEmpty() }) {
        SduiCollectionView(
            node, location, locals, itemKeys, drawing.inner, entries, layout, drawing.style, drawing.slot, modifier,
            refreshAction(node, axis, location, itemKeys, locals, context),
            endReachedAction(node, drawing.props, propsLocation, location, itemKeys, locals, context),
            endReachedAction(node, drawing.props, propsLocation, location, itemKeys, locals, context, SduiEndReachedGate.Edge.START),
            sections,
            SduiScrollStateSink.make(scrollState, context.model.store, propsLocation, drawing.report),
            reorderAction(reorder, entries, node, location, propsLocation, itemKeys, locals, context),
        )
    }
}

/** `pager`。 */
@Composable
@NonRestartableComposable
internal fun PagerNode(component: SduiComponent.Pager, drawing: SduiNodeDrawing, modifier: Modifier) {
    val node = drawing.node
    BoundedNode(drawing) {
        SduiPagerView(
            node, drawing.location, drawing.locals, drawing.itemKeys, drawing.inner, component, drawing.propsLocation, drawing.style, drawing.slot, modifier,
            commit = {
                write(node, JsonValue.Number(it.toDouble()), component.bind, drawing.location, drawing.propsLocation, drawing.itemKeys, drawing.locals, drawing.context)
            },
        )
    }
}

/** `swipeCards`。 */
@Composable
@NonRestartableComposable
internal fun SwipeCardsNode(component: SduiComponent.SwipeCards, drawing: SduiNodeDrawing, frame: SduiNodeFrame) {
    val location = drawing.location
    val context = drawing.context
    BoundedNode(drawing) {
        SduiSwipeCardsView(
            drawing.node, location, drawing.locals, drawing.itemKeys, drawing.inner, component, drawing.propsLocation, drawing.slot.passed(frame), frame.modifier,
            commit = { direction, entry ->
                val event = if (direction == SduiSwipeDirection.LEFT) "onSwipeLeft" else "onSwipeRight"
                // 書けなければ（報告済み）、払わなかったことにしてアクションも実行しない。
                val written = component.bind?.let { path ->
                    context.model.commitInput(
                        JsonValue.Number(entry.index + 1.0), path, null, location, gateKey(location, drawing.itemKeys, event),
                        drawing.propsLocation, { drawing.locals }, context.runner, context.report,
                    )
                } ?: true
                if (written) drawing.fire(event, entry.locals)
                written
            },
        )
    }
}

/** `async`。 */
@Composable
@NonRestartableComposable
internal fun AsyncNode(drawing: SduiNodeDrawing, frame: SduiNodeFrame) {
    val style = drawing.style
    val slot = drawing.slot
    // 枠の大きさを決めるスタイルの無い async は自分の枠を持たないので、飾りと、背景・枠線などの見た目だけを中身の外枠に描く
    // （仕様 14.2 節。[SduiChildSlot.around]）。スタイルが無ければ sduiStyle は何も足さない。
    val marks = slot.around.then(slot.stackMark(frame.place)).then(frame.decoration)
    val decoration = if (style.ownsFrame) marks else marks.sduiStyle(frame.framed, maxLength(), drawing.component.contentAlignment, dark = frame.dark, fill = frame.fill)
    BoundedNode(drawing) {
        SduiAsyncView(
            drawing.node, drawing.location, drawing.locals, drawing.itemKeys, drawing.inner, drawing.context.dataScope, style,
            slot.copy(overflow = frame.place.withinFrame(slot.overflow), stack = null), frame.modifier, decoration,
        )
    }
}
