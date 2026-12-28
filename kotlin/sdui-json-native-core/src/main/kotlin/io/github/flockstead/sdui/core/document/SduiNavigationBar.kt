package io.github.flockstead.sdui.core.document

import io.github.flockstead.sdui.core.JsonPath
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.expression.SduiTemplate
import io.github.flockstead.sdui.core.style.SduiAppearance

/**
 * [SduiNavigation] の式を評価した、バーに描く値。Swift の `SduiNavigationBar` と同じ。
 *
 * 項目が増えてもバイナリの互換を保てるよう、作るのはコアだけにする（構築子と `copy` は internal）。
 */
@ConsistentCopyVisibility
public data class SduiNavigationBar internal constructor(
    /** 画面のタイトル。`null` なら出さない。 */
    val title: String? = null,
    val bar: SduiNavigation.Bar = SduiNavigation.Bar.VISIBLE,
    val back: SduiNavigation.Back = SduiNavigation.Back.AUTO,
    /** バーの右側のボタン。 */
    val items: List<Item> = emptyList(),
    /** バーの背景の出し方（[SduiNavigation.BarStyle.AUTOMATIC] は OS・アプリの既定）。 */
    val barStyle: SduiNavigation.BarStyle = SduiNavigation.BarStyle.AUTOMATIC,
    /**
     * この画面を出している間の見た目（`light`・`dark`。`system` なら固定しない）。中の既定の色・バー・状態バーの文字を
     * この見た目にする（仕様 1.4 節）。
     */
    val appearance: SduiAppearance = SduiAppearance.SYSTEM,
    /** タイトルの出し方（既定は [SduiNavigation.TitleDisplay.INLINE]）。 */
    val titleDisplay: SduiNavigation.TitleDisplay = SduiNavigation.TitleDisplay.INLINE,
    /** バーの検索欄。`null` なら出さない。 */
    val search: Search? = null,
    /** 題の代わりに出す画像。`null` なら題の文字を出す。 */
    val titleImage: TitleImage? = null,
    /** バーの左側のボタン（戻る・閉じるボタンの後ろに、並びどおりに出す）。 */
    val leadingItems: List<Item> = emptyList(),
    /**
     * 題をバーの真ん中に置くか（`titleImage` が読めた画面。画像を出せずに題の文字を出すときも動かさない。仕様 1.4 節）。
     * iOS の標準のバーは、いつも真ん中に置く。
     */
    val centersTitle: Boolean = false,
    /** 離れる前の確認。`null` なら確かめずに離れる。 */
    val confirmLeave: ConfirmLeave? = null,
) {
    /**
     * 離れる前の確認（仕様 1.4 節の `confirmLeave`）。利用者の戻る操作（戻る・閉じるボタン、端から払う、シートを払う、
     * Android の戻る操作）で画面を閉じる前に出す。`back` などのアクションは確かめない。
     */
    @ConsistentCopyVisibility
    public data class ConfirmLeave internal constructor(
        /** 確認の題（空でない）。 */
        val title: String,
        /** 題の下の説明。`null` なら出さない。 */
        val message: String? = null,
        /** 離れるボタンの文字（空でない）。 */
        val leave: String,
        /** とどまるボタンの文字（空でない）。 */
        val stay: String,
    )

    /** 題の代わりに出す画像（仕様 1.4 節の `titleImage`）。読み上げと、画像を出せないときの文字は [title]。 */
    @ConsistentCopyVisibility
    public data class TitleImage internal constructor(
        /** 画像の URL（空でない）。取得はアプリが `image` の部品と同じ仕組みで行う。 */
        val url: String,
        /** 幅 ÷ 高さ（0 より大きい）。 */
        val aspectRatio: Double,
    ) {
        public companion object {
            /** 画像の高さの上限（pt / dp）。バーの高さは変えない。幅は高さと [aspectRatio] で決め、入らなければ比を保って縮める。 */
            public const val MAX_HEIGHT: Double = 32.0
        }
    }

    /** バーの検索欄（仕様 1.4 節の `search`）。入力は [bind] に書き、その後で [onChange] を実行する（`textField` と同じ）。 */
    @ConsistentCopyVisibility
    public data class Search internal constructor(
        /** 入力を書く Store のパス（`state.` から始まる）。 */
        val bind: JsonPath,
        /** 今の欄の文字（[bind] の値）。 */
        val text: String = "",
        /** 空のときに出す文字。 */
        val placeholder: String = "",
        /** 入力のたびに（[bind] に書いた後で）実行するアクション列。 */
        val onChange: SduiActionList = SduiActionList.EMPTY,
        /** キーボードの確定キー（検索）で実行するアクション列。 */
        val onSubmit: SduiActionList = SduiActionList.EMPTY,
        /** 打ち消し（iOS のキャンセル、Android の ←）で、欄を空にした後に実行するアクション列。 */
        val onCancel: SduiActionList = SduiActionList.EMPTY,
    ) {
        public companion object {
            /** 報告・アクションの場所の頭（`navigation.search`）。`onChange` は `navigation.search.onChange` の場所・ゲートで実行する。 */
            public const val LOCATION: String = "navigation.search"

            /**
             * `bind` の値から欄の文字を作ります。文字列はそのまま、`null` は空、数値・bool は `${'$'}{}` の埋め込みと同じ形。
             * 配列・オブジェクトは `null`（[SduiNavigation.resolve] は報告して空にする）。
             */
            public fun text(value: JsonValue): String? = when (value) {
                JsonValue.Null -> ""
                is JsonValue.Str -> value.value
                is JsonValue.Array, is JsonValue.Object -> null
                else -> SduiTemplate.embed(value)
            }

            /**
             * 欄に打たれた [input] を `bind` に書くか。今の文字 [current]（`bind` の今の値を [text] にしたもの）と同じ
             * （コードポイントの並びで比べる。UTF-16 の並びで比べても同じ）なら `null`（書かず、`onChange` も実行しない）。
             * それ以外は [input] をそのまま書く（正規化・前後の空白の除去はしない）。
             */
            public fun edit(input: String, current: String): String? = if (input == current) null else input
        }
    }

    /**
     * ルートの背景で状態バーの帯を塗る画面か（仕様 1.4 節）。上のバーを隠し（`bar: hidden`）、透かさない（`barStyle` が
     * `transparent`・`scrollEdge` でない）画面。中の縦のスクロールを安全領域の上の線で切るのは、バーを隠した画面すべて
     * （`barStyle` によらない。Compose のスクロールは自分の枠で切る）。
     */
    public val paintsStatusBarBand: Boolean
        get() = bar == SduiNavigation.Bar.HIDDEN &&
            barStyle != SduiNavigation.BarStyle.TRANSPARENT && barStyle != SduiNavigation.BarStyle.SCROLL_EDGE

    /** バーのボタン（右側の [items] と左側の [leadingItems]）。 */
    @ConsistentCopyVisibility
    public data class Item internal constructor(
        /** 同じ画面の中で一意の名前。 */
        val id: String,
        /** ボタンの文字。アイコンで描くときは読み上げに使う。 */
        val label: String,
        /** アイコンの名前（`share`・`heart.fill`）。`null` なら文字で描く。 */
        val icon: String? = null,
        /** 押したときに実行するアクション列。 */
        val onTap: SduiActionList = SduiActionList.EMPTY,
        /** [onTap] の場所（`navigation.actions.<元の添字>.onTap`。左側は `navigation.leadingActions.…`）。`SduiActionRunner` に渡すと、実行時の報告がパースと同じ場所になる。 */
        val onTapLocation: String = "",
        /** バッジ。`null` は出さない、空文字は印（点）だけ、それ以外はその文字（タブの [SduiAppTab.badge] と同じ）。 */
        val badge: String? = null,
    )
}
