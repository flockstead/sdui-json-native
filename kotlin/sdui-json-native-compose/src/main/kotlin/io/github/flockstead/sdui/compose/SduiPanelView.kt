package io.github.flockstead.sdui.compose

import androidx.compose.foundation.background
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.listSaver
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.positionInRoot
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.semantics.dismiss
import androidx.compose.ui.unit.toSize
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.compose.ui.window.DialogWindowProvider
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.component.SduiAxis
import io.github.flockstead.sdui.core.component.SduiComponent
import io.github.flockstead.sdui.core.component.dismisses
import io.github.flockstead.sdui.core.component.isOpen
import io.github.flockstead.sdui.core.data.SduiDataScope
import io.github.flockstead.sdui.core.document.SduiNode
import io.github.flockstead.sdui.core.style.SduiStyle

/*
 * 画面の中に重ねるパネル（`panel`。仕様 13 節）。置いた場所では何も並べず（場所も間隔も取らない）、開いている間だけ
 * ダイアログの窓（ナビゲーションバー・タブのバーの上）に、Material 3 のボトムシート・モーダルのナビゲーションドロワーの形で描く。
 * sdui-json-native-compose は Material に依存しないので、形と色は Material 3 の標準の値を写す。
 */

/** パネルのノード。開いているかは `bind` の Store の値だけで決める。 */
@Composable
internal fun SduiPanelNode(
    node: SduiNode,
    panel: SduiComponent.Panel,
    style: SduiStyle,
    location: String,
    propsLocation: String,
    locals: Map<String, JsonValue>,
    itemKeys: List<String>,
    outerContext: SduiRenderContext,
    context: SduiRenderContext,
) {
    val store = context.model.store
    val bind = panel.bind
    val open = SduiComponent.Panel.isOpen(bind?.let { store.value(it) } ?: JsonValue.Null, "$propsLocation.bind", context.report)
    // 閉じる動きの間は、open が偽でもダイアログを出したままにする。
    var presented by remember { mutableStateOf(open) }
    // 選んでいないタブの画面のパネルは出さない（別の窓なので、画面を置かなくても新しいタブの上に残ってしまう）。開いたままなら、
    // そのタブに戻ったときに開き直す（選んでいないタブのシートと同じ。仕様 13 節）。
    val visibility = LocalSduiScreenVisibility.current
    val hidden = visibility == SduiScreenVisibility.HIDDEN
    // 後から出した窓ほど手前に来るので、上にシートが乗っている間に新しく出すと、シートの上に出てしまう。先に出していたパネルだけを残し、
    // シートの下で開いた・Activity を作り直したパネルは、シートが閉じてから出す（仕様 13 節）。
    var showing by remember { mutableStateOf(false) }
    val waits = visibility == SduiScreenVisibility.OVERLAID && !showing
    // もう出してあるパネルか。Activity を作り直しても覚え、開く動きをやり直さない（iOS は回転でパネルを開き直さない）。
    var entered by rememberSaveable { mutableStateOf(false) }
    SideEffect {
        entered = open && !hidden && (entered || !waits)
        if (hidden || waits) {
            presented = false
        } else if (open) {
            presented = true
        }
        showing = !hidden && !waits && (open || presented)
    }
    // 開いた回数。閉じる動きの途中で開き直しても、中身を作り直して onAppear・data を始め直す（「開くたびに」。iOS と同じ）。
    // Activity を作り直しても覚える（番号が変わると、中のスクロール・入力の選択が戻らない）。
    val generation = rememberSaveable(saver = PanelOpenings.Saver) { PanelOpenings(open) }.generation(open)
    // 中身は窓が付いてから組み立てるので、それまでは「中身が出直さなかった」と決めさせない（SduiScreenModel.openingWindows）。
    val opening = remember { PanelOpening(context.model) }
    if (waits && open && entered) {
        // 作り直しの前から出ていたパネルは、シートが閉じて出し直すまで、消えたことにしない（出入りのイベントを走らせない）。
        val owner = SduiDataScope.owner(location, itemKeys)
        DisposableEffect(context.model, owner) {
            context.model.waitingPanels += owner
            onDispose { context.model.waitingPanels -= owner }
        }
    }
    if (hidden || waits || (!open && !presented)) return
    val latestContext by rememberUpdatedState(context)
    val dismiss: () -> Unit = {
        // 利用者が閉じた。ほかのアクションがもう閉じていれば、二重に閉じない（panelDismiss）。
        val current = bind?.let { store.value(it) } ?: JsonValue.Null
        if (SduiComponent.Panel.dismisses(current, bind != null)) {
            write(node, JsonValue.Bool(false), bind, location, propsLocation, itemKeys, locals, latestContext)
            fireEvent(node, "onDismiss", location, itemKeys, locals, latestContext)
        }
    }
    // 窓の中に、開いた所の見た目（固定した見た目）を引き継ぐ。
    val appearance = sduiWindowAppearance()
    val density = LocalDensity.current
    DisposableEffect(opening) {
        opening.start()
        onDispose { opening.end() }
    }
    Dialog(
        onDismissRequest = dismiss,
        properties = DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false, dismissOnClickOutside = false),
    ) {
        // Dialog の窓の暗転と出入りの動きは使わない（幕と動きは自分で描く。暗転が幕に重ならないように）。
        val window = (LocalView.current.parent as? DialogWindowProvider)?.window
        SideEffect {
            window?.setDimAmount(0f)
            window?.setWindowAnimations(0)
        }
        SduiFixedAppearance(appearance) {
            // ノードの背景の色は、シート・引き出しの地（掴むところ・角を含む）に塗る。無ければ Material 3 の地。
            PanelSurface(panel.edge, style.background?.compose, open, entered, dismiss, closed = { presented = false }) { bottomSheet ->
                SduiKeepTextScaling(density) {
                    key(generation) { PanelContent(node, style, location, locals, itemKeys, outerContext, context, bottomSheet) }
                    // 中身の出入りを伝えた後に置く（中身は窓の大きさが決まってから組み立てる）。
                    DisposableEffect(opening) {
                        opening.end()
                        onDispose { }
                    }
                }
            }
        }
    }
}

