package io.github.flockstead.sdui.compose

import androidx.compose.foundation.Indication
import androidx.compose.foundation.LocalIndication
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.offset
import androidx.compose.runtime.Composable
import androidx.compose.runtime.MutableState
import androidx.compose.runtime.key
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.layout.boundsInRoot
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import io.github.flockstead.sdui.core.component.SduiAxis
import io.github.flockstead.sdui.core.component.SduiComponent
import io.github.flockstead.sdui.core.component.hugsWidth
import io.github.flockstead.sdui.core.document.SduiMenuItem
import io.github.flockstead.sdui.core.style.SduiAccessibility
import io.github.flockstead.sdui.core.style.SduiStyle

/** ノードの枠を押す操作（`onTap`・`onLongPress`・`menu`）。 */
internal class SduiNodePress(
    /** 押すと開くメニュー（無ければ空）。 */
    val menu: List<SduiMenuItem>,
    /** メニューが開いているか。メニューが無ければ `null`。 */
    val menuOpen: MutableState<Boolean>?,
    val hasTap: Boolean,
    val longPress: (() -> Unit)?,
    /** 押せるのは枠全体か（`button` は自分で押せる）。 */
    val byFrame: Boolean,
    val source: MutableInteractionSource,
    val indication: Indication,
) {
    /** 枠全体を押せるか（メニューを除く）。 */
    val pressesFrame: Boolean get() = byFrame && (hasTap || longPress != null)

    /** 押したときの波紋。押す範囲（外）とは別に、角丸で切り抜いた内側に描く（[sduiStyle] の press）。 */
    val ripple: SduiPressIndication get() = SduiPressIndication(source, indication)
}

/**
 * `button` 以外でも、`text`・`image`・`icon`・`column`・`row`・`stack` に `onTap`・`onLongPress` があれば、枠全体（`padding`・背景を含む）を
 * 押せるようにする（仕様 13 節）。長押しでは `onTap` を走らせない。
 * `menu` のある `button`・`icon` は、押すとメニューが開く（`onTap`・`onLongPress` は走らない。仕様 13 節）。
 */
@Composable
internal fun rememberNodePress(drawing: SduiNodeDrawing): SduiNodePress {
    val component = drawing.component
    val events = drawing.node.events
    val fire = drawing.fire
    val menu = drawing.node.menu.takeIf { component is SduiComponent.Button || component is SduiComponent.Icon }.orEmpty()
    val longPress: (() -> Unit)? =
        if (menu.isEmpty() && (component.tapsByFrame || component is SduiComponent.Button) && events["onLongPress"]?.isEmpty == false) {
            { fire("onLongPress") }
        } else {
            null
        }
    return SduiNodePress(
        menu,
        // 押す操作・読み上げの「押す」で開く。押せなくなったら閉じた状態に戻す（picker と同じ）。
        menuOpen = if (menu.isNotEmpty()) rememberSduiOpenState((component as? SduiComponent.Button)?.disabled != true) else null,
        hasTap = menu.isEmpty() && events["onTap"]?.isEmpty == false,
        longPress,
        byFrame = component.tapsByFrame,
        source = remember { MutableInteractionSource() },
        indication = LocalIndication.current,
    )
}

/** ノードの枠に付けるもの。 */
internal class SduiNodeFrame(
    /** 並べ方の側の印と飾り。見た目のスタイルは含まない。 */
    val outer: Modifier,
    /** [outer] から並べ方の側の印を除いたもの。 */
    val decoration: Modifier,
    /** [outer] に見た目のスタイルを掛けたもの。多くの部品はこれで描く。 */
    val modifier: Modifier,
    /** 部品が枠に掛けるスタイル（`list`・`grid` では `padding` を除く）。 */
    val framed: SduiStyle,
    /** 親の `stack` の中での置き場所。 */
    val place: Alignment?,
    /** 主軸の上限で、分けた長さを使い切らない向き。 */
    val cappedAxis: SduiAxis?,
    /** 文字のかたまりを寄せる所（`text`・`button` だけ）。 */
    val textFrame: Alignment?,
    /** すりガラスを暗い表示の色で塗るか。 */
    val dark: Boolean,
    val fill: SduiFillExtension,
)

