package io.github.flockstead.sdui.core.component

import io.github.flockstead.sdui.core.SduiRendererApi
import io.github.flockstead.sdui.core.component.SduiMarkdownText.isPunct
import io.github.flockstead.sdui.core.style.SduiColor
import io.github.flockstead.sdui.core.style.SduiFontFamily
import io.github.flockstead.sdui.core.style.SduiTextStyle

/**
 * Markdown（CommonMark の一部と、取り消し線の `~~`）を、かたまりと部分の並びにする（仕様 13.7 節）。Swift の `SduiMarkdown` と同じ。
 *
 * 文字はコードポイントで数える。記号はどれも ASCII なので、日本語・絵文字・結合文字は、そのまま文字として通す。
 */
@SduiRendererApi
public object SduiMarkdown {
    /** リンクの文字（`[` と `]` の間）の長さの上限（コードポイント）。超えたらリンクにしない。 */
    internal const val MAX_LINK_TEXT: Int = 500

    /** 文字の大きさの指定が無いときの大きさ（仕様 13 節）。 */
    private const val DEFAULT_FONT_SIZE: Double = 17.0

    /** 読む長さの上限（コードポイント）。超えた分は読まずに報告する。 */
    internal const val MAX_LENGTH: Int = 20_000

    /** 見出しの文字の大きさ（pt / sp。`level` 1〜6）。 */
    internal fun headingFontSize(level: Int): Double = when (level) {
        1 -> 28.0
        2 -> 22.0
        3 -> 20.0
        else -> 17.0
    }

    /** 見出しの文字の太さ。 */
    internal fun headingFontWeight(level: Int): Int = if (level <= 2) 700 else 600

    /** 見出しを描く文字の見た目（ノードの見た目に、見出しの大きさと太さを重ねる）。 */
    public fun headingStyle(base: SduiTextStyle, level: Int): SduiTextStyle =
        base.copy(fontSize = headingFontSize(level), fontWeight = headingFontWeight(level), maxLines = null)

    /** コードのかたまりを描く文字の見た目（等幅で、ノードの大きさより 2 小さい。下限は 1）。 */
    public fun codeStyle(base: SduiTextStyle): SduiTextStyle = base.copy(
        fontFamily = SduiFontFamily.Monospace,
        fontSize = maxOf(1.0, (base.fontSize ?: DEFAULT_FONT_SIZE) - 2),
        maxLines = null,
    )

    /**
     * [text] を読みます。リンクの部分は [linkColor] で塗り、`link` に URL の文字列を入れる。文の中のコードは等幅で
     * [codeBackground] を敷く。長さは呼ぶ側が [MAX_LENGTH] で切る。1 つの段落・見出し・項目の部分が
     * [SduiTextSpan.MAX_SPANS] を超えたら、超えた所から後ろを飾らない 1 つの部分にまとめ、[onCapped] を呼ぶ。
     */
    internal fun parse(
        text: String,
        linkColor: SduiColor?,
        codeBackground: SduiColor?,
        onCapped: () -> Unit = {},
    ): List<SduiMarkdownBlock> = SduiMarkdownBlocks(lines(text), SduiMarkdownInline(linkColor, codeBackground, onCapped)).parse()

    /**
     * `text` の `format: markdown`（仕様 13.6 節）: 文の中の記法だけを読み、かたまり（見出し・箇条書き・コードの囲み）は作らない。
     * 改行・行頭と行末の空白は文字のまま残す。部分が [SduiTextSpan.MAX_SPANS] を超えたら [parse] と同じくまとめて [onCapped] を呼ぶ。
     */
    internal fun inline(
        text: String,
        linkColor: SduiColor?,
        codeBackground: SduiColor?,
        onCapped: () -> Unit = {},
    ): List<SduiTextSpan> = SduiMarkdownInline(linkColor, codeBackground, onCapped, readsValueMarks = true)
        .spans(normalized(text).codePoints().toArray())

    /**
     * 埋め込んだ値の ASCII の記号の前に置く印（U+FFFF。Unicode の非文字で、文字としては使わない）。[inline] は、印の直後の
     * ASCII の記号を、どこにあっても（コードの中・リンクの URL の中を含む）ただの文字として読み、印は描かない。
     */
    internal const val VALUE_MARK: Int = 0xFFFF

    /**
     * `${}` で埋め込んだ値 [value] を、記法として読ませない形にする（`text` の `format: markdown`。仕様 13.6 節）。
     * ASCII の記号の前に [VALUE_MARK] を置く。日本語・絵文字・結合文字・空白・改行はそのまま。Swift の `markValue` と同じ。
     */
    internal fun markValue(value: String): String {
        val out = StringBuilder(value.length)
        var i = 0
        while (i < value.length) {
            val c = value.codePointAt(i)
            if (isPunct(c)) out.appendCodePoint(VALUE_MARK)
            out.appendCodePoint(c)
            i += Character.charCount(c)
        }
        return out.toString()
    }

    /** [prefixCountingMarks] の結果。[text] は前の部分、[unmarked] はそこから印を外した文字、[cut] は切ったか。 */
    internal class MarkedPrefix(val text: String, val unmarked: String, val cut: Boolean)

    /**
     * 印（[VALUE_MARK] + ASCII の記号）を 1 文字と数えて、[max] コードポイントまでの前の部分（印と記号の間では切らない）。
     * Swift の `prefixCountingMarks` と同じ。
     */
    internal fun prefixCountingMarks(text: String, max: Int): MarkedPrefix {
        val cps = text.codePoints().toArray()
        val kept = StringBuilder()
        val unmarked = StringBuilder()
        var count = 0
        var k = 0
        while (k < cps.size && count < max) {
            if (cps[k] == VALUE_MARK && k + 1 < cps.size && isPunct(cps[k + 1])) {
                kept.appendCodePoint(cps[k])
                k++
            }
            kept.appendCodePoint(cps[k])
            unmarked.appendCodePoint(cps[k])
            k++
            count++
        }
        return MarkedPrefix(kept.toString(), unmarked.toString(), k < cps.size)
    }

    /** CRLF と CR を LF にそろえる。 */
    private fun normalized(text: String): String = text.replace("\r\n", "\n").replace('\r', '\n')

    private fun lines(text: String): List<IntArray> = normalized(text).split('\n').map { it.codePoints().toArray() }
}
