package io.github.flockstead.sdui.core.style

import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.SduiIssueReporter
import io.github.flockstead.sdui.core.SduiRendererApi

/** 文字の揃え。左右は書字方向に従う。 */
@SduiRendererApi
public enum class SduiTextAlign(
    /** JSON での書き方。 */
    public val rawValue: String,
) {
    /** 書き始め側（日本語・英語では左）。 */
    START("start"),

    /** 中央。 */
    CENTER("center"),

    /** 書き終わり側（日本語・英語では右）。 */
    END("end"),
}

/**
 * 文字の見た目の指定（`props` の `fontSize`・`color` など）。`text` など文字を出すコンポーネントが読む。
 *
 * どのプロパティも `null` は「指定なし」（プラットフォームの既定）。読み方は [SduiStyle] と同じ。
 */
@SduiRendererApi
public data class SduiTextStyle(
    /** 文字の大きさ（pt / sp）。 */
    val fontSize: Double? = null,
    /** 文字の太さ。100〜900（100 刻み）。400 が標準、700 が太字。 */
    val fontWeight: Int? = null,
    /** 文字の色。[colorGradient] があればその最初の色（グラデーションで塗れない部品が使う）。 */
    val color: SduiColor? = null,
    /** 揃え。 */
    val textAlign: SduiTextAlign? = null,
    /** 1 以上。指定が無ければ行数を制限しない。 */
    val maxLines: Int? = null,
    /** 書体。指定が無ければプラットフォームの標準。 */
    val fontFamily: SduiFontFamily? = null,
    /** 斜体にするか。 */
    val italic: Boolean? = null,
    /** 行の高さ（pt / sp。行の上端から次の行の上端まで）。文字の大きさと同じく、利用者の設定に従って拡大する。 */
    val lineHeight: Double? = null,
    /** 文字の間隔（pt / sp）。負で詰める。 */
    val letterSpacing: Double? = null,
    /** 文字の線。 */
    val textDecoration: SduiTextDecoration? = null,
    /** 文字を塗るグラデーション（`color` にオブジェクトを書いたとき）。`text`（`spans` を含む）・`button`・`markdown` が、描いた文字の範囲全体に掛ける。 */
    val colorGradient: SduiGradient? = null,
    /** [maxLines] の行に入りきらないとき、字の大きさをこの割合まで縮める（0 より大きく 1 以下）。[maxLines] が無ければ使わない。 */
    val minimumScaleFactor: Double? = null,
    /** 入りきらない文字の切り方。指定が無ければ [SduiTextOverflow.ELLIPSIS]。描くときは [clipsOverflow] を見る。 */
    val textOverflow: SduiTextOverflow? = null,
    /** [lineHeight] の足し方。指定が無ければ [SduiLineHeightMode.BETWEEN]。`text`・`button` だけが使う。 */
    val lineHeightMode: SduiLineHeightMode? = null,
) {
    /** 入りきらない文字を `…` なしで切るか。縮める指定（[minimumScaleFactor]）が効いているときは、縮めた後の末尾を `…` にする（仕様 12 節）。 */
    public val clipsOverflow: Boolean
        get() = textOverflow == SduiTextOverflow.CLIP && (maxLines == null || (minimumScaleFactor ?: 1.0) >= 1)

    public companion object {
        internal const val MAX_FONT_SIZE: Double = 1_000.0
        internal const val MAX_LINES_LIMIT: Int = 1_000
        internal val weightNames: Map<String, Int> = mapOf(
            "ultraLight" to 100, "thin" to 200, "light" to 300, "regular" to 400, "medium" to 500,
            "semibold" to 600, "bold" to 700, "heavy" to 800, "black" to 900,
        )

        /**
         * 評価済みの `props` から読みます。[location] は `props` の場所。
         * `typography`（`@typography/…`）は [theme] から `fontSize`・`fontWeight` を決め、`props` に書いたものがそれに勝つ。
         */
        public fun resolve(props: Map<String, JsonValue>, location: String, theme: SduiTheme? = null, report: SduiIssueReporter?): SduiTextStyle {
            val reader = PropReader(props, location, report, theme)
            val typography = reader.read("typography", "a @typography/ token defined in the theme") { v ->
                SduiToken.parse(v)?.let { theme?.typographyToken(it) }
            }
            val (color, gradient) = reader.colorOrGradient("color", "color")
            val style = SduiTextStyle(
                fontSize = fontSize(reader) ?: typography?.fontSize,
                fontWeight = fontWeight(reader) ?: typography?.fontWeight,
                color = color ?: gradient?.stops?.firstOrNull()?.color,
                colorGradient = gradient,
                textAlign = reader.read("textAlign", "start, center or end") { v -> SduiTextAlign.entries.firstOrNull { it.rawValue == v.stringValue } },
                maxLines = reader.read("maxLines", "an integer from 1 to 1000") { value ->
                    value.numberValue?.takeIf { it >= 1 && it <= MAX_LINES_LIMIT && it == kotlin.math.truncate(it) }?.toInt()
                },
                minimumScaleFactor = reader.number("minimumScaleFactor", "a number greater than 0 and up to 1") { it > 0 && it <= 1 },
                textOverflow = reader.read("textOverflow", "ellipsis or clip") { v -> SduiTextOverflow.entries.firstOrNull { it.rawValue == v.stringValue } },
                lineHeightMode = reader.read("lineHeightMode", "between or box") { v -> SduiLineHeightMode.entries.firstOrNull { it.rawValue == v.stringValue } },
            )
            return readFontDetails(style, reader)
        }

        internal fun fontSize(reader: PropReader): Double? =
            reader.number("fontSize", "a number greater than 0 and up to 1000") { it > 0 && it <= MAX_FONT_SIZE }

        internal fun fontWeight(reader: PropReader): Int? = reader.read("fontWeight", "a weight name or 100 to 900 by 100") { value ->
            when (value) {
                is JsonValue.Str -> weightNames[value.value]
                is JsonValue.Number -> value.value.takeIf { it >= 100 && it <= 900 && it % 100 == 0.0 }?.toInt()
                else -> null
            }
        }
    }
}