/** ノードの枠に付けるものを、外側から順に組む。 */
@Composable
internal fun nodeFrame(drawing: SduiNodeDrawing, press: SduiNodePress, sizeMemory: SduiSizeKindMemory?): SduiNodeFrame {
    val component = drawing.component
    val style = drawing.style
    val slot = drawing.slot
    val theme = drawing.context.theme
    // column / row の中で、ほかの子を測った残りを分け合うか（SwiftUI の stretches と同じ判定）。
    val stretches = component.stretches(style, slot) { component.emptySlotFills(drawing.node, slot, drawing.innerFresh.scope, drawing.locals, theme) }
    val maxLength = maxLength()
    val place = slot.placeInStack(style)
    val decoration = nodeDecoration(drawing, press, place, maxLength, animatesSize = sizeMemory != null)
    val cappedAxis = style.cappedAxis(slot, stretches)
    // 主軸の伸び方・交わる向きの合わせ方は並べ方の側の印なので外に置き、その内側をこのノードの飾りにする。
    // 主軸に上限が無ければ、分け合う子も中身の大きさにする（Compose の weight は、上限の無い向きでは 0 を渡す。SwiftUI と同じ）。
    val share = slot.share?.takeIf { stretches && !slot.mainUnbounded }?.modifier(style.shareWeight, capped = cappedAxis != null)?.then(ratioSlack(style, slot.axis)) ?: Modifier
    // 交わる向きの長さの無い並べ方の中で、交わる向きをほかの子に合わせる（並べ方を広げない。仕様 13 節）。主軸が固定なら、その長さを渡す。
    val follow = if (slot.hugsCross && component.followsCrossAxis(style, slot)) {
        Modifier.huggingFollow(if (stretches) null else style.fixedMain(slot.axis)?.let { minOf(it, maxLength) })
    } else {
        Modifier
    }
    val outer = share.then(follow).then(slot.around).then(slot.stackMark(place)).then(decoration)
    // text・button は、広い枠の中で文字のかたまりを textAlign の向きに寄せる（仕様 12 節）。報告は文字を描く側で出す。
    val textFrame = if (component is SduiComponent.Text || component is SduiComponent.Button) drawing.textStyle().textAlign.frameAlignment else null
    // すりガラスの塗りは明るい・暗いの表示で変える（Android は後ろをぼかせないため。仕様 8 節）。
    val dark = style.material != null && isSystemInDarkTheme()
    // list・grid の padding はスクロールの内側に付ける（SduiCollectionView の側で掛ける。仕様 14.1 節）。
    val framed = if (component is SduiComponent.List || component is SduiComponent.Grid) style.copy(padding = null) else style
    val fill = nodeFill(drawing)
    val modifier = outer.sduiStyle(
        framed,
        maxLength,
        textFrame ?: component.contentAlignment,
        dark = dark,
        fill = fill,
        press = press.ripple.takeIf { press.pressesFrame },
        sizeMemory = sizeMemory,
        cappedAxis = cappedAxis,
        placesChildren = component is SduiComponent.Stack && drawing.node.mayPlaceChildren(theme),
        hugs = component.hugsWidth(style),
    )
    return SduiNodeFrame(outer, decoration, modifier, framed, place, cappedAxis, textFrame, dark, fill)
}

