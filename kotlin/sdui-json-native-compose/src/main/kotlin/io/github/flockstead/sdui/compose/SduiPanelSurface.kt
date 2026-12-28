package io.github.flockstead.sdui.compose

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.animate
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.Orientation
import androidx.compose.foundation.gestures.draggable
import androidx.compose.foundation.gestures.rememberDraggableState
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.State
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.dismiss
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import io.github.flockstead.sdui.core.component.SduiComponent
import io.github.flockstead.sdui.core.component.SduiPanelEdge
import io.github.flockstead.sdui.core.component.drawerWidth
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch

/*
 * パネル（`panel`）の幕と、下から出るシート・横から出る引き出し。形と色は Material 3 の標準の値を写す
 * （sdui-json-native-compose は Material に依存しない）。中身と開閉の決まりは SduiPanelView.kt。
 */

/** 幕と、下から出るシート・横から出る引き出し。幕を押す・出てきた辺へ払う・戻る操作で [requestDismiss]。[open] が偽になったら出ていき、出きったら [closed]。初めて描くときに [entered] なら、開く動きをせずに出きった所から描く。 */
@Composable
internal fun PanelSurface(
    edge: SduiPanelEdge,
    ground: Color?,
    open: Boolean,
    entered: Boolean,
    requestDismiss: () -> Unit,
    closed: () -> Unit,
    content: @Composable (bottomSheet: Boolean) -> Unit,
) {
    // 0 は隠れた所、1 は出きった所。
    val progress = remember { Animatable(if (open && entered) 1f else 0f) }
    val latestClosed by rememberUpdatedState(closed)
    LaunchedEffect(open) {
        if (open) {
            progress.animateTo(1f, tween(ENTER_MILLIS))
        } else {
            progress.animateTo(0f, tween(EXIT_MILLIS))
            latestClosed()
        }
    }
    val scope = rememberCoroutineScope()
    BoxWithConstraints(Modifier.fillMaxSize()) {
        // 出る前のシートは、窓の高さの分だけ下に隠す。
        val drag = remember { PanelDrag(scope, extent = constraints.maxHeight.toFloat()) }
        Box(
            Modifier
                .fillMaxSize()
                .graphicsLayer { alpha = progress.value * (1f - drag.fraction) }
                .background(SCRIM)
                // 幕は読み上げに出さない（閉じるのはパネルの「閉じる」操作。iOS と同じ）。
                .clearAndSetSemantics {}
                .clickable(interactionSource = remember { MutableInteractionSource() }, indication = null, onClick = requestDismiss),
        )
        if (edge == SduiPanelEdge.BOTTOM) {
            PanelSheet(ground, progress.asState(), drag, requestDismiss) { content(true) }
        } else {
            PanelDrawer(edge, ground, progress.asState(), drag, maxWidth, requestDismiss) { content(false) }
        }
    }
}

/** パネルを指で払っている様子。 */
@Stable
private class PanelDrag(private val scope: CoroutineScope, extent: Float) {
    /** 払う向きのパネルの大きさ（px。シートの高さ・引き出しの幅）。 */
    var extent by mutableFloatStateOf(extent)

    /** 払っている量（px。出てきた辺へ向かう向きが正）。 */
    var offset by mutableFloatStateOf(0f)
        private set

    /** 払った割合（0〜1。幕をこれに合わせて薄くする）。 */
    val fraction: Float get() = (offset / extent.coerceAtLeast(1f)).coerceIn(0f, 1f)

    /** 払い終えて元に戻す動き（また払い始めたら止める）。 */
    private var settling: Job? = null

    fun start() {
        settling?.cancel()
    }

    fun move(delta: Float) {
        offset = (offset + delta).coerceAtLeast(0f)
    }

    /** 指を離した。[flung]（出てきた辺へ速く払った）か、大きく払っていたら [requestDismiss]。 */
    fun stop(flung: Boolean, requestDismiss: () -> Unit) {
        if (flung || offset > extent / 3) requestDismiss()
        settling?.cancel()
        settling = scope.launch { animate(offset, 0f, animationSpec = tween(EXIT_MILLIS)) { value, _ -> offset = value } }
    }
}

/** 出てきた辺へ払う・読み上げの「閉じる」で [requestDismiss]。[sign] は出てきた辺の向き（画面の座標で -1 は左、1 は右・下）。 */
@Composable
private fun Modifier.panelDismiss(drag: PanelDrag, orientation: Orientation, sign: Float, requestDismiss: () -> Unit): Modifier {
    val flingVelocity = with(LocalDensity.current) { FLING_VELOCITY.toPx() }
    return semantics {
        dismiss {
            requestDismiss()
            true
        }
    }.draggable(
        rememberDraggableState { delta -> drag.move(delta * sign) },
        orientation,
        onDragStarted = { drag.start() },
        onDragStopped = { velocity -> drag.stop(flung = velocity * sign > flingVelocity, requestDismiss) },
    )
}

