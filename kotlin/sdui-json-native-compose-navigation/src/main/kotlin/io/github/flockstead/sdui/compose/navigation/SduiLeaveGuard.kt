package io.github.flockstead.sdui.compose.navigation

import android.util.Log
import androidx.activity.OnBackPressedCallback
import androidx.activity.findViewTreeOnBackPressedDispatcherOwner
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalView
import androidx.navigationevent.NavigationEventInfo
import androidx.navigationevent.compose.LocalNavigationEventDispatcherOwner
import androidx.navigationevent.compose.NavigationBackHandler
import androidx.navigationevent.compose.rememberNavigationEventState
import io.github.flockstead.sdui.core.JsonValueParseException
import io.github.flockstead.sdui.core.SduiStateSnapshot
import io.github.flockstead.sdui.core.document.SduiLeaveGuard
import io.github.flockstead.sdui.core.document.SduiNavigationBar
import io.github.flockstead.sdui.core.document.SduiNavigationStack

/**
 * 離れる前の確認（`navigation.confirmLeave`。仕様 1.4 節）。利用者の操作で画面を閉じる所はどれもここを通す。
 * 確かめるかはコアの [SduiLeaveGuard] が決め、ここはその値を持って、変わったら描き直させるだけ。
 */
internal class LeaveGuard(private val stack: () -> SduiNavigationStack?) {
    private var state by mutableStateOf(SduiLeaveGuard())

    /** アプリが終わらされる前に保存する文字列。確認が無ければ `null`。長すぎても保存しない（保存の大きさの上限で落ちないように）。 */
    fun save(): String? {
        val text = state.saved ?: return null
        if (text.toByteArray().size <= SduiStateSnapshot.MAX_BYTES) return text
        Log.w(LOG_TAG, "confirmLeave is too large to save")
        return null
    }

    /** [save] から戻す。 */
    fun restore(text: String) {
        try {
            state = SduiLeaveGuard.restored(text)
        } catch (e: JsonValueParseException) {
            Log.w(LOG_TAG, "saved confirmLeave is unreadable", e)
        }
    }

    /** 今出す確認。確かめている間にいちばん上の画面が替わっていたら `null`。 */
    val asking: SduiLeaveGuard.Asking? get() = state.asking?.takeIf { it.top == stack()?.entries?.lastOrNull()?.id }

    fun update(id: Long, confirm: SduiNavigationBar.ConfirmLeave?) {
        state = state.setting(id, confirm)
    }

    /** 履歴から消えた画面の分を捨てる。 */
    fun keep(ids: Set<Long>) {
        state = state.keeping(ids)
    }

    /** [id] の画面から上を閉じる前に出す確認。 */
    fun confirmFor(id: Long): SduiNavigationBar.ConfirmLeave? = stack()?.let { state.confirmClosing(id, it) }

    /** 確認が要るなら出して `true`。要らなければ `false`（呼んだ側がすぐ閉じてよい）。 */
    fun asks(id: Long): Boolean = show(stack()?.let { state.askingToClose(id, it) })

    /** 選んでいるタブをもう一度押した（最初の画面の上を全部閉じる）。 */
    fun asksToReturn(): Boolean = show(stack()?.let(state::askingToReturn))

    private fun show(next: SduiLeaveGuard?): Boolean {
        state = next ?: return false
        return true
    }

    fun answered() {
        state = state.answered()
    }
}

/** 今の確認の窓。戻る操作・窓の外を押したら、とどまる。 */
@Composable
internal fun LeaveConfirmation(guard: LeaveGuard, close: (Long) -> Unit) {
    val asking = guard.asking ?: return
    AlertDialog(
        onDismissRequest = guard::answered,
        title = { Text(asking.confirm.title) },
        text = asking.confirm.message?.let { { Text(it) } },
        confirmButton = {
            TextButton(
                onClick = {
                    guard.answered()
                    close(asking.id)
                },
                colors = ButtonDefaults.textButtonColors(contentColor = MaterialTheme.colorScheme.error),
            ) { Text(asking.confirm.leave) }
        },
        dismissButton = { TextButton(onClick = guard::answered) { Text(asking.confirm.stay) } },
    )
}

/** [id] の画面に確認があり、履歴のいちばん上にある間、OS の戻る操作を受けて確かめる（閉じる動きの下見は出さない）。 */
@Composable
internal fun LeaveBackHandler(id: Long, guard: LeaveGuard, isTop: () -> Boolean) {
    // 戻る操作の受け口が無い入れ物（プレビューなど）では登録しない。
    if (LocalNavigationEventDispatcherOwner.current == null) return
    NavigationBackHandler(
        state = rememberNavigationEventState(currentInfo = NavigationEventInfo.None),
        isBackEnabled = guard.confirmFor(id) != null && isTop(),
        onBackCompleted = { guard.asks(id) },
    )
}

/**
 * [id] から始まるシートに確認がある間、シートの窓の戻る操作を先に受けて確かめる。Material 3 のシートに受けさせると、戻る
 * ジェスチャーで縮めたシートを、とどまっても元の大きさに戻さない。
 */
@Composable
internal fun LeaveSheetBackHandler(id: Long, guard: LeaveGuard) {
    // シートの窓の受け口（LocalOnBackPressedDispatcherOwner は、外の Activity のものを指すことがある）。
    val dispatcher = LocalView.current.findViewTreeOnBackPressedDispatcherOwner()?.onBackPressedDispatcher ?: return
    val callback = remember(id, guard) {
        object : OnBackPressedCallback(false) {
            override fun handleOnBackPressed() {
                guard.asks(id)
            }
        }
    }
    val asks = guard.confirmFor(id) != null
    SideEffect { callback.isEnabled = asks }
    DisposableEffect(dispatcher, callback) {
        dispatcher.addCallback(callback)
        onDispose { callback.remove() }
    }
}
