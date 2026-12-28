package io.github.flockstead.sdui.compose

import androidx.compose.foundation.background
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.runtime.Composable
import androidx.compose.runtime.MutableState
import androidx.compose.runtime.NonRestartableComposable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.component.SduiAxis
import io.github.flockstead.sdui.core.component.SduiComponent
import io.github.flockstead.sdui.core.component.SduiImageFrame
import io.github.flockstead.sdui.core.component.SduiProps
import io.github.flockstead.sdui.core.component.hugsWidth
import io.github.flockstead.sdui.core.style.SduiTextStyle

/** ノードの中身を、部品ごとに描く。 */
@Composable
@NonRestartableComposable
internal fun NodeContent(drawing: SduiNodeDrawing, press: SduiNodePress, frame: SduiNodeFrame) {
    val node = drawing.node
    val props = drawing.props
    val location = drawing.location
    val propsLocation = drawing.propsLocation
    val locals = drawing.locals
    val itemKeys = drawing.itemKeys
    val context = drawing.context
    val report = drawing.report
    val style = drawing.style
    val modifier = frame.modifier
    // 大きさのどちらかの向きが、スタイルで決まるか。
    val sizedWidth = style.width != null || style.aspectRatio != null
    val sizedHeight = style.height != null || style.aspectRatio != null
    val textStyle: @Composable () -> TextStyle = { drawing.textStyle(report).compose(drawing.component) }
    when (val component = drawing.component) {
        is SduiComponent.Text -> {
            val spans = component.spans
            if (spans != null) {
                SduiSpanText(spans, component.linkColor, drawing.textStyle(report), defaultTextColor(), modifier, drawing.textStyle().maxLines ?: Int.MAX_VALUE, onLink(drawing))
            } else {
                NodeText(component.text, drawing, modifier)
            }
        }
        is SduiComponent.Markdown -> SduiMarkdownView(component, drawing.textStyle(report), defaultTextColor(), modifier, onLink(drawing), context.imageProvider)
        is SduiComponent.Image -> NodeMediaFrame(drawing, modifier) {
            val provider = context.imageProvider
            when {
                // zoomable なら、その場でピンチ・ダブルタップで拡大する（拡大した絵は枠で切る。仕様 13 節）。
                provider != null && component.zoomable -> Box(Modifier.fillMaxSize().sduiZoomable(true, component.url)) { provider(component) }
                provider != null -> provider(component)
                else -> SduiImagePlaceholder(component)
            }
        }
        is SduiComponent.Video -> NodeMediaFrame(drawing, modifier) {
            SduiVideoView(component, drawing.owner, "$propsLocation.url", context.imageProvider, LocalSduiSettings.current.videoProvider, context.model.videos, report)
        }
        // ピンを押したら、そのピンの item・index で onPinTap（仕様 13 節「地図」）。
        is SduiComponent.Map -> NodeMediaFrame(drawing, modifier) {
            SduiMapView(component, LocalSduiSettings.current.mapProvider) { pin -> drawing.fire("onPinTap", SduiComponent.Map.locals(pin)) }
        }
        is SduiComponent.Icon -> SduiIconView(component, component.color?.compose ?: defaultTextColor(), modifier, propsLocation, report)
        // 押せる範囲は枠全体（padding・背景を含む）。押せないときは全体を薄くする（仕様 13 節）。
        is SduiComponent.Button -> NodeText(
            component.title,
            drawing,
            frame.outer
                .combinedClickable(
                    interactionSource = press.source,
                    indication = null,
                    enabled = !component.disabled,
                    role = Role.Button,
                    onLongClick = press.longPress,
                    hapticFeedbackEnabled = true,
                ) { drawing.fire("onTap") }
                .buttonStyle(component, drawing, frame, press.ripple),
        )
        is SduiComponent.Column -> ColumnNode(component, drawing, modifier)
        is SduiComponent.Row -> RowNode(component, drawing, modifier)
        is SduiComponent.Stack -> StackNode(component, drawing, modifier)
        is SduiComponent.FirstFit -> FirstFitNode(component, drawing, modifier)
        is SduiComponent.Spacer -> {
            val min = component.minLength.dp
            Spacer(
                when (drawing.slot.axis) {
                    SduiAxis.VERTICAL -> modifier.heightIn(min = min)
                    SduiAxis.HORIZONTAL -> modifier.widthIn(min = min)
                    null -> modifier.size(min)
                },
            )
        }
        is SduiComponent.Scroll -> ScrollNode(component, drawing, frame)
        is SduiComponent.Divider -> Box(
            // 横の線。row の中では、ほかの子を測った残りの幅を取る（SwiftUI の frame(maxWidth: .infinity) と同じ）。
            modifier
                .fillMaxWidth()
                .height(component.thickness.dp)
                .background(component.color?.compose ?: DEFAULT_DIVIDER_COLOR),
        )
        is SduiComponent.Progress -> SduiProgressView(component, modifier)
        is SduiComponent.Skeleton -> SduiSkeletonView(component, sizedHeight = sizedHeight, sized = sizedWidth || sizedHeight, modifier = modifier)
        is SduiComponent.QRCode -> SduiQRCodeView(component, sized = sizedWidth || sizedHeight, modifier = modifier)
        is SduiComponent.Barcode -> SduiBarcodeView(component, sizedWidth = sizedWidth, sizedHeight = sizedHeight, modifier = modifier)
        is SduiComponent.Table -> TableNode(component, node, location, propsLocation, itemKeys, locals, context, textStyle(), modifier)
        is SduiComponent.Chart -> SduiChartView(component, sizedHeight = sizedHeight, modifier = modifier)
        is SduiComponent.Confetti -> SduiConfettiView(component, sizedWidth = sizedWidth, sizedHeight = sizedHeight, modifier = modifier)
        is SduiComponent.Marquee -> MarqueeNode(component, drawing, modifier)
        is SduiComponent.TextField -> TextFieldNode(component, props, node, location, propsLocation, itemKeys, locals, context, textStyle, modifier, drawing.fire)
        is SduiComponent.Toggle -> ToggleNode(component, props, node, location, propsLocation, itemKeys, locals, context, textStyle, component.hugsWidth(style), modifier)
        is SduiComponent.DatePicker -> DatePickerNode(component, props, node, location, propsLocation, itemKeys, locals, context, textStyle, component.hugsWidth(style), modifier)
        is SduiComponent.Calendar -> CalendarNode(component, node, location, propsLocation, itemKeys, locals, context, modifier)
        is SduiComponent.Slider -> SliderNode(component, props, node, location, propsLocation, itemKeys, locals, context, modifier, drawing.fire)
        is SduiComponent.Picker -> PickerNode(component, props, node, location, propsLocation, itemKeys, locals, context, textStyle, component.hugsWidth(style), modifier)
        is SduiComponent.List -> ListNode(component, drawing, modifier)
        is SduiComponent.Grid -> GridNode(component, drawing, modifier)
        is SduiComponent.Pager -> PagerNode(component, drawing, modifier)
        is SduiComponent.SwipeCards -> SwipeCardsNode(component, drawing, frame)
        // SduiNodeView が SduiPanelNode で描いている。
        is SduiComponent.Panel -> Unit
        SduiComponent.Async -> AsyncNode(drawing, frame)
        is SduiComponent.Unknown -> CustomNode(component, drawing, modifier)
    }
}

