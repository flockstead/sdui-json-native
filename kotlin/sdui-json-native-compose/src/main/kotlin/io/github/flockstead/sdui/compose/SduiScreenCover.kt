package io.github.flockstead.sdui.compose

import androidx.compose.runtime.ProvidableCompositionLocal
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.lifecycle.Lifecycle

/**
 * 履歴の 1 項目の画面が、上に開いたモーダルに覆われているだけか（まだ「出ている」か）を `SduiView` に伝える口（仕様 1.1 節）。
 *
 * Android の履歴（Navigation 3 など）は、モーダルを開くと下の画面をコンポジションから外す。iOS は下の画面を描いたままなので、
 * そのままだと Android だけ下の画面の `onDisappear` が走り、閉じて戻ると `onAppear` が走る。覆われて外れた画面は、消えたことにせず
 * （データソースも止めず）、戻ったらそのまま続ける。`SduiNavigationHost`・`SduiTabHost` は自分で渡す。画面の遷移を自前で描く
 * アプリは、項目ごとに 1 つ作り（`remember`）、[LocalSduiScreenCover] で渡す。Activity の作り直しをまたいで持つなら、作り直した後に [follow] を呼ぶ。画面が履歴から消えたら [close] を、
 * 履歴の表示ごと外れたら [leave] を呼ぶ（呼ばないと、閉じた画面の列・覆われた画面のデータソースが動き続ける）。
 *
 * @param outer 外側の画面のもの（外側が覆われていれば、中の画面も覆われている）。
 * @param isCovered この画面が、上に開いたモーダルのために外れる・外れているか。下の画面を描いたまま重ねる開き方（シートなど）では
 *   偽にする。ノードが外れるときにメインスレッドで読むので、値を返すだけにする。
 */
public class SduiScreenCover(private val outer: SduiScreenCover? = null, private val isCovered: () -> Boolean) {
    /** 覆われた・Activity を作り直しているために外れている `SduiView`。 */
    internal class Held(val leave: () -> Unit, val follow: (Lifecycle) -> Unit)

    private val covered = LinkedHashMap<String, Held>()

    /** 外れている（覆われた・上に画面を積まれた）`SduiView` を、もう戻らないときに捨てる処理。 */
    private val away = LinkedHashMap<String, () -> Unit>()

    /** 外れている `SduiView` のある、内側のもの（この画面の中に置いたホストの画面）。 */
    private val inner = LinkedHashSet<SduiScreenCover>()

    private var closed = false

    /** 画面（か、それを置いた外側の画面）が履歴から消えたか。閉じる動きの間は、まだ描いている。 */
    internal val isClosed: Boolean get() = closed || outer?.isClosed == true

    internal val covers: Boolean get() = isCovered() || outer?.covers == true

    /** [key] の `SduiView` が外れた。覆われた・Activity を作り直すだけなら [held]（画面はまだ出ている）。[discard] は、戻らずに画面が消えたときに呼ぶ。 */
    internal fun hold(key: String, held: Held?, discard: () -> Unit) {
        if (held != null) covered[key] = held
        away[key] = discard
        link()
    }

    /** [key] の `SduiView` が出直した。 */
    internal fun resume(key: String) {
        covered.remove(key)
        away.remove(key)
        unlink()
    }

    /** [key] の `SduiView` を [discard] で捨てる用が無くなった（後から預け直したものは残す）。 */
    internal fun forget(key: String, discard: () -> Unit) {
        if (away[key] === discard) resume(key)
    }

    private fun link() {
        val outer = outer ?: return
        outer.inner += this
        outer.link()
    }

    private fun unlink() {
        val outer = outer ?: return
        if (away.isNotEmpty() || inner.isNotEmpty()) return
        outer.inner -= this
        outer.unlink()
    }

    /**
     * 画面が履歴から消えた（もう戻らない）。外れていた `SduiView` の残りの列とデータソースを止めて捨てる（覆われて外れていたなら、
     * `onDisappear` を走らせてから）。
     * まだ描いている（閉じる動きの途中の）`SduiView` は、外れたときに止めて捨てる。閉じたものは使い直さない（項目ごとに新しく作る）。
     */
    public fun close() {
        closed = true
        val gone = away.values.toList()
        covered.clear()
        away.clear()
        inner.toList().forEach { it.close() }
        unlink()
        gone.forEach { it() }
    }

    /**
     * 履歴の表示ごと外れた・見えなくなった（別のタブを選んだなど。戻ることもある）。先に [isCovered] を偽にしてから呼ぶ。覆われて外れていた `SduiView` の `onDisappear` を走らせ、データソースを止める。
     * `state` は残し、戻って出直したら `onAppear` から始める。外側の画面も覆われただけなら（[outer]）、何もしない。
     */
    public fun leave() {
        if (outer?.covers == true) return
        covered.values.toList().forEach { it.leave() }
        inner.toList().forEach { it.leave() }
    }

    /**
     * 履歴の表示が、作り直した Activity（[lifecycle]）に移った。覆われて外れている `SduiView` は出直さないので、代わりにこれで
     * 新しい Activity の前面・裏に付け替える（付け替えないと、`refreshInterval` の取得し直しが、戻って出直すまで止まる。仕様 11.3 節）。
     * 取得には、覆われる前に渡した `dataFetcher` を使い続けるので、`dataFetcher` に Activity やそのスコープを持たせない。
     */
    public fun follow(lifecycle: Lifecycle) {
        covered.values.toList().forEach { it.follow(lifecycle) }
        inner.toList().forEach { it.follow(lifecycle) }
    }
}

/** `SduiView` が覆われているかを見る口。既定は `null`（外れたら消えたとみなす）。 */
public val LocalSduiScreenCover: ProvidableCompositionLocal<SduiScreenCover?> = staticCompositionLocalOf { null }
