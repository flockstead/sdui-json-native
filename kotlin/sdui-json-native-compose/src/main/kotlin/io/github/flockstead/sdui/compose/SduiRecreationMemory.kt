package io.github.flockstead.sdui.compose

import android.os.SystemClock
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.MutableState
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.platform.LocalContext
import java.util.UUID

/**
 * 利用者の操作の途中（開いた一覧・入力の位置など）を、Activity の作り直し（端末の回転・ダークへの切り替え・文字の大きさの変更）の
 * 間だけ覚える。iOS は回転でビューを作り直さないので、何もしなくても残る。別の画面へ行って戻ったときは覚えていない。
 */
internal class SduiRecreationMemory(val key: String) {
    /** 前の Activity から外れるときに、残す値を返す（残すものが無ければ `null`）。 */
    var save: () -> IntArray? = { null }

    /** 直前の作り直しで残した値。1 度だけ返す。 */
    fun take(): IntArray? = SduiRecreationStore.take(key)
}

/**
 * 作り直しの間だけ値を預かる所。保存するのは場所の印だけで、値はここ（同じプロセスのメモリ）に置く。値を `rememberSaveable` に置くと、
 * アプリが裏にいる間に構成が変わったとき（止まるときに保存した後で作り直しが決まる）や、画面の履歴・一覧の中（外すときに
 * もう一度保存する）で失われる。メインスレッドだけで触る。
 */
private object SduiRecreationStore {
    private class Entry(val value: IntArray, val savedAt: Long)

    private val entries = HashMap<String, Entry>()

    fun put(key: String, value: IntArray) {
        // 出直さなかったもの（一覧の外に出た項目など）を残さない。
        entries.values.removeAll { !it.isFresh }
        entries[key] = Entry(value, SystemClock.elapsedRealtime())
    }

    /** ずっと後に出てきた項目が勝手に開いたりしないよう、作り直しのすぐ後でなければ捨てる。 */
    fun take(key: String): IntArray? = entries.remove(key)?.takeIf { it.isFresh }?.value

    private val Entry.isFresh: Boolean get() = SystemClock.elapsedRealtime() - savedAt in 0..FRESH_MILLIS
}

/** [SduiRecreationMemory] を覚える。値を取るのは外れるときで、後から書いた効果ほど先に片づくので、値を消す効果より後に呼ぶ。 */
@Composable
internal fun rememberSduiRecreationMemory(): SduiRecreationMemory {
    val key = rememberSaveable { UUID.randomUUID().toString() }
    val memory = remember(key) { SduiRecreationMemory(key) }
    val activity = LocalContext.current.findActivity()
    DisposableEffect(memory, activity) {
        onDispose { if (activity?.isChangingConfigurations == true) memory.save()?.let { SduiRecreationStore.put(memory.key, it) } }
    }
    return memory
}

/**
 * 重ねて出す一覧（`picker`・`menu`）が開いているか。作り直しでは開いたまま、[enabled] が変わったら閉じた状態に戻す。別のタブへ移った・
 * 上にシートが乗ったときも閉じる（一覧は別の窓なので、残すと新しいタブの手前に出たままになる）。
 */
@Composable
internal fun rememberSduiOpenState(enabled: Boolean): MutableState<Boolean> {
    val memory = rememberSduiRecreationMemory()
    val shown = LocalSduiScreenVisibility.current == SduiScreenVisibility.SHOWN
    val open = remember(enabled, shown) { mutableStateOf(memory.take() != null) }
    SideEffect { memory.save = { if (open.value) IntArray(0) else null } }
    return open
}

/** 作り直す前の値を使う長さ（ミリ秒）。作り直した画面を描くまでには十分な長さ。 */
private const val FRESH_MILLIS = 5_000L