/** `menu` のある `button`・`icon` を、押すとメニューが開くように描く。 */
@Composable
@NonRestartableComposable
internal fun MenuNode(drawing: SduiNodeDrawing, press: SduiNodePress, open: MutableState<Boolean>, frame: SduiNodeFrame) {
    val component = drawing.component
    val enabled = (component as? SduiComponent.Button)?.disabled != true
    SduiMenuAnchor(press.menu, drawing.scope, "${drawing.location}.menu", drawing.report, enabled, open, frame.outer, {
        fireMenu(drawing.node, it, drawing.location, drawing.itemKeys, drawing.locals, drawing.context)
    }) {
        when (component) {
            is SduiComponent.Button -> NodeText(component.title, drawing, Modifier.buttonStyle(component, drawing, frame))
            is SduiComponent.Icon -> SduiIconView(
                component,
                component.color?.compose ?: defaultTextColor(),
                Modifier.sduiStyle(frame.framed, maxLength(), component.contentAlignment, dark = frame.dark, cappedAxis = frame.cappedAxis),
                drawing.propsLocation,
                drawing.report,
            )
            else -> Unit
        }
    }
}

/** `button` の見た目。押せないときの薄さは opacity に掛ける（影も同じ割合で薄くし、枠の外の影を alpha の層で切らないため）。 */
@Composable
private fun Modifier.buttonStyle(button: SduiComponent.Button, drawing: SduiNodeDrawing, frame: SduiNodeFrame, ripple: SduiPressIndication? = null): Modifier =
    sduiStyle(
        drawing.style, maxLength(), frame.textFrame ?: Alignment.TopStart, if (button.disabled) DISABLED_ALPHA else 1f, frame.dark,
        press = ripple, cappedAxis = frame.cappedAxis,
    )