/** このノードの飾り（はみ出し・測る目印・動き・読み上げ・押す操作）。外側から順に掛ける。 */
@Composable
private fun nodeDecoration(drawing: SduiNodeDrawing, press: SduiNodePress, place: Alignment?, maxLength: Dp, animatesSize: Boolean): Modifier {
    val node = drawing.node
    val component = drawing.component
    val style = drawing.style
    val location = drawing.location
    val fire = drawing.fire
    // 安全領域を無視するノードは、重ねて描いたバー・状態バーの下まで広げる（仕様 12 節。押せる範囲などより外に掛ける）。
    // 書いたノードだけが読む（値が変わっても、ほかのノードを作り直さない）。
    val safeArea = if (style.ignoresSafeArea != null) LocalSduiSafeArea.current else SduiSafeArea()
    val tap = if (press.pressesFrame) {
        // 長押しは OS の標準の長さで、振動を返す。振動は明示する（既定に頼らない）。
        Modifier.combinedClickable(
            interactionSource = press.source,
            indication = null,
            role = Role.Button,
            onLongClick = press.longPress,
            hapticFeedbackEnabled = true,
        ) {
            if (press.hasTap) fire("onTap")
        }
    } else {
        Modifier
    }
    val tapsFrame = press.byFrame && (press.hasTap || press.menuOpen != null)
    // 払える行のルートなら、読み上げの操作（払う代わりに選ぶボタン）を載せる（仕様 14.1 節）。
    return (LocalSduiSwipeSemantics.current?.takeIf { it.location == location }?.modifier ?: Modifier)
        .sduiIgnoresSafeArea(style.ignoresSafeArea, safeArea)
        // はみ出しは一番外に掛け、外枠はその内側（はみ出した大きさ）で測る。
        .sduiOverflow(style, maxLength, place.withinFrame(drawing.slot.overflow), animatesSize = animatesSize)
        .then(frameProbe(node.id))
        .then(layoutProbe(node, location, drawing.itemKeys, drawing.props, drawing.propsLocation, drawing.context, style))
        // scroll の子なら、scrollTo の key で動かす先として外枠の座標を書く（孫は書かない）。
        .then(Modifier.sduiScrollChildProbe(LocalSduiScrollChildProbe.current, node))
        // scroll の子なら scrollEffect を掛ける（仕様 13.9 節。測る枠より内側）。
        .sduiScrollEffect(LocalSduiScrollEffectSlot.current, node)
        // 初めて見える範囲に入ったときの動き（仕様 1.1 節「出現の動き」。測る枠より内側）。
        .then(sduiAppear(node.appear, drawing.owner, drawing.context.model))
        // 描く位置のずらし（仕様 12 節）。押す操作・読み上げより外で一緒に動かし、出現の動き・枠を測る目印より内に掛ける
        // （Swift と同じ順）。Modifier.offset は右から左の画面で x の符号を返すので、x の正は書き終わり側になる。
        .then(style.offset?.let { Modifier.offset(it.x.dp, it.y.dp) } ?: Modifier)
        // 傾き（仕様 12 節）。ずらした先で、枠の真ん中を中心に回す。測る大きさは変えず、押せる所・読み上げの枠は一緒に回る（Swift と同じ順）。
        .then(style.rotation?.let { Modifier.rotate(it.toFloat()) } ?: Modifier)
        // 読み上げ（仕様 12.1 節）。何を掛けるかはコアの applied が決める。clickable などより外に掛ける。
        .sduiAccessibility(
            SduiAccessibility.resolve(drawing.props, drawing.propsLocation, drawing.report).applied(node.type),
            component,
            press.longPress,
            framePressable = tapsFrame || press.pressesFrame,
            frameTaps = tapsFrame,
        ) { if (press.menuOpen != null) press.menuOpen.value = true else fire("onTap") }
        .sduiReadTogether(component, node)
        // 描いたもの（文字・画像・塗り）の枠の中で押したら、`stack` で下に重なった兄弟には届かない（SwiftUI と同じ。仕様 13 節）。
        .then(if (component.blocksTapsBelow(style)) Modifier.blockTapsBelow() else Modifier)
        .then(tap)
}

/** レイアウトのテストが外枠を測る（記録先があるときだけ。padding・背景を含む大きさを測る）。 */
@Composable
private fun frameProbe(id: String?): Modifier {
    val recorder = LocalSduiFrameRecorder.current
    if (recorder == null || id == null) return Modifier
    // boundsInRoot は親の枠で切り抜くので、はみ出した外枠を測れない。
    return Modifier.onGloballyPositioned { recorder.record(id, it.unclippedBoundsInRoot()) }
}

/** 塗りを枠の外へ広げる分。 */
@Composable
private fun nodeFill(drawing: SduiNodeDrawing): SduiFillExtension {
    // 上のバーを隠した画面のルートは、背景を状態バーの帯まで広げる（仕様 1.4 節。ignoresSafeArea: top なら枠ごと広がっている）。
    // 枠で切る・層に描くルート（角丸・blur・opacity）は広げない（両 OS とも帯を塗らない）。
    val band = if (drawing.location == "body" && drawing.style.extendsToStatusBar) LocalSduiRootBackgroundBand.current else 0.dp
    // 塗りだけを安全領域の外まで広げる（仕様 12 節の backgroundIgnoresSafeArea）。書いたノードだけが安全領域を読む。
    // 行き先のスタイルで決める（opacity を動かしている間に塗りが縮まないように。iOS と同じ）。
    val edges = drawing.targetStyle.extendedBackgroundEdges
    return SduiFillExtension.of(edges, if (edges != null) LocalSduiSafeArea.current else SduiSafeArea(), band)
}
