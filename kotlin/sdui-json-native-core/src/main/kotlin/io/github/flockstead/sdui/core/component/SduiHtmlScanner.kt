package io.github.flockstead.sdui.core.component

import io.github.flockstead.sdui.core.component.SduiHtmlTags.DROPPED
import io.github.flockstead.sdui.core.component.SduiHtmlTags.RAW
import io.github.flockstead.sdui.core.component.SduiHtmlTags.VOID
import io.github.flockstead.sdui.core.component.SduiHtmlText.AMP
import io.github.flockstead.sdui.core.component.SduiHtmlText.APOSTROPHE
import io.github.flockstead.sdui.core.component.SduiHtmlText.BANG
import io.github.flockstead.sdui.core.component.SduiHtmlText.CR
import io.github.flockstead.sdui.core.component.SduiHtmlText.DASH
import io.github.flockstead.sdui.core.component.SduiHtmlText.EQUALS
import io.github.flockstead.sdui.core.component.SduiHtmlText.GREATER
import io.github.flockstead.sdui.core.component.SduiHtmlText.HASH
import io.github.flockstead.sdui.core.component.SduiHtmlText.LESS
import io.github.flockstead.sdui.core.component.SduiHtmlText.NL
import io.github.flockstead.sdui.core.component.SduiHtmlText.QUESTION
import io.github.flockstead.sdui.core.component.SduiHtmlText.QUOTE
import io.github.flockstead.sdui.core.component.SduiHtmlText.SEMICOLON
import io.github.flockstead.sdui.core.component.SduiHtmlText.SLASH
import io.github.flockstead.sdui.core.component.SduiHtmlText.isDigit
import io.github.flockstead.sdui.core.component.SduiHtmlText.isLetter
import io.github.flockstead.sdui.core.component.SduiHtmlText.isWhite

/** タグ 1 つ。[isClosing] は `</…>`。 */
internal class SduiHtmlTag(val name: String, val attributes: Map<String, String>, val isClosing: Boolean)

/** `&` から `;` までの長さの上限。 */
private const val MAX_REFERENCE = 32

/** HTML の文字を前から読み、文字とタグに分ける。コメントと、中身を出さないタグは読み飛ばす。 */
internal class SduiHtmlScanner(private val cps: IntArray) {
    /** 次に読む位置。 */
    private var p = 0

    val isAtEnd: Boolean get() = p >= cps.size

    /** 今の `<` が、文字でなく、タグかコメントの始まりか。 */
    val startsMarkup: Boolean
        get() = at(p) == LESS && at(p + 1).let { isLetter(it) || it == SLASH || it == BANG || it == QUESTION }

    /** 最後に読んだ 2 文字が、文字のまま書いた CRLF か。 */
    val endsWithCrlf: Boolean get() = p >= 2 && cps[p - 1] == NL && cps[p - 2] == CR

    private fun at(i: Int): Int = if (i < cps.size) cps[i] else -1

    /** 文字を 1 つ読む（文字参照は、指す文字にする）。 */
    fun character(): Int = character(cps.size)

    private fun character(end: Int): Int = if (cps[p] == AMP) reference(end) else cps[p++]

    /** タグかコメントを 1 つ読む（[startsMarkup] のときに呼ぶ）。中身を出さないもの・閉じていないタグは `null`。 */
    fun markup(): SduiHtmlTag? {
        val isClosing = at(p + 1) == SLASH
        if (!isLetter(at(if (isClosing) p + 2 else p + 1))) {
            skipDeclaration()
            return null
        }
        p += if (isClosing) 2 else 1
        val name = name()
        val attributes = attributes() ?: return null
        if (isClosing) return SduiHtmlTag(name, attributes, isClosing = true)
        when (name) {
            in RAW -> skipRaw(name)
            in DROPPED -> if (at(p - 2) != SLASH) skipNested(name)
            in VOID -> Unit
            else -> return SduiHtmlTag(name, attributes, isClosing = false)
        }
        return null
    }

    /** コメントか、`<!…>`・`<?…>`・`</…>` を読み飛ばす。 */
    private fun skipDeclaration() {
        if (at(p + 1) != BANG || at(p + 2) != DASH || at(p + 3) != DASH) return skipTo(GREATER)
        var q = p + 2
        while (q < cps.size && !(cps[q] == DASH && at(q + 1) == DASH && at(q + 2) == GREATER)) q++
        p = minOf(q + 3, cps.size)
    }

    private fun skipTo(c: Int) {
        while (p < cps.size && cps[p] != c) p++
        if (p < cps.size) p++
    }