/** 1 つの見た目の文字（`text`・`button`）を描く。 */
@Composable
@NonRestartableComposable
private fun NodeText(text: String, drawing: SduiNodeDrawing, modifier: Modifier) {
    val resolved = drawing.textStyle(drawing.report)
    val style = resolved.compose(drawing.component)
    SduiBasicText(
        text,
        modifier,
        style = style,
        gradient = resolved.colorGradient,
        overflow = TextOverflow.Ellipsis,
        maxLines = resolved.maxLines ?: Int.MAX_VALUE,
        // maxLines に入りきらない文字を縮める（仕様 12 節の minimumScaleFactor）。
        autoSize = if (resolved.minimumScaleFactor == null || resolved.maxLines == null) null else resolved.autoSize(style),
        // 入りきらない文字を … なしで切る（仕様 12 節の textOverflow）。
        clips = resolved.clipsOverflow,
    )
}

/** `onLink` を書いていれば、押したリンクを `link` に入れて走らせる処理。 */
private fun onLink(drawing: SduiNodeDrawing): ((JsonValue) -> Unit)? =
    if (drawing.node.events["onLink"]?.isEmpty != false) null else { link -> drawing.fire("onLink", mapOf("link" to link)) }

/**
 * `image`・`video`・`map` の枠。JSON だけで決める（決まらない向きは 0。アプリの画像ローダーの大きさでは広げない。仕様 13 節）。
 * 大きさを測るだけの写し（firstFit）では枠だけを取る（描かない候補の画像を取りに行かない）。
 */
@Composable
@NonRestartableComposable
private fun NodeMediaFrame(drawing: SduiNodeDrawing, modifier: Modifier, content: @Composable () -> Unit) {
    SduiMediaFrame(SduiImageFrame.resolve(drawing.style, drawing.propsLocation, drawing.report), modifier) {
        if (!LocalSduiMeasureOnly.current) content()
    }
}

/** アプリが登録した部品。中身はアプリが描き、スタイルは外側で掛ける（仕様 13.3 節）。 */
@Composable
@NonRestartableComposable
private fun CustomNode(component: SduiComponent.Unknown, drawing: SduiNodeDrawing, modifier: Modifier) {
    val context = drawing.context
    // 登録の無いものは SduiNodeView が外している。
    val custom = context.components.builder(component.type) ?: return
    val customNode = SduiCustomNode(
        type = component.type,
        id = drawing.node.id,
        props = SduiProps(drawing.props, drawing.propsLocation, context.theme, drawing.report),
        node = drawing.node,
        location = drawing.location,
        locals = drawing.locals,
        itemKeys = drawing.itemKeys,
        context = drawing.inner,
        fireEvent = drawing.fire,
    )
    BoundedNode(drawing) { Box(modifier) { custom(customNode) } }
}

/** 部品 [component] の文字の見た目を Compose に写す。 */
@Composable
private fun SduiTextStyle.compose(component: SduiComponent): TextStyle =
    compose(defaultTextColor(), LocalLayoutDirection.current, LocalSduiSettings.current.fonts, boxes = component is SduiComponent.Text || component is SduiComponent.Button)

/** 指定なしの文字の色。暗いモードでは白、それ以外は黒（SwiftUI の `primary` と同じ。仕様 13 節）。 */
@Composable
private fun defaultTextColor(): Color = if (isSystemInDarkTheme()) Color.White else Color.Black

/** 押せないボタンの薄さ。 */
private const val DISABLED_ALPHA = 0.4f
