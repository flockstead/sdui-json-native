package io.github.flockstead.sdui.core.component

import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.SduiRendererApi

/**
 * `value` を書いた入力（仕様 13.1 節「サーバの値を映す」）が、入れた値を見せておく間の様子。Swift の `SduiEnteredValue` と同じ。
 *
 * 部品は [shown] があればそれを、無ければ `value` の式の値を出す。入れた値は `onChange` の列が終わる（[settled]）まで見せ、
 * 終わったら `value` の式の値に戻る（列が取り直していれば新しい値、失敗して何も変わっていなければ元の値）。
 * 表は `schema/samples/entered-value/basic.json`。
 */
@SduiRendererApi
public data class SduiEnteredValue(
    /** `value` の式の値の代わりに見せる値。`null` なら式の値を見せる。 */
    val shown: JsonValue? = null,
    /** 動かし始める前の [shown]（slider を指で動かしている間だけ）。 */
    private val before: JsonValue? = null,
    private val isMoving: Boolean = false,
) {
    /** 指で動かしている間の値（slider）。まだ `onChange` は実行しない。 */
    public fun moved(value: JsonValue): SduiEnteredValue = SduiEnteredValue(value, if (isMoving) before else shown, true)

    /** 動かし始めた所に戻して離した（`onChange` は実行しない）。前に見せていたものに戻る。 */
    public fun released(): SduiEnteredValue = if (isMoving) SduiEnteredValue(before) else this

    /** [value] を入れて `onChange` を実行した。[accepted] が偽（`concurrency: "drop"` で捨てられた）なら、前に見せていたものに戻る。 */
    public fun entered(value: JsonValue, accepted: Boolean): SduiEnteredValue {
        val previous = if (isMoving) before else shown
        return SduiEnteredValue(if (accepted) value else previous)
    }

    /** `onChange` の列が全部終わった。指で動かしている間なら、その値は見せ続ける。 */
    public fun settled(): SduiEnteredValue = if (isMoving) SduiEnteredValue(shown, null, true) else SduiEnteredValue()

    public companion object {
        /** 入れた値を `onChange` の列で読む一時スコープの名前（`${value}`）。 */
        public const val SCOPE: String = "value"
    }
}