/** パネルの窓を出してから、中身を組み立てるまで（[SduiScreenModel.openingWindows] に数える）。 */
private class PanelOpening(private val model: SduiScreenModel) {
    private var counted = false

    fun start() {
        if (counted) return
        counted = true
        model.openingWindows++
    }

    fun end() {
        if (!counted) return
        counted = false
        model.openingWindows--
    }
}

/** パネルの中身。`column` と同じに上から縦に並べる。開くたびに `onAppear` とノードの `data` を始める。 */
@Composable
private fun PanelContent(
    node: SduiNode,
    style: SduiStyle,
    location: String,
    locals: Map<String, JsonValue>,
    itemKeys: List<String>,
    outerContext: SduiRenderContext,
    context: SduiRenderContext,
    bottomSheet: Boolean,
) {
    val fire: (String) -> Unit = { event -> fireEvent(node, event, location, itemKeys, locals, context) }
    val inner = enterNodeData(node, location, itemKeys, locals, outerContext, context)
    // 開いたとき・閉じたときに 1 回ずつ（回転などの作り直しでは走らない。仕様 1.1 節）。
    SduiAppearanceEvents(node, location, itemKeys, context, fire)
    // 締め切りに達したら onExpire を 1 回だけ実行する（中身が出ている間。仕様 1.1 節）。
    SduiExpiryWatch(node, location, itemKeys, if (locals.isEmpty()) context.scope else context.scope.adding(locals), context, fire)
    val recorder = LocalSduiFrameRecorder.current
    val id = node.id
    val probe = if (recorder != null && id != null) {
        Modifier.onGloballyPositioned { recorder.record(id, Rect(it.positionInRoot(), it.size.toSize())) }
    } else {
        Modifier
    }
    // 下から出るシートは中身の高さにする（分け合う子は、残りまでで中身の大きさ。iOS の測り方と同じ）。
    // 引き出しは高さが窓いっぱいなので、分け合う子が残りを取る。
    // パネルの中は外側の scroll の中ではない。
    CompositionLocalProvider(
        LocalSduiUnboundedAxes provides emptySet(),
        LocalSduiScrollingAxes provides emptySet(),
        // パネルは別の窓なので、中のスクロールは外の並びに届かない。
        LocalSduiScrollEcho provides null,
    ) {
        // 中身の枠はパネルの幅いっぱい。width を書いたら、その幅で書き始め側に寄せる（iOS と同じ）。
        Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.TopStart) {
            Column(
                probe.sduiStyle(style, maxLength(), Alignment.TopStart, dark = style.material != null && isSystemInDarkTheme()).fillMaxWidth(),
                horizontalAlignment = Alignment.Start,
            ) {
                Children(node, location, locals, itemKeys, inner, SduiChildSlot(SduiMainShare.InColumn(this, fill = !bottomSheet), SduiAxis.VERTICAL))
            }
        }
    }
}

/** 閉じた → 開いたの回数を数える（描くたびに今の開閉を渡す。状態ではないので、数えても描き直さない）。 */
private class PanelOpenings(private var open: Boolean, private var count: Int = 0) {
    fun generation(open: Boolean): Int {
        if (open && !this.open) count++
        this.open = open
        return count
    }

    companion object {
        val Saver = listSaver<PanelOpenings, Any>({ listOf(it.open, it.count) }, { PanelOpenings(it[0] as Boolean, it[1] as Int) })
    }
}
