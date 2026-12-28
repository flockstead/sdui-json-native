package io.github.flockstead.sdui.compose

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.MutableTransitionState
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.runtime.Composable
import androidx.compose.runtime.key
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.layout
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.constrainHeight
import androidx.compose.ui.unit.dp
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.component.SduiAxis
import io.github.flockstead.sdui.core.component.SduiComponent
import io.github.flockstead.sdui.core.component.SduiListEntry
import io.github.flockstead.sdui.core.document.SduiNode
import io.github.flockstead.sdui.core.expression.SduiScope
import io.github.flockstead.sdui.core.style.SduiSize
import io.github.flockstead.sdui.core.style.SduiStyle

/**
 * 子を順に描く。`template` を繰り返す `row`・`column`・`stack`（仕様 13 節「並びの繰り返し」）では、子の代わりに `template` を [entries] の数だけ、
 * 項目の `item`・`index` を足して描く（描画の状態は項目のキーで引き継ぐ）。[skipsSpacers] なら `spacer` を描かない（折り返しの並び）。
 */
@Composable
internal fun Children(
    node: SduiNode,
    location: String,
    locals: Map<String, JsonValue>,
    itemKeys: List<String>,
    context: SduiRenderContext,
    slot: SduiChildSlot,
    entries: List<SduiListEntry> = emptyList(),
    skipsSpacers: Boolean = false,
) {
    if (node.repeatsTemplate) {
        val template = node.slots["template"]?.takeUnless { skipsSpacers && it.type == "spacer" } ?: return
        entries.forEach { entry ->
            key(entry.key) { Child(template, "$location.template", locals + entry.locals, itemKeys + entry.key, context, slot) }
        }
        return
    }
    node.children.forEachIndexed { index, child ->
        if (skipsSpacers && child.type == "spacer") return@forEachIndexed
        key(index) { Child(child, "$location.children.$index", locals, itemKeys, context, slot) }
    }
}

/** 場所 [location] の子 [child] を描く（`transition` があれば出入りを動かす）。 */
@Composable
internal fun Child(
    child: SduiNode,
    location: String,
    locals: Map<String, JsonValue>,
    itemKeys: List<String>,
    context: SduiRenderContext,
    slot: SduiChildSlot,
) {
    val transition = child.transition
    // panel は置いた場所に何も並べないので、出入りの動き（AnimatedVisibility の枠）で包まない（包むと並びの間隔を 1 つ取る。仕様 13 節）。
    if (transition == null || child.type == "panel") {
        SduiNodeView(child, location, locals, itemKeys, context, slot)
    } else {
        // 出入りを動かす（仕様 1.1 節）。visible はここで見て、消える途中も子を描く。
        val rightToLeft = LocalLayoutDirection.current == LayoutDirection.Rtl
        // visible が読むキーが変わったら、ここ（子の出入り）だけ描き直す。子には受け取った文脈をそのまま渡す。
        val fresh = context.refreshing(context.model.document.readsNow && child.readsNow, child.stateReads, child.dataReads, child.envReads)
        val scope = if (locals.isEmpty()) fresh.scope else fresh.scope.adding(locals)
        val visible = child.visible?.evaluate(scope, fresh.report)?.isTruthy ?: true
        val state = remember { MutableTransitionState(visible) }
        state.targetState = visible
        // 並べ方の側の印（残りを分け合う・交わる向きを合わせる）は、子の代わりに出入りの枠に付ける（並べ方が読むのはすぐ中の子の印だけ）。
        val layout = transitionLayout(child, location, scope, fresh, locals, itemKeys, slot, maxLength())
        // 残りを分け合う子は、出ている間と出入りの動きの間だけ分け合う（消えたら場所を取らない。動きの間も場所を取るのは iOS と同じ）。
        // 分け合う長さは枠が決めるので、場所を広げる・縮める動きは付けず、中身は枠いっぱいに描く。
        val shown = state.currentState || state.targetState
        val weight = if (layout.stretches && shown && !slot.mainUnbounded) slot.share?.modifier(layout.weight, layout.capped) ?: Modifier else Modifier
        val axis = if (layout.stretches) null else slot.axis
        // 縦の scroll の子（並びの中で分け合わない）が出てくる間だけ。
        val entering = if (slot.axis == SduiAxis.VERTICAL && slot.share == null && state.targetState && !state.isIdle) EnteringFrame else Modifier
        AnimatedVisibility(
            visibleState = state,
            modifier = weight.then(layout.follow).then(entering).then(slot.stackMark(layout.place)),
            enter = transition.enter(axis, rightToLeft),
            exit = transition.exit(axis, rightToLeft),
        ) {
            val fills = when {
                !layout.stretches -> null
                // 上限のある子は、分けた長さより短くてよい（枠いっぱいに広げない）。
                layout.capped -> Modifier
                slot.axis == SduiAxis.VERTICAL -> Modifier.fillMaxHeight()
                else -> Modifier.fillMaxWidth()
            }
            SduiNodeView(
                child, location, locals, itemKeys, context,
                SduiChildSlot(fills?.let { SduiMainShare.Filling(it) }, slot.axis, layout.place.withinFrame(slot.overflow), slot.mainUnbounded, hugsCross = slot.hugsCross, inRow = slot.inRow, inWrappableRow = slot.inWrappableRow),
                transitioning = true,
            )
        }
    }
}