    /** [p] から始まる `&…;` を読んで進める。文字参照でなければ `&` だけを進める。[end] は読んでよい終わり。 */
    private fun reference(end: Int): Int {
        var q = p + 1
        val limit = minOf(end, p + MAX_REFERENCE)
        while (q < limit && cps[q] != SEMICOLON && (isLetter(cps[q]) || isDigit(cps[q]) || cps[q] == HASH)) q++
        if (q < limit && cps[q] == SEMICOLON) {
            val name = String(cps, p + 1, q - p - 1)
            val found = when {
                name.startsWith("#x") || name.startsWith("#X") -> number(name.substring(2), 16)
                name.startsWith("#") -> number(name.substring(1), 10)
                else -> SduiHtmlEntities.named(name)
            }
            if (found != null) {
                p = q + 1
                return found
            }
        }
        p++
        return AMP
    }

    /** 番号の参照。数でなければ `null`。大きすぎる数は範囲の外（U+FFFD）にする。 */
    private fun number(digits: String, radix: Int): Int? {
        if (digits.isEmpty()) return null
        var n = 0
        for (c in digits) {
            val d = when (c) {
                in '0'..'9' -> c - '0'
                in 'a'..'f' -> c - 'a' + 10
                in 'A'..'F' -> c - 'A' + 10
                else -> return null
            }
            if (d >= radix) return null
            n = minOf(n * radix + d, 0x110000)
        }
        return SduiHtmlEntities.numbered(n)
    }

    private fun name(): String {
        val from = p
        while (p < cps.size && !isWhite(cps[p]) && cps[p] != SLASH && cps[p] != GREATER) p++
        return lower(from, p)
    }

    private fun lower(from: Int, to: Int): String {
        val s = StringBuilder()
        for (i in from until to) s.appendCodePoint(if (cps[i] in 0x41..0x5A) cps[i] + 0x20 else cps[i])
        return s.toString()
    }

    /** タグの名前の後から `>` までの属性。同じ名前は先のもの。閉じていなければ（文の終わりまで来たら）`null`。 */
    private fun attributes(): Map<String, String>? {
        val out = HashMap<String, String>()
        while (true) {
            while (p < cps.size && (isWhite(cps[p]) || cps[p] == SLASH)) p++
            if (p >= cps.size) return null
            if (cps[p] == GREATER) {
                p++
                return out
            }
            val from = p
            p++ // 先頭の `=` も名前の文字（HTML の決まり）。
            while (p < cps.size && !isWhite(cps[p]) && cps[p] != SLASH && cps[p] != GREATER && cps[p] != EQUALS) p++
            val name = lower(from, p)
            while (p < cps.size && isWhite(cps[p])) p++
            var value = ""
            if (at(p) == EQUALS) {
                p++
                while (p < cps.size && isWhite(cps[p])) p++
                val quote = at(p)
                if (quote == QUOTE || quote == APOSTROPHE) {
                    p++
                    var end = p
                    while (end < cps.size && cps[end] != quote) end++
                    if (end >= cps.size) {
                        p = end
                        return null
                    }
                    value = value(end)
                    p = end + 1
                } else {
                    var end = p
                    while (end < cps.size && !isWhite(cps[end]) && cps[end] != GREATER) end++
                    value = value(end)
                }
            }
            if (name !in out) out[name] = value
        }
    }

    /** [p] から [end] までの属性の値（文字参照を読む）。 */
    private fun value(end: Int): String {
        val s = StringBuilder()
        while (p < end) s.appendCodePoint(character(end))
        return s.toString()
    }

    /** `</name` まで（中は文字のまま）捨てる。閉じが無ければ最後まで。 */
    private fun skipRaw(name: String) {
        while (p < cps.size) {
            if (cps[p] == LESS && at(p + 1) == SLASH) {
                val end = p + 2 + name.length
                if (end <= cps.size && lower(p + 2, end) == name && (end == cps.size || isWhite(cps[end]) || cps[end] == SLASH || cps[end] == GREATER)) {
                    p = end
                    skipTo(GREATER)
                    return
                }
            }
            p++
        }
    }

    /** 同じ名前の入れ子を数えて、対の閉じまで捨てる。閉じが無ければ最後まで。 */
    private fun skipNested(name: String) {
        var depth = 1
        while (p < cps.size && depth > 0) {
            if (cps[p] != LESS) {
                p++
                continue
            }
            val end = at(p + 1) == SLASH
            if (isLetter(at(if (end) p + 2 else p + 1))) {
                p += if (end) 2 else 1
                val inner = name()
                if (attributes() == null) return
                when {
                    inner == name && end -> depth--
                    inner == name && at(p - 2) != SLASH -> depth++
                    inner in RAW && !end -> skipRaw(inner)
                }
            } else if (at(p + 1) == BANG) {
                skipDeclaration()
            } else {
                p++
            }
        }
    }
}
