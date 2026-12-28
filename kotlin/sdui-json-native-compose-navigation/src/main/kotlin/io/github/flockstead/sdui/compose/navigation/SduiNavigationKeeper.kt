package io.github.flockstead.sdui.compose.navigation

import android.os.SystemClock
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.Saver
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.LocalViewModelStoreOwner
import androidx.lifecycle.viewmodel.compose.viewModel
import io.github.flockstead.sdui.compose.SduiScreenCover
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import java.util.UUID

/**
 * 回転・ダークへの切り替え・文字の大きさの変更などで Activity を作り直す間、保存できない履歴の中身を持つ入れ物（仕様 1.5 節）。
 * iOS は回転でビューを作り直さないので、開いた画面の結果を待ったままでいる。Android も同じにする。
 *
 * - 結果を待つ `onResult` は保存できる形にしないので、履歴そのものを持っておき、保存した印と合ったら読み戻しの代わりに使う
 *   （プロセスの作り直しでは、この入れ物ごと消えるので、保存した形から読み戻す）。
 * - 上に開いたモーダルに覆われて外れている画面の預かり（[ScreenCovers]）を、作り直した後のホストに渡す。
 *
 * 持つのは作り直しの間だけで、Activity・ビューへの参照は、作り直した後のホストが引き継ぐと残らない。
 */
internal class SduiNavigationKeeper : ViewModel() {
    private val histories = LinkedHashMap<String, Pair<String, Any>>()
    private val covers = HashMap<String, Pair<ScreenCovers, Job?>>()
    private val searchFields = HashMap<String, Pair<SearchFieldMemory.Kept, Long>>()
    private var count = 0L

    /** プロセスの作り直しの前の印と合わないように、入れ物ごとに違う印にする。 */
    private val prefix = "$MARK${UUID.randomUUID()}:"

    /** [inner] の保存の形の先頭に印を足し、同じ印の履歴が残っていればそれを返す Saver。印の無い形（前の版の保存）も読む。 */
    fun <T : Any> saver(inner: Saver<T, ArrayList<Any>>): Saver<T, ArrayList<Any>> {
        val owner = "${count++}"
        return Saver(
            save = { value ->
                val saved = with(inner) { save(value) }
                if (saved == null) {
                    null
                } else {
                    // 同じ値を続けて保存したら同じ印にする（外側の保存の入れ物が、1 回の作り直しで 2 回保存することがある）。
                    val mark = histories.remove(owner)?.takeIf { it.second === value }?.first ?: "$prefix${count++}"
                    histories[owner] = mark to value
                    // 戻らないホスト（`if` で消したなど）の分を溜め続けない。溢れたら、保存した形から読み戻すだけ。
                    if (histories.size > MAX_HISTORIES) histories.remove(histories.keys.first())
                    ArrayList<Any>(saved.size + 1).apply {
                        add(mark)
                        addAll(saved)
                    }
                }
            },
            restore = { saved ->
                val mark = (saved.firstOrNull() as? String)?.takeIf { it.startsWith(MARK) }
                val restored = inner.restore(if (mark == null) saved else ArrayList(saved.drop(1)))
                val key = histories.entries.firstOrNull { it.value.first == mark }?.key
                val live = key?.let { histories.remove(it)?.second }

                @Suppress("UNCHECKED_CAST")
                if (restored == null || live == null || live::class != restored::class) restored else live as T
            },
        )
    }

    /**
     * Activity の作り直しで外れたホストの預かり。作り直した後のホストが [adoptCovers] で受け取らなければ、消えたことにする
     * （預かりは残す。作り直した後に選んでいなかったタブは、開いたときに受け取り、閉じた画面を捨てる）。
     */
    fun keepCovers(key: String, value: ScreenCovers) {
        val (kept, job) = covers[key] ?: return
        if (kept !== value) return
        job?.cancel()
        covers[key] = value to viewModelScope.launch {
            delay(ADOPT_LIMIT_MS)
            value.leave()
        }
    }

    /** 預かっているもの（受け取るのは、描いた結果が確定した後の [adoptCovers]）。 */
    fun keptCovers(key: String): ScreenCovers? = covers[key]?.first

    /** ホストが [value] を使い始めた。ホストが外れても（外側の画面の上に積んだなど）、戻ったときに同じものを使えるように持つ。 */
    fun adoptCovers(key: String, value: ScreenCovers) {
        covers[key]?.second?.cancel()
        covers[key] = value to null
    }

    /** [key] のホストがもう戻らない。 */
    fun dropCovers(key: String, value: ScreenCovers) {
        if (covers[key]?.first === value) covers.remove(key)?.second?.cancel()
    }

    /** [closed] の画面が履歴から消えた。その中に置いたホストの預かりを手放す（さらに中のホストのものも）。 */
    fun forgetCovers(closed: SduiScreenCover) {
        val gone = covers.filterValues { it.first.outer === closed }
        covers -= gone.keys
        for ((value, job) in gone.values) {
            job?.cancel()
            value.all.forEach(::forgetCovers)
        }
    }

    /** Activity の作り直しで外れた、使っている検索欄。 */
    fun keepSearchField(key: String, field: SearchFieldMemory.Kept) {
        val now = SystemClock.elapsedRealtime()
        searchFields.values.removeAll { now - it.second > ADOPT_LIMIT_MS }
        searchFields[key] = field to now
    }

    /** 直前の作り直しで預けたもの。1 度だけ返す。 */
    fun takeSearchField(key: String): SearchFieldMemory.Kept? =
        searchFields.remove(key)?.takeIf { SystemClock.elapsedRealtime() - it.second <= ADOPT_LIMIT_MS }?.first

    private companion object {
        const val MARK = "io.github.flockstead.sdui.navigation.kept:"

        /** 作り直した後のホストが出るのを待つ長さ。作り直しは続けて行われるので、ふつうは次の描画で受け取る。 */
        const val ADOPT_LIMIT_MS = 5_000L

        const val MAX_HISTORIES = 32
    }
}

/** この場所の持ち主（Activity・履歴の項目）の [SduiNavigationKeeper]。持ち主が無い（プレビューなど）なら `null`。 */
@Composable
internal fun rememberNavigationKeeper(): SduiNavigationKeeper? {
    val owner = LocalViewModelStoreOwner.current ?: return null
    return viewModel(viewModelStoreOwner = owner, key = KEEPER_KEY) { SduiNavigationKeeper() }
}

/** [inner] を [keeper] で包んだ Saver（持ち主が無ければ、そのまま）。 */
@Composable
internal fun <T : Any> rememberKeptSaver(keeper: SduiNavigationKeeper?, inner: Saver<T, ArrayList<Any>>): Saver<T, ArrayList<Any>> =
    remember(keeper, inner) { keeper?.saver(inner) ?: inner }

private const val KEEPER_KEY = "io.github.flockstead.sdui.navigation.keeper"
