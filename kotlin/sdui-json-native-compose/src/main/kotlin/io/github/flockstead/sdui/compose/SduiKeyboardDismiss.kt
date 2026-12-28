package io.github.flockstead.sdui.compose

import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.waitForUpOrCancellation
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.remember
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Modifier
import androidx.compose.ui.composed
import androidx.compose.ui.focus.FocusManager
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.input.nestedscroll.NestedScrollConnection
import androidx.compose.ui.input.nestedscroll.NestedScrollSource
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.PointerInputScope
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.LayoutCoordinates
import androidx.compose.ui.layout.boundsInWindow
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.platform.LocalFocusManager
import kotlinx.coroutines.Job
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch

/**
 * 画面の中をスクロールするか、入力欄の外をタップしたら、入力欄のフォーカスを外してキーボードを下げる（仕様 13.1 節）。
 * iOS の `scrollDismissesKeyboard(.interactively)` と、窓に付けた欄の外のタップの認識に合わせる。
 *
 * - スクロール: 中のスクロール（`scroll`・`list`・`grid`・`pager`）が指で動いたときに、入れ子のスクロールで知る。量は横取りしない。
 * - タップ: 子より先に見る順番（Initial）で指の上げ下げを見るだけで、消費しない（下のボタン・`onTap` にもそのまま届く）。
 *   入力欄の上のタップでは下げない（欄の中でカーソルを動かす・ほかの欄へ移る）。欄の場所は [SduiKeyboardFields] に集める。
 */
internal fun Modifier.sduiDismissKeyboard(fields: SduiKeyboardFields): Modifier = composed {
    val focus = LocalFocusManager.current
    val gesture = remember { GestureHolder() }
    val connection = remember(focus, gesture) { DismissOnScroll(focus, gesture) }
    nestedScroll(connection)
        .onGloballyPositioned { gesture.area = it }
        .pointerInput(gesture) { trackMoves(gesture) }
        .pointerInput(focus, fields) {
            awaitEachGesture {
                val down = awaitFirstDown(requireUnconsumed = false, pass = PointerEventPass.Initial)
                // 入力欄の上で始まったジェスチャ（欄の中を横に送って続きを見るなど）では、スクロールでも下げない。
                gesture.startedOnField = gesture.toWindow(down.position)?.let(fields::contains) ?: false
                val up = waitForUpOrCancellation(pass = PointerEventPass.Initial) ?: return@awaitEachGesture
                // 指を動かしたもの（スクロール）はタップとして扱わない（スクロールの側で下げる）。
                if ((up.position - down.position).getDistance() > viewConfiguration.touchSlop) return@awaitEachGesture
                // 長押しもタップではない（長押しの列が `focus` で移した先を外さない）。
                if (up.uptimeMillis - down.uptimeMillis >= viewConfiguration.longPressTimeoutMillis) return@awaitEachGesture
                if (!gesture.startedOnField && gesture.toWindow(up.position)?.let(fields::contains) == false) focus.clearFocus()
            }
        }
}

/**
 * 指がスクロールとみなす幅より動いたかを覚える。動いた量は、指の動きより後のコルーチンでスクロールに届く（速く払うと、指が離れた後に
 * まとめて届く）ので、離れてから 1 フレームは覚えておく。
 */
private suspend fun PointerInputScope.trackMoves(gesture: GestureHolder) = coroutineScope {
    var forget: Job? = null
    awaitEachGesture {
        val down = awaitFirstDown(requireUnconsumed = false, pass = PointerEventPass.Initial)
        forget?.cancel()
        gesture.moved = false
        gesture.dismissed = false
        do {
            val event = awaitPointerEvent(PointerEventPass.Initial)
            if (event.changes.any { it.id == down.id && (it.position - down.position).getDistance() > viewConfiguration.touchSlop }) gesture.moved = true
        } while (event.changes.any { it.pressed })
        forget = launch {
            withFrameNanos {}
            gesture.moved = false
        }
    }
}

/** 今のジェスチャの様子と、タップを受ける所の場所（窓の座標に直すため）。描き直しの合図にしない。 */
private class GestureHolder {
    var area: LayoutCoordinates? = null
    var startedOnField = false
    var dismissed = false

    /** 触れた指が、スクロールとみなす幅より動いたか（離れて 1 フレームで戻す）。 */
    var moved = false

    fun toWindow(position: Offset): Offset? = area?.takeIf { it.isAttached }?.localToWindow(position)
}

/**
 * 指で動かしたスクロールが始まったら、フォーカスを 1 回だけ外す（入力欄の上で始まったジェスチャは除く）。
 *
 * 画面の外にある欄・ボタンへフォーカスを移すと（`focus` アクション・外付けのキーボードの Tab）、Compose がそれを見える所まで送る。
 * これも `UserInput` で届くので、指が動いたときだけ外す（外すと、移したばかりのフォーカスが消える）。
 */
private class DismissOnScroll(private val focus: FocusManager, private val gesture: GestureHolder) : NestedScrollConnection {
    override fun onPreScroll(available: Offset, source: NestedScrollSource): Offset {
        if (source == NestedScrollSource.UserInput && gesture.moved && available != Offset.Zero && !gesture.startedOnField && !gesture.dismissed) {
            gesture.dismissed = true
            focus.clearFocus()
        }
        return Offset.Zero
    }
}

/** 画面の中の入力欄の置き場所。欄の上のタップでキーボードを下げないために使う。描画とは別に持つ（描き直しの合図にしない）。 */
internal class SduiKeyboardFields {
    private val fields = mutableMapOf<Any, LayoutCoordinates>()

    /** 置かれている欄の今の場所で確かめる（置かれなくなった欄の古い場所を使わない）。 */
    fun contains(point: Offset): Boolean = fields.values.any { it.isAttached && it.boundsInWindow().contains(point) }

    fun put(owner: Any, coordinates: LayoutCoordinates) {
        fields[owner] = coordinates
    }

    fun remove(owner: Any) {
        fields.remove(owner)
    }
}

/** 今の画面の入力欄の場所の集まり（`SduiView` が渡す。無ければ集めない）。 */
internal val LocalSduiKeyboardFields = staticCompositionLocalOf<SduiKeyboardFields?> { null }

/** 入力欄に付けて、その場所を [LocalSduiKeyboardFields] に知らせる。 */
@Composable
internal fun Modifier.sduiKeyboardField(): Modifier {
    val fields = LocalSduiKeyboardFields.current ?: return this
    val owner = remember { Any() }
    DisposableEffect(fields, owner) { onDispose { fields.remove(owner) } }
    return onGloballyPositioned { fields.put(owner, it) }
}
