package io.github.flockstead.sdui.core.style

import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.SduiIssueReporter
import io.github.flockstead.sdui.core.SduiRendererApi
import io.github.flockstead.sdui.core.component.nonEmptyText

/**
 * 読み上げ（TalkBack・VoiceOver）の指定（`props` の `accessibilityLabel` など。仕様 12.1 節）。どのコンポーネントにも書ける。
 *
 * どのプロパティも `null` は「指定なし」（プラットフォームの既定の読み上げ）。読み方は [SduiStyle] と同じで、
 * 読めない値は `invalidProp` を報告して指定なしとする。
 */
@SduiRendererApi
public data class SduiAccessibility(
    /** 読み上げる名前（空でない文字列）。付けたノードは子孫と合わせて 1 つの要素になり、子孫の文字の代わりにこの名前を読む。 */
    val label: String? = null,
    /** 操作したときに起きることの説明（空でない文字列。ラベルの後に読む）。 */
    val hint: String? = null,
    /** `true` なら、ノードと子孫を読み上げない（飾りの画像など）。ほかの指定より勝つ。 */
    val hidden: Boolean? = null,
    /** `true` なら見出しとして読む（見出しだけを順にたどれる）。 */
    val heading: Boolean? = null,
    /** `true` なら選択中として読む（チップ・タブ風のボタンなど。iOS の `isSelected`、Android の `selected`）。 */
    val selected: Boolean? = null,
) {
    /** 何も指定していない。 */
    public val isEmpty: Boolean get() = label == null && hint == null && hidden == null && heading == null && selected == null

    /**
     * [type] のノードに実際に掛ける指定（仕様 12.1 節）。レンダラはこれを写すだけにする。
     *
     * - `hidden: true` なら、ほかを使わない。
     * - 入力（`textField`・`toggle`・`picker`・`datePicker`・`calendar`・`slider`）と地図（`map`）では、ラベル・ヒント・見出し・選択中を使わない。
     * - ヒントは `button` だけ。
     * - `false` は指定なしと同じなので `null` にする（結果の `hidden`・`heading`・`selected` は `true` か `null`）。
     */
    public fun applied(type: String): SduiAccessibility = when {
        hidden == true -> SduiAccessibility(hidden = true)
        type in NAMED_INPUT_TYPES -> SduiAccessibility(label = label)
        type in UNNAMED_TYPES -> SduiAccessibility()
        else -> SduiAccessibility(
            label = label,
            hint = if (type == "button") hint else null,
            heading = if (heading == true) true else null,
            selected = if (selected == true) true else null,
        )
    }

    public companion object {
        /** ラベルを欄の名前として読む入力（値・操作は残すので、子孫と合わせて 1 つにはしない。仕様 12.1 節）。 */
        private val NAMED_INPUT_TYPES = setOf("textField", "toggle", "picker", "datePicker", "slider")

        /** 中の 1 つずつ（日・ピン）を読むので、ラベルも使わないコンポーネント（仕様 12.1 節）。 */
        private val UNNAMED_TYPES = setOf("calendar", "map")

        /** 評価済みの `props` から読む。[location] は `props` の場所。 */
        public fun resolve(props: Map<String, JsonValue>, location: String, report: SduiIssueReporter?): SduiAccessibility {
            val reader = PropReader(props, location, report)
            // 空の文字列は、読み上げを消すのか既定に戻すのかがプラットフォームで違うので、読めない値とする。
            return SduiAccessibility(
                label = reader.nonEmptyText("accessibilityLabel"),
                hint = reader.nonEmptyText("accessibilityHint"),
                hidden = reader.read("accessibilityHidden", "true or false") { it.boolValue },
                heading = reader.read("accessibilityHeading", "true or false") { it.boolValue },
                selected = reader.read("accessibilitySelected", "true or false") { it.boolValue },
            )
        }
    }
}
