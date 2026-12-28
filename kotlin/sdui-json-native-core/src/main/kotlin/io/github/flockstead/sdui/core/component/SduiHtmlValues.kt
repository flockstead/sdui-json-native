package io.github.flockstead.sdui.core.component

import io.github.flockstead.sdui.core.component.SduiHtmlText.SPACE
import io.github.flockstead.sdui.core.component.SduiHtmlText.isWhite

/** 属性の値の読み方。 */
internal object SduiHtmlValues {
    /** URL の前後の空白と、中のタブ・改行を外す（ブラウザと同じ）。`//` で始まれば `https:` を足す。 */
    fun address(text: String): String {
        val url = text.trim { it.code <= SPACE }.filter { it != '\t' && it != '\n' && it != '\r' }
        return if (url.startsWith("//")) "https:$url" else url
    }

    /** `href`。空・スクリプトを動かす URL はリンクにしない（`null`）。 */
    fun link(href: String): String? {
        val url = address(href)
        val scheme = url.substringBefore(':', "").map { if (it in 'A'..'Z') it + 32 else it }.joinToString("")
        return url.takeIf { it.isNotEmpty() && scheme != "javascript" && scheme != "vbscript" && scheme != "data" }
    }

    /** `start`・`value` の整数（前の空白と符号を読み、後ろの文字は捨てる）。読めない・10 桁以上は `null`。 */
    fun integer(text: String): Long? {
        val s = text.trimStart { isWhite(it.code) }
        val digits = (if (s.startsWith("-") || s.startsWith("+")) s.substring(1) else s).takeWhile { it in '0'..'9' }
        if (digits.isEmpty() || digits.length > 9) return null
        return if (s.startsWith("-")) -digits.toLong() else digits.toLong()
    }

    /** `style` の `width: 100px` のように、px で書いた大きさ（小数は切り捨て）。無い・px でなければ `null`。 */
    fun stylePixels(style: String, name: String): Int? {
        for (declaration in style.split(';')) {
            val key = declaration.substringBefore(':').trim { isWhite(it.code) }
            if (key.length != name.length || !key.indices.all { ascii(key[it]) == name[it] }) continue
            val value = declaration.substringAfter(':', "").trim { isWhite(it.code) }
            if (value.takeLast(2).map(::ascii) != listOf('p', 'x')) continue
            pixels(value)?.let { return it }
        }
        return null
    }

    /** マス・`tr` の横の揃え（`style` の `text-align`、無ければ `align`）。読めなければ `null`。 */
    fun align(attributes: Map<String, String>): SduiAlignment? =
        attributes["style"].orEmpty().split(';').asReversed().firstNotNullOfOrNull { declaration ->
            // CSS と同じく、後に書いたものが勝つ。
            val name = declaration.substringBefore(':').trim { isWhite(it.code) }.map(::ascii).joinToString("")
            if (name == "text-align") alignNamed(declaration.substringAfter(':', "")) else null
        } ?: alignNamed(attributes["align"].orEmpty())

    private fun alignNamed(text: String): SduiAlignment? =
        // 後ろの `!important` は捨てる。
        when (text.trimStart { isWhite(it.code) }.map(::ascii).takeWhile { it in 'a'..'z' }.joinToString("")) {
            "left", "start", "justify" -> SduiAlignment.START
            "center" -> SduiAlignment.CENTER
            "right", "end" -> SduiAlignment.END
            else -> null
        }

    fun ascii(c: Char): Char = if (c in 'A'..'Z') c + 32 else c

    /** `width`・`height` の px。`50%` は読まない。読めない・6 桁以上は `null`。 */
    fun pixels(text: String): Int? {
        val s = text.trim { isWhite(it.code) }
        val digits = s.takeWhile { it in '0'..'9' }
        if (digits.isEmpty() || digits.length > 5 || s.endsWith("%")) return null
        return digits.toInt()
    }
}
