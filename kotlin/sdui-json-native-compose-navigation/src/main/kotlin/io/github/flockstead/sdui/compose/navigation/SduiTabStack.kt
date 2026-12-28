package io.github.flockstead.sdui.compose.navigation

import androidx.compose.foundation.layout.Box
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.layout.layoutId
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.navigationevent.compose.LocalNavigationEventDispatcherOwner
import androidx.navigationevent.compose.rememberNavigationEventDispatcherOwner

/**
 * 開いたタブの画面（[TabLayer]）を重ねて置く。選んでいないタブは測らず置かない（描かず、触れず、読み上げにも出ない）。
 * 切り替えの途中は、薄れていく前のタブ [leavingId]（下）と選んだタブ（上）を重ね、[frame] の濃さと大きさで描く。
 */
@Composable
internal fun TabStack(selectedId: String, leavingId: String?, frame: () -> TabSwitchFrame, content: @Composable () -> Unit, modifier: Modifier) {
    Layout(content, modifier) { measurables, constraints ->
        // 前のタブは薄れ切ったら置かない。同じ子を 2 回測ると落ちるので、選んだタブは前のタブとして測らない
        // （tabSwitchStart はそうならないように決めるが、念のため）。
        fun measured(id: String?) = measurables.firstOrNull { id != null && it.layoutId == id }?.measure(constraints)
        val under = measured(leavingId?.takeIf { it != selectedId })
        val placeable = measured(selectedId)
        layout(constraints.maxWidth, constraints.maxHeight) {
            under?.placeWithLayer(0, 0) {
                val f = frame()
                alpha = f.leavingAlpha
                scaleX = f.leavingScale
                scaleY = f.leavingScale
            }
            placeable?.placeWithLayer(0, 0) {
                val f = frame()
                alpha = f.enteringAlpha
                scaleX = f.enteringScale
                scaleY = f.enteringScale
            }
        }
    }
}

/** [TabStack] に置く、タブ [id] の画面。薄れていく前のタブは、押せず・読み上げにも出さない（不透明度では当たり判定も意味の木も切れない）。 */
@Composable
internal fun TabLayer(id: String, selectedId: String, leavingId: String?, content: @Composable () -> Unit) {
    val input = endInputOnLeave(selected = id == selectedId)
    Box(Modifier.layoutId(id).then(input).then(if (id == leavingId) InactiveTab else Modifier)) {
        TabBackScope(enabled = id == selectedId, content)
    }
}

/**
 * 選ばれなくなったタブの中の欄に入力していたら、入力を終える。タブの画面は残すので、放っておくと見えない欄がフォーカスを持ち続け、
 * キーボードが新しいタブの上に残る（キーボードを出している間はタブのバーも出ない）。iOS は画面が窓から外れて閉じる。
 * フォーカスが中に残っているときだけ外すので、移った先の画面がすぐに欄へフォーカスを移していても邪魔しない。
 */
@Composable
private fun endInputOnLeave(selected: Boolean): Modifier {
    val focus = LocalFocusManager.current
    val holding = remember { booleanArrayOf(false) }
    LaunchedEffect(selected) { if (!selected && holding[0]) focus.clearFocus() }
    return Modifier.onFocusChanged { holding[0] = it.hasFocus }
}

/**
 * [enabled] でなければ、中の画面（`NavDisplay`）の戻る操作を止める。NavDisplay は `LocalNavigationEventDispatcherOwner` の
 * dispatcher に登録するので、子の dispatcher を挟んで、選んでいないタブの分を切る（残したタブが OS の戻る操作を取らないように）。
 */
@Composable
internal fun TabBackScope(enabled: Boolean, content: @Composable () -> Unit) {
    val owner = rememberNavigationEventDispatcherOwner(enabled = enabled)
    CompositionLocalProvider(LocalNavigationEventDispatcherOwner provides owner, content = content)
}

/** 薄れていく途中の前のタブ。触れたものを中の画面より先に消費し、意味の木から外す。 */
private val InactiveTab: Modifier =
    Modifier
        .clearAndSetSemantics {}
        .pointerInput(Unit) {
            awaitPointerEventScope {
                while (true) awaitPointerEvent(PointerEventPass.Initial).changes.forEach { it.consume() }
            }
        }
