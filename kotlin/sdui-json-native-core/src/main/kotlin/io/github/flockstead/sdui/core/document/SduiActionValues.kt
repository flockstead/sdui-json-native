package io.github.flockstead.sdui.core.document

import io.github.flockstead.sdui.core.JsonPath
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.SduiIssue

/** `scrollTo` の行き先（評価する前）。Swift の `SduiScrollTo` と同じ。 */
public sealed interface SduiScrollTo {
    /** 先頭（横の並びでは書く向きの始まりの側。左から右の言語では左端）。 */
    public data object Top : SduiScrollTo

    /** 末尾（横の並びでは書く向きの終わりの側。左から右の言語では右端）。 */
    public data object Bottom : SduiScrollTo

    /** `scroll` のすぐ中の子の `id`、`list`・`grid` の項目のキー（`key` で引いた値）。`${}` を書ける。 */
    public data class Key(val value: JsonValue, val align: SduiScrollAlign = SduiScrollAlign.START) : SduiScrollTo
}

/** `scrollTo` の `key` の先を、並びの枠のどこに合わせるか（`align`）。Swift の `SduiScrollAlign` と同じ。 */
public enum class SduiScrollAlign {
    /** 並びの先頭の側（既定）。 */
    START,

    /** 並びの枠の真ん中。端まで動ききる項目は、端で止まる。 */
    CENTER,
}

/**
 * `setState` の書き先（`state.` を省いたパス）。Swift の `SduiStatePath` と同じ。
 */
public sealed interface SduiStatePath {
    /** パースのときに決まるパス。 */
    public data class Fixed(val path: JsonPath) : SduiStatePath

    /**
     * `${}` を含むパス（`liked.${item.id}`）。実行の直前に評価して埋め込みの文字列にし、ドット区切りのパスとして読む
     * （読めなければ `actionFailed`）。
     */
    public data class Template(val template: String) : SduiStatePath
}

/** `haptic` の種類（仕様 1.3 節）。Swift の `SduiHapticStyle` と同じ。 */
public enum class SduiHapticStyle(public val rawValue: String) {
    /** 軽い反応（選択の切り替えなど）。 */
    LIGHT("light"),

    /** ふつうの反応。既定。 */
    MEDIUM("medium"),

    /** 成功の知らせ。 */
    SUCCESS("success"),

    /** 注意の知らせ。 */
    WARNING("warning"),

    /** 失敗の知らせ。 */
    ERROR("error"),
    ;

    internal companion object {
        /**
         * `haptic` の `style` を読む。省略・`null` は [MEDIUM]。知らない値・文字列でない値は `invalidAction` を報告して [MEDIUM] で読む
         * （`haptic` 自体は読む。新しい版で増える種類を、古いアプリがふつうの反応で鳴らせるように）。
         */
        fun parse(value: JsonValue?, location: String, issues: MutableList<SduiIssue>): SduiHapticStyle {
            if (value == null || value == JsonValue.Null) return MEDIUM
            entries.firstOrNull { it.rawValue == value.stringValue }?.let { return it }
            issues += SduiIssue(
                SduiIssue.Code.INVALID_ACTION,
                "$location.style",
                "haptic 'style' must be 'light', 'medium', 'success', 'warning' or 'error'",
            )
            return MEDIUM
        }
    }
}

/** `alert` の出し方（仕様 1.3 節）。Swift の `SduiAlertStyle` と同じ。 */
public enum class SduiAlertStyle(public val rawValue: String) {
    /** 画面の中央のダイアログ（iOS の `alert`、Android の `AlertDialog`）。既定。 */
    ALERT("alert"),

    /** 下から出る選択肢の並び（iOS の `confirmationDialog`、Android の下から出るシートの一覧）。 */
    ACTION_SHEET("actionSheet"),
    ;

    internal companion object {
        /**
         * `alert` の `style` を読む。省略・`null` は [ALERT]。知らない値・文字列でない値は `invalidAction` を報告して [ALERT] で読む
         * （`alert` 自体は読む。新しい版で増える出し方を、古いアプリがダイアログで出せるように）。
         */
        fun parse(value: JsonValue?, location: String, issues: MutableList<SduiIssue>): SduiAlertStyle {
            if (value == null || value == JsonValue.Null) return ALERT
            entries.firstOrNull { it.rawValue == value.stringValue }?.let { return it }
            issues += SduiIssue(SduiIssue.Code.INVALID_ACTION, "$location.style", "alert 'style' must be 'alert' or 'actionSheet'")
            return ALERT
        }
    }
}

/** `alert` のボタン。 */
public data class SduiAlertButton(
    /**
     * ボタンの文字。ハンドラに渡すときは評価し終えた値で、文字列とは限らない（式の誤りなら `null`）。
     * 文字列でなければ、`${}` の埋め込みと同じ規則で文字列にして表示する。
     */
    val label: JsonValue,
    /** ボタンの役割。既定は [Role.DEFAULT]。 */
    val role: Role = Role.DEFAULT,
    /** 選ばれたときに実行するアクション列。ハンドラは実行しない（ランナーが実行する）。 */
    val onTap: SduiActionList = SduiActionList.EMPTY,
) {
    /** ボタンの役割。見た目（太字・赤など）と、取り消しのボタンの置き場所を決める。 */
    public enum class Role(public val rawValue: String) {
        /** ふつうのボタン。 */
        DEFAULT("default"),

        /** 取り消し。1 つの `alert` に 1 つまで。 */
        CANCEL("cancel"),

        /** 削除など、元に戻せない操作。 */
        DESTRUCTIVE("destructive"),
    }
}
