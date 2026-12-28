package io.github.flockstead.sdui.core.style

import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.SduiIssue
import io.github.flockstead.sdui.core.SduiIssueReporter
import io.github.flockstead.sdui.core.component.choice

/** `props` の値を読み、読めなければ `invalidProp` を報告する。キーは正規化せず、コードポイントの並びで比べる。 */
internal class PropReader(
    val props: Map<String, JsonValue>,
    private val location: String,
    private val report: SduiIssueReporter?,
    /** トークン（`@color/…` など）を値に置き換えるテーマ。無ければトークンはすべて読めない。 */
    private val theme: SduiTheme? = null,
    /** 読めないときに報告する種類（テーマそのものを読むときは `invalidTheme`）。 */
    private val code: SduiIssue.Code = SduiIssue.Code.INVALID_PROP,
    /** `items`・`key` から作った項目を使い回す場所（`list`・`grid`・`pager`）。無ければ毎回作る。 */
    val entrySlot: io.github.flockstead.sdui.core.component.SduiListEntryCache.Slot? = null,
) {
    /** 入れ子のオブジェクト（`text` の `spans` の要素など）を、同じテーマ・報告先で読む読み手。[at] はそのオブジェクトの場所。 */
    fun nested(fields: Map<String, JsonValue>, at: String): PropReader = PropReader(fields, at, report, theme, code)

    /** 報告先だけを差し替えた読み手（項目を作るときの報告を集めるため）。[entrySlot] は渡さない（渡すと使い回しの中で使い回しを引く）。 */
    fun withReport(report: SduiIssueReporter?): PropReader = PropReader(props, location, report, theme, code)

    /** 報告の場所の頭（`props` の場所）。 */
    val propsLocation: String get() = location

    /** 今の報告先。 */
    val reporter: SduiIssueReporter? get() = report

    /** `null` と、キーが無いものは `null`（報告しない）。読めなければ報告して `null`。 */
    fun <T : Any> read(key: String, expected: String, parse: (JsonValue) -> T?): T? {
        // ほとんどのキーは書かれていない。報告の場所の文字列は、値があるときだけ作る（ノードごと・キーごとに呼ぶため）。
        if (!isWritten(key)) return null
        return readAt(props[key], "$location.$key", expected, parse)
    }

    /** キーが書かれていて、`null` でないか。 */
    fun isWritten(key: String): Boolean = props[key]?.isNull == false

    /** 場所を指定して読む（入れ子のオブジェクトの値）。`null` と無いものは `null`、読めなければ報告して `null`。 */
    fun <T : Any> readAt(value: JsonValue?, at: String, expected: String, parse: (JsonValue) -> T?): T? {
        if (value == null || value.isNull) return null
        parse(value)?.let { return it }
        // 値そのものは載せない（長さの数え方が両実装で違い、文面が揃わないため）。
        reportIssue(at, "expected $expected")
        return null
    }

    /** [at] に、この読み手の種類（`invalidProp` など）で報告する。 */
    fun reportIssue(at: String, message: String) {
        report?.invoke(SduiIssue(code, at, message))
    }

    /** 知らないキーを [at] の下に報告する（UTF-16 の順）。 */
    fun reportUnknownKeys(fields: Map<String, JsonValue>, at: String, known: Set<String>, message: String) {
        for (name in fields.keys.sorted()) {
            if (name !in known) reportIssue("$at.$name", message)
        }
    }

    /** `<location>.<key>` に `invalidProp` を報告する。 */
    fun reportAt(key: String, message: String) {
        report?.invoke(SduiIssue(SduiIssue.Code.INVALID_PROP, "$location.$key", message))
    }

    fun number(key: String, expected: String, valid: (Double) -> Boolean): Double? =
        read(key, expected) { v -> v.numberValue?.takeIf(valid)?.let(::unsigned) }

    fun length(key: String): Double? = read(key, LENGTH_OR_TOKEN, ::lengthOrToken)

    /** 値が、中身の大きさを頼む `"hug"` か。 */
    fun hugs(key: String): Boolean = props[key]?.stringValue == "hug"

    /** [hug] は、このキーに `"hug"` も書けるか（報告の文だけを変える。読むのは [hugs]）。 */
    fun size(key: String, hug: Boolean = false): SduiSize? {
        if (!isWritten(key)) return null
        return read(key, if (hug) "$LENGTH_OR_TOKEN, \"fill\" or \"hug\"" else "$LENGTH_OR_TOKEN or \"fill\"") { value ->
            if (value.stringValue == "fill") SduiSize.Fill else lengthOrToken(value)?.let { SduiSize.Fixed(it) }
        }
    }

    fun color(key: String): SduiColor? = read(key, COLOR_OR_TOKEN, ::colorOrToken)

    /** 色の文字列か、テーマにある `@color/…`（配列の中の色など、キーの外の値を読むとき）。読めなければ `null`（報告しない）。 */
    fun colorOrToken(value: JsonValue): SduiColor? {
        SduiToken.parse(value)?.let { return theme?.colorToken(it) }
        return value.stringValue?.let(SduiColor::parse)
    }

    fun padding(key: String): SduiEdgeInsets? = read(key, "a length or {top, bottom, start, end, horizontal, vertical}") { value ->
        lengthOrToken(value)?.let { return@read SduiEdgeInsets(it, it, it, it) }
        val fields = value.objectValue ?: return@read null
        reportUnknownKeys(fields, "$location.$key", PADDING_KEYS, "unknown padding key")
        fun side(name: String): Double? = readAt(fields[name], "$location.$key.$name", LENGTH_OR_TOKEN, ::lengthOrToken)
        val top = side("top")
        val bottom = side("bottom")
        val start = side("start")
        val end = side("end")
        val horizontal = side("horizontal")
        val vertical = side("vertical")
        SduiEdgeInsets(
            top = top ?: vertical ?: 0.0,
            start = start ?: horizontal ?: 0.0,
            bottom = bottom ?: vertical ?: 0.0,
            end = end ?: horizontal ?: 0.0,
        )
    }

    /** 角丸（`cornerRadius`）。長さ（トークンも）なら 4 つの角に同じ値、オブジェクトなら角ごと（書かない角は 0。読めない角はその角に報告して 0）。 */
    fun corners(key: String): SduiCornerRadii? = read(key, "a length or {topStart, topEnd, bottomStart, bottomEnd}") { value ->
        lengthOrToken(value)?.let { return@read SduiCornerRadii.all(it) }
        val fields = value.objectValue ?: return@read null
        reportUnknownKeys(fields, "$location.$key", CORNER_KEYS, "unknown cornerRadius key")
        fun corner(name: String): Double = readAt(fields[name], "$location.$key.$name", LENGTH_OR_TOKEN, ::lengthOrToken) ?: 0.0
        SduiCornerRadii(
            topStart = corner("topStart"),
            topEnd = corner("topEnd"),
            bottomStart = corner("bottomStart"),
            bottomEnd = corner("bottomEnd"),
        )
    }

    /** [key] の値が、長さ（トークンも）として読めるか（報告はしない）。 */
    fun isUniformLength(key: String): Boolean = props[key]?.let(::lengthOrToken) != null

    fun border(key: String): SduiBorder? {
        val value = props[key]
        if (value == null || value.isNull) return null
        val at = "$location.$key"
        val fields = value.objectValue ?: run {
            reportIssue(at, "expected {width, color}")
            return null
        }
        reportUnknownKeys(fields, at, BORDER_KEYS, "unknown border key")
        val width = readAt(fields["width"], "$at.width", LENGTH_OR_TOKEN, ::lengthOrToken) ?: 1.0
        val rawColor = fields["color"]
        val color = readAt(rawColor, "$at.color", COLOR_OR_TOKEN, ::colorOrToken)
        if (color == null) {
            // 色の書き誤りは .color で報告済み。色が無い（null も含む）ときだけ border に報告する。
            if (rawColor == null || rawColor.isNull) {
                reportIssue(at, "border needs a color")
            }
            return null
        }
        return SduiBorder(width, color)
    }

    /** `{color, blur, x, y}`。どのキーも省略でき、省略・`null`・読めない値（報告する）は既定値（[SduiShadow]）。 */
    fun shadow(key: String): SduiShadow? {
        val value = props[key]
        if (value == null || value.isNull) return null
        val at = "$location.$key"
        val fields = value.objectValue ?: run {
            reportIssue(at, "expected {color, blur, x, y}")
            return null
        }
        reportUnknownKeys(fields, at, SHADOW_KEYS, "unknown shadow key")
        fun number(name: String, expected: String, valid: (Double) -> Boolean): Double? =
            readAt(fields[name], "$at.$name", expected) { v -> v.numberValue?.takeIf(valid)?.let(::unsigned) }
        val color = readAt(fields["color"], "$at.color", COLOR_OR_TOKEN, ::colorOrToken)
        val blur = number("blur", "a number from 0 to 100") { it >= 0 && it <= SduiShadow.MAX_BLUR }
        val offset = "a number from -1000 to 1000"
        val x = number("x", offset) { kotlin.math.abs(it) <= SduiShadow.MAX_OFFSET }
        val y = number("y", offset) { kotlin.math.abs(it) <= SduiShadow.MAX_OFFSET }
        val standard = SduiShadow()
        return SduiShadow(color ?: standard.color, blur ?: standard.blur, x ?: standard.x, y ?: standard.y)
    }

    /** 描く位置のずらし（`offset`）。オブジェクトでなければ報告して `null`。書かない・`null` の軸は 0、読めない軸は報告して 0。 */
    fun offset(key: String): SduiOffset? {
        val value = props[key]
        if (value == null || value.isNull) return null
        val at = "$location.$key"
        val fields = value.objectValue ?: run {
            reportIssue(at, "expected {x, y}")
            return null
        }
        reportUnknownKeys(fields, at, OFFSET_KEYS, "unknown offset key")
        fun axis(name: String): Double = readAt(fields[name], "$at.$name", "a number from -1000 to 1000") { v ->
            v.numberValue?.takeIf { kotlin.math.abs(it) <= SduiOffset.MAX_VALUE }?.let(::unsigned)
        } ?: 0.0
        return SduiOffset(axis("x"), axis("y"))
    }

    /**
     * `stack` の中の置き場所を割合で書いたもの（`stackAlignment` の `{x, y}`）。オブジェクトでなければ `null`（名前は `choice` で読む）。
     * 書かない・`null` の向きは 0.5（真ん中）、読めない向きは報告して 0.5。
     */
    fun stackPoint(key: String): SduiStackPoint? {
        val fields = props[key]?.objectValue ?: return null
        val at = "$location.$key"
        reportUnknownKeys(fields, at, OFFSET_KEYS, "unknown stack alignment key")
        fun axis(name: String): Double = readAt(fields[name], "$at.$name", "a number from 0 to 1") { v ->
            v.numberValue?.takeIf { it in 0.0..1.0 }?.let(::unsigned)
        } ?: 0.5
        return SduiStackPoint(axis("x"), axis("y"))
    }

    /** 長さの数値か、テーマにある `@space/…`・`@radius/…`（キーの外の値を読むとき）。読めなければ `null`（報告しない）。 */
    fun lengthOrToken(value: JsonValue): Double? =
        plainLength(value) ?: SduiToken.parse(value)?.let { theme?.lengthToken(it) }

    /** 長さの数値（トークンは読まない）。 */
    fun plainLength(value: JsonValue): Double? =
        value.numberValue?.takeIf { it >= 0 && it <= SduiStyle.MAX_LENGTH }?.let(::unsigned)

    /** -0 を 0 にそろえる（data class の等価判定は -0 と 0 を区別するため）。 */
    fun unsigned(n: Double): Double = if (n == 0.0) 0.0 else n

    companion object {
        const val LENGTH = "a length from 0 to 10000"
        const val COLOR = "#RGB, #RGBA, #RRGGBB or #RRGGBBAA"
        const val LENGTH_OR_TOKEN = "a length from 0 to 10000 or a @space/ or @radius/ token defined in the theme"
        const val COLOR_OR_TOKEN = "#RGB, #RGBA, #RRGGBB, #RRGGBBAA or a @color/ token defined in the theme"
        val PADDING_KEYS = setOf("top", "bottom", "start", "end", "horizontal", "vertical")
        val CORNER_KEYS = setOf("topStart", "topEnd", "bottomStart", "bottomEnd")
        val BORDER_KEYS = setOf("width", "color")
        val SHADOW_KEYS = setOf("color", "blur", "x", "y")
        val OFFSET_KEYS = setOf("x", "y")
    }
}