/** 下から出るシート（Material 3 のボトムシート）。 */
@Composable
private fun BoxScope.PanelSheet(ground: Color?, progress: State<Float>, drag: PanelDrag, requestDismiss: () -> Unit, content: @Composable () -> Unit) {
    val systemDark = isSystemInDarkTheme()
    // 掴むところの色は、地の明るさで選ぶ（地を書いたときは端末の見た目でなく地に合わせる）。
    val dark = if (ground != null) ground.luminance() < 0.5f else systemDark
    Column(
        Modifier
            .align(Alignment.BottomCenter)
            .widthIn(max = SHEET_MAX_WIDTH)
            .fillMaxWidth()
            .windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Top))
            .onGloballyPositioned { drag.extent = it.size.height.toFloat() }
            .graphicsLayer { translationY = (1f - progress.value) * drag.extent + drag.offset }
            .clip(RoundedCornerShape(topStart = SHEET_CORNER, topEnd = SHEET_CORNER))
            .background(ground ?: if (systemDark) CONTAINER_DARK else CONTAINER_LIGHT)
            .panelDismiss(drag, Orientation.Vertical, 1f, requestDismiss),
    ) {
        // 掴むところ（Material 3 のボトムシートのドラッグハンドル）。
        Box(Modifier.fillMaxWidth().padding(vertical = 22.dp), contentAlignment = Alignment.Center) {
            Box(Modifier.size(32.dp, 4.dp).clip(RoundedCornerShape(2.dp)).background(if (dark) HANDLE_DARK else HANDLE_LIGHT))
        }
        Box(
            Modifier
                .fillMaxWidth()
                .windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Bottom + WindowInsetsSides.Horizontal)),
        ) { content() }
    }
}

/** 横（[edge]）から出る引き出し（Material 3 のモーダルのナビゲーションドロワー）。 */
@Composable
private fun BoxScope.PanelDrawer(
    edge: SduiPanelEdge,
    ground: Color?,
    progress: State<Float>,
    drag: PanelDrag,
    windowWidth: Dp,
    requestDismiss: () -> Unit,
    content: @Composable () -> Unit,
) {
    val start = edge == SduiPanelEdge.START
    val width = SduiComponent.Panel.drawerWidth(windowWidth.value.toDouble()).dp
    val widthPx = with(LocalDensity.current) { width.toPx() }
    SideEffect { drag.extent = widthPx }
    val rtl = LocalLayoutDirection.current == LayoutDirection.Rtl
    // 引き出しが隠れる向き（画面の座標で -1 は左、1 は右）。start は書き始め側。
    val hidingSign = if (start != rtl) -1f else 1f
    val corner = if (start) RoundedCornerShape(topEnd = DRAWER_CORNER, bottomEnd = DRAWER_CORNER) else RoundedCornerShape(topStart = DRAWER_CORNER, bottomStart = DRAWER_CORNER)
    Box(
        Modifier
            .align(if (start) Alignment.CenterStart else Alignment.CenterEnd)
            .width(width)
            .fillMaxHeight()
            .graphicsLayer { translationX = hidingSign * ((1f - progress.value) * widthPx + drag.offset) }
            .clip(corner)
            .background(ground ?: if (isSystemInDarkTheme()) CONTAINER_DARK else CONTAINER_LIGHT)
            .panelDismiss(drag, Orientation.Horizontal, hidingSign, requestDismiss)
            // 安全領域は上下と、出てきた辺の側だけ（反対側の切り欠きで中身を縮めない）。
            .windowInsetsPadding(
                WindowInsets.safeDrawing.only(WindowInsetsSides.Vertical + if (start) WindowInsetsSides.Start else WindowInsetsSides.End),
            ),
    ) { content() }
}

private const val ENTER_MILLIS = 300
private const val EXIT_MILLIS = 250

/** 払って閉じる速さ（dp / 秒。画面の密度に依らない）。 */
private val FLING_VELOCITY = 1_000.dp

/** Material 3 の幕（scrim を 32%）。 */
private val SCRIM = Color.Black.copy(alpha = 0.32f)

/** Material 3 の surfaceContainerLow（シート・ドロワーの地）。 */
private val CONTAINER_LIGHT = Color(0xFFF7F2FA)
private val CONTAINER_DARK = Color(0xFF1D1B20)

/** Material 3 の onSurfaceVariant を 40% にしたドラッグハンドル。 */
private val HANDLE_LIGHT = Color(0x6649454F)
private val HANDLE_DARK = Color(0x66CAC4D0)

/** Material 3 のボトムシートの幅の上限と角。 */
private val SHEET_MAX_WIDTH = 640.dp
private val SHEET_CORNER = 28.dp

/** Material 3 のモーダルのナビゲーションドロワーの角。 */
private val DRAWER_CORNER = 16.dp