/**
 * 出てくる動きの間、枠の高さを 1px より小さくしない。`scroll` の `LazyColumn` は、先頭の高さ 0 の子を「上へ通り過ぎた」とみなして
 * 手放すので、高さ 0 から広がり始める子が先頭にあると、広がった分だけ下へ送った位置になる。
 */
private val EnteringFrame: Modifier = Modifier.layout { measurable, constraints ->
    val placeable = measurable.measure(constraints)
    layout(placeable.width, constraints.constrainHeight(maxOf(placeable.height, 1))) { placeable.place(0, 0) }
}

/** `transition` の子を包む出入りの枠に付ける、並べ方の側の印。 */
private class TransitionLayout(val stretches: Boolean, val follow: Modifier, val capped: Boolean, val weight: Float, val place: Alignment? = null)

/**
 * `transition` の子 [child] が、並べ方の中で残りを分け合うか（`stretches`。仕様 13 節）と、交わる向きの長さの無い並べ方
 * （[slot] の `hugsCross`）の中で交わる向きをほかの子に合わせるならその印（`follow`）、`stack` の中での置き場所（`place`）を返す。子は出入りの枠（`AnimatedVisibility`）の
 * 中で描くので、子が自分に付ける印は並べ方に届かない。そこで同じ判定をここでも行う（部品を使う子は、使う側のスコープで評価した args の
 * 中で props を読む。SduiNodeView と同じ）。報告は子が自分を描くときに出すので、ここでは出さない（項目の表は同じ場所の使い回しを引く）。
 * 分け合わないときの主軸は固定の長さ（[maxLength] で抑える）か、中身の長さ。
 */
private fun transitionLayout(
    child: SduiNode,
    location: String,
    scope: SduiScope,
    context: SduiRenderContext,
    locals: Map<String, JsonValue>,
    itemKeys: List<String>,
    slot: SduiChildSlot,
    maxLength: Dp,
): TransitionLayout {
    if (slot.axis == null && slot.stack == null) return TransitionLayout(stretches = false, follow = Modifier, capped = false, weight = 1f)
    val innerLocals = child.innerLocals(context.scope, locals, null)
    val inner = if (child.changesLocals) context.scope.adding(innerLocals) else scope
    val propsLocation = "$location.props"
    val props = child.resolvedProps(inner, propsLocation, context.theme, null)
    val component = SduiComponent.resolve(
        child.type, props, propsLocation, context.theme,
        entrySlot = context.model.listEntries.slot(child, location, itemKeys),
        report = null,
    )
    val style = SduiStyle.resolve(props, propsLocation, context.theme, null)
    val stretches = component.stretches(style, slot) { component.emptySlotFills(child, slot, context.scope, innerLocals, context.theme) }
    val follow = if (slot.hugsCross && component.followsCrossAxis(style, slot)) {
        Modifier.huggingFollow(if (stretches) null else style.fixedMain(slot.axis)?.let { minOf(it, maxLength) })
    } else {
        Modifier
    }
    return TransitionLayout(stretches, follow, capped = style.cappedAxis(slot, stretches) != null, weight = style.shareWeight, place = slot.placeInStack(style))
}

/** 主軸（[axis] が横なら幅、縦なら高さ）の固定の長さ。無い・`fill` なら `null`。 */
internal fun SduiStyle.fixedMain(axis: SduiAxis?): Dp? =
    ((if (axis == SduiAxis.VERTICAL) height else width) as? SduiSize.Fixed)?.value?.dp
