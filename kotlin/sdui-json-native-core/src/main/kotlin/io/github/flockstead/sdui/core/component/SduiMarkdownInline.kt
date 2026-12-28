package io.github.flockstead.sdui.core.component

import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.component.SduiMarkdownText.BACKSLASH
import io.github.flockstead.sdui.core.component.SduiMarkdownText.BACKTICK
import io.github.flockstead.sdui.core.component.SduiMarkdownText.BRACKET_CLOSE
import io.github.flockstead.sdui.core.component.SduiMarkdownText.BRACKET_OPEN
import io.github.flockstead.sdui.core.component.SduiMarkdownText.COLON
import io.github.flockstead.sdui.core.component.SduiMarkdownText.DASH
import io.github.flockstead.sdui.core.component.SduiMarkdownText.DOT
import io.github.flockstead.sdui.core.component.SduiMarkdownText.GREATER
import io.github.flockstead.sdui.core.component.SduiMarkdownText.LESS
import io.github.flockstead.sdui.core.component.SduiMarkdownText.NL
import io.github.flockstead.sdui.core.component.SduiMarkdownText.PAREN_CLOSE
import io.github.flockstead.sdui.core.component.SduiMarkdownText.PAREN_OPEN
import io.github.flockstead.sdui.core.component.SduiMarkdownText.PLUS
import io.github.flockstead.sdui.core.component.SduiMarkdownText.SPACE
import io.github.flockstead.sdui.core.component.SduiMarkdownText.STAR
import io.github.flockstead.sdui.core.component.SduiMarkdownText.TILDE
import io.github.flockstead.sdui.core.component.SduiMarkdownText.UNDERSCORE
import io.github.flockstead.sdui.core.component.SduiMarkdownText.isAlnum
import io.github.flockstead.sdui.core.component.SduiMarkdownText.isAsciiLetter
import io.github.flockstead.sdui.core.component.SduiMarkdownText.isPunct
import io.github.flockstead.sdui.core.component.SduiMarkdownText.isSpace
import io.github.flockstead.sdui.core.component.SduiMarkdownText.string
import io.github.flockstead.sdui.core.style.SduiColor
import io.github.flockstead.sdui.core.style.SduiFontFamily
import io.github.flockstead.sdui.core.style.SduiTextDecoration

/** リンクの URL の中の、かっこの入れ子の上限。超えたらリンクにしない。 */
private const val MAX_URL_PARENS: Int = 32

/** 強調の閉じから、開きを探す深さ。 */
private const val MAX_LOOKBACK: Int = 32

/** 文の中の部品。 */
private sealed interface Token {
    class Text(val cps: MutableList<Int>) : Token
    class Delim(val char: Int, val length: Int, val canOpen: Boolean, val canClose: Boolean) : Token {
        /** 閉じとして使った数（使った順。内側から）。 */
        val closes = mutableListOf<Int>()

        /** 開きとして使った数（使った順。内側から）。 */
        val opens = mutableListOf<Int>()
        var left = length
    }
    class Code(val text: String) : Token
    class Link(val url: String, val children: List<Token>) : Token
}

/** 字句を 1 つ読んだ結果。飾らない文字（[Text.char] を [Text.count] 個）か、トークン。[next] は次に読む位置。 */
private sealed interface Lexeme {
    val next: Int

    class Text(val char: Int, val count: Int, override val next: Int) : Lexeme
    class Found(val token: Token, override val next: Int) : Lexeme
}

/** 文の中の記法（強調・コード・リンク・URL）を、部分の並びにする。 */
internal class SduiMarkdownInline(
    private val linkColor: SduiColor?,
    private val codeBackground: SduiColor?,
    private val onCapped: () -> Unit,
    /** 埋め込んだ値の印（[SduiMarkdown.VALUE_MARK] + ASCII の記号）を読むか（`text` の `format: markdown`）。`markdown` の部品は読まない。 */
    private val readsValueMarks: Boolean = false,
) {
    /** [k] が値の印（[SduiMarkdown.VALUE_MARK] + ASCII の記号）の始まりか。 */
    private fun isMark(cps: IntArray, k: Int, to: Int): Boolean =
        readsValueMarks && cps[k] == SduiMarkdown.VALUE_MARK && k + 1 < to && isPunct(cps[k + 1])

    /** [k] がエスケープ（`\` + ASCII の記号）の始まりか。 */
    private fun isEscape(cps: IntArray, k: Int, to: Int): Boolean = cps[k] == BACKSLASH && k + 1 < to && isPunct(cps[k + 1])

    /** [from] から [to] の文字から、値の印を外す（印の直後の記号だけを残す）。 */
    private fun unmarked(cps: IntArray, from: Int, to: Int): IntArray {
        val out = ArrayList<Int>(to - from)
        var k = from
        while (k < to) {
            if (isMark(cps, k, to)) k++
            out += cps[k]
            k++
        }
        return out.toIntArray()
    }

    /** 逆引用符の並び（両端まで続くもの）の始まりを、長さごとに前から並べたもの。閉じを探すのを二分探索にする。 */
    private var runs: Map<Int, IntArray> = emptyMap()

    fun spans(cps: IntArray): List<SduiTextSpan> {
        runs = backtickRuns(cps)
        val tokens = tokenize(cps, 0, cps.size, inLink = false)
        match(tokens)
        val out = mutableListOf<SduiTextSpan>()
        emit(tokens, Style(), null, out)
        return cap(merge(out))
    }

    /** 部分が多すぎるときは、上限の 1 つ前までを残し、残りの文字を飾らない 1 つの部分にまとめる（描く手間を抑える）。 */
    private fun cap(spans: List<SduiTextSpan>): List<SduiTextSpan> {
        if (spans.size <= SduiTextSpan.MAX_SPANS) return spans
        onCapped()
        val rest = spans.subList(SduiTextSpan.MAX_SPANS - 1, spans.size).joinToString("") { it.text }
        return spans.take(SduiTextSpan.MAX_SPANS - 1) + SduiTextSpan(rest)
    }

    private data class Style(val bold: Int = 0, val italic: Int = 0, val strike: Int = 0)

    private fun tokenize(cps: IntArray, from: Int, to: Int, inLink: Boolean): List<Token> {
        val tokens = mutableListOf<Token>()
        val buf = mutableListOf<Int>()
        var p = from
        while (p < to) {
            val lexeme = lex(cps, p, from, to, inLink)
            when (lexeme) {
                is Lexeme.Text -> repeat(lexeme.count) { buf += lexeme.char }
                is Lexeme.Found -> {
                    if (buf.isNotEmpty()) {
                        tokens += Token.Text(buf.toMutableList())
                        buf.clear()
                    }
                    tokens += lexeme.token
                }
            }
            p = lexeme.next
        }
        if (buf.isNotEmpty()) tokens += Token.Text(buf.toMutableList())
        return tokens
    }

    /**
     * [p] から始まる字句を 1 つ読み、その結果と次の位置を返す。字句: 文字の印・`\` のエスケープ・コード・
     * 自動リンク（`<…>`）・リンク（`[…](…)`）・強調の記号・ふつうの文字。リンクの中ではリンクを読まない。
     */
    private fun lex(cps: IntArray, p: Int, from: Int, to: Int, inLink: Boolean): Lexeme {
        val c = cps[p]
        if (isMark(cps, p, to)) return Lexeme.Text(cps[p + 1], 1, p + 2)
        if (isEscape(cps, p, to)) return Lexeme.Text(cps[p + 1], 1, p + 2)
        if (c == BACKTICK) {
            val n = run(cps, p, to)
            val close = codeClose(p + n, to, n)
            if (close < 0) return Lexeme.Text(BACKTICK, n, p + n)
            return Lexeme.Found(Token.Code(codeText(cps, p + n, close)), close + n)
        }
        if (c == LESS && !inLink) {
            val q = autolinkEnd(cps, p + 1, to)
            if (q >= 0) {
                val text = Token.Text(cps.copyOfRange(p + 1, q).toMutableList())
                return Lexeme.Found(Token.Link(string(cps, p + 1, q), listOf(text)), q + 1)
            }
        }
        if (c == BRACKET_OPEN && !inLink) {
            val link = link(cps, p, to)
            if (link != null) {
                val (textEnd, urlFrom, urlTo) = link
                val children = tokenize(cps, p + 1, textEnd, inLink = true)
                match(children)
                return Lexeme.Found(Token.Link(url(cps, urlFrom, urlTo), children), urlTo + 1)
            }
        }
        if (c == STAR || c == UNDERSCORE || c == TILDE) {
            val n = run(cps, p, to)
            // `~` は 2 つ以上続いたときだけ打ち消し線の記号。
            if (c == TILDE && n < 2) return Lexeme.Text(c, 1, p + 1)
            return Lexeme.Found(delimiter(cps, p, n, from, to), p + n)
        }
        return Lexeme.Text(c, 1, p + 1)
    }

    /**
     * [p] から [n] 個続く強調の記号。前後の文字から、開き・閉じになれるかを決める（前後が空白や端ならなれない。
     * `_` は語の中では開き・閉じにならない）。
     */
    private fun delimiter(cps: IntArray, p: Int, n: Int, from: Int, to: Int): Token.Delim {
        val c = cps[p]
        val before = if (p > from) cps[p - 1] else -1
        val after = if (p + n < to) cps[p + n] else -1
        var canOpen = after != -1 && !isSpace(after)
        var canClose = before != -1 && !isSpace(before)
        if (c == UNDERSCORE) {
            canOpen = canOpen && !isAlnum(before)
            canClose = canClose && !isAlnum(after)
        }
        return Token.Delim(c, n, canOpen, canClose)
    }

    /**
     * 強調の開きと閉じを組にする。記号ごとの積み上げで、交差する組は作らない（間の開きは捨てる）。開きは上から
     * [MAX_LOOKBACK] 個まで探す。開きと閉じのどちらかが両方になれる記号で、長さの和が 3 の倍数なら組にしない
     * （どちらも 3 の倍数のときを除く。CommonMark の「3 の規則」）。
     */
    private fun match(tokens: List<Token>) {
        // 不変条件: stacks には Delim の位置だけを積む（下の as Token.Delim は落ちない）。
        val stacks = mutableMapOf<Int, ArrayDeque<Int>>()
        for ((index, token) in tokens.withIndex()) {
            if (token !is Token.Delim) continue
            val own = stacks.getOrPut(token.char) { ArrayDeque() }
            if (token.canClose) {
                while (token.left > 0) {
                    val found = openerDepth(token, own, tokens)
                    if (found < 0) break
                    val top = own[found]
                    val opener = tokens[top] as Token.Delim
                    val use = used(opener, token)
                    // 間にある開きは、もう閉じられない（組が交差しないように）。
                    while (own.size - 1 > found) own.removeLast()
                    for ((char, stack) in stacks) if (char != token.char) while ((stack.lastOrNull() ?: -1) > top) stack.removeLast()
                    opener.opens += use
                    opener.left -= use
                    token.closes += use
                    token.left -= use
                    if (opener.left == 0) own.removeLast()
                }
            }
            if (token.canOpen && token.left > 0) own.addLast(index)
        }
    }

    /** [closer] と組になれる開きを、積み上げ [own]（[tokens] の添字）の上から [MAX_LOOKBACK] 個まで探し、[own] の中の位置を返す。無ければ -1。 */
    private fun openerDepth(closer: Token.Delim, own: ArrayDeque<Int>, tokens: List<Token>): Int {
        var depth = own.size - 1
        while (depth >= 0 && own.size - depth <= MAX_LOOKBACK) {
            if (pairs(tokens[own[depth]] as Token.Delim, closer)) return depth
            depth--
        }
        return -1
    }

    /** 組にした開きと閉じで使う記号の数。`~~` は 2、`*`・`_` は両方に 2 つ以上残っていれば 2（太字）、でなければ 1（斜体）。 */
    private fun used(opener: Token.Delim, closer: Token.Delim): Int =
        if (closer.char == TILDE || (opener.left >= 2 && closer.left >= 2)) 2 else 1

    private fun pairs(opener: Token.Delim, closer: Token.Delim): Boolean {
        if (closer.char == TILDE) return opener.left >= 2 && closer.left >= 2
        val both = (opener.canOpen && opener.canClose) || (closer.canOpen && closer.canClose)
        return !(both && (opener.length + closer.length) % 3 == 0 && !(opener.length % 3 == 0 && closer.length % 3 == 0))
    }

    private fun emit(tokens: List<Token>, outer: Style, link: String?, out: MutableList<SduiTextSpan>) {
        var style = outer
        for (token in tokens) {
            when (token) {
                is Token.Text -> out += span(String(token.cps.toIntArray(), 0, token.cps.size), style, link, code = false)
                is Token.Code -> out += span(token.text, style, link, code = true)
                is Token.Link -> emit(token.children, style, token.url, out)
                is Token.Delim -> {
                    for (use in token.closes) style = style.apply(token.char, use, -1)
                    if (token.left > 0) {
                        val literal = IntArray(token.left) { token.char }
                        out += span(String(literal, 0, literal.size), style, link, code = false)
                    }
                    for (use in token.opens) style = style.apply(token.char, use, +1)
                }
            }
        }
    }

    private fun Style.apply(char: Int, use: Int, sign: Int): Style = when {
        char == TILDE -> copy(strike = strike + sign)
        use == 2 -> copy(bold = bold + sign)
        else -> copy(italic = italic + sign)
    }

    private fun span(text: String, style: Style, link: String?, code: Boolean): SduiTextSpan = SduiTextSpan(
        text = text,
        fontWeight = if (style.bold > 0) 700 else null,
        color = if (link != null) linkColor else null,
        backgroundColor = if (code) codeBackground else null,
        italic = if (style.italic > 0) true else null,
        fontFamily = if (code) SduiFontFamily.Monospace else null,
        textDecoration = if (style.strike > 0) SduiTextDecoration.STRIKETHROUGH else null,
        link = link?.let { JsonValue.Str(it) },
    )

    /** 見た目とリンクが同じ隣り合う部分をつなぐ。空の部分は捨てる（文字は StringBuilder にためて、つなぐたびに写さない）。 */
    private fun merge(spans: List<SduiTextSpan>): List<SduiTextSpan> {
        val out = mutableListOf<SduiTextSpan>()
        var head: SduiTextSpan? = null
        val text = StringBuilder()
        for (s in spans) {
            if (s.text.isEmpty()) continue
            val h = head
            if (h != null && sameLook(h, s)) {
                text.append(s.text)
            } else {
                if (h != null) out += h.copy(text = text.toString())
                head = s
                text.setLength(0)
                text.append(s.text)
            }
        }
        head?.let { out += it.copy(text = text.toString()) }
        return out
    }

    private fun sameLook(a: SduiTextSpan, b: SduiTextSpan): Boolean = a.fontWeight == b.fontWeight && a.italic == b.italic &&
        a.textDecoration == b.textDecoration && a.fontFamily == b.fontFamily && a.backgroundColor == b.backgroundColor &&
        a.color == b.color && a.link == b.link && a.fontSize == b.fontSize

    private fun run(cps: IntArray, p: Int, to: Int): Int {
        var n = 0
        while (p + n < to && cps[p + n] == cps[p]) n++
        return n
    }

    /**
     * 長さ [n] の逆引用符の並びで閉じる位置（[from] 以降で最初の、ちょうど [n] の並び）。無ければ -1。
     * [from] は開きの並びの直後なので、そこから先の並びは両端まで続く並びだけ。表を引くだけにして、長い入力でも
     * 開きの数 × 文字数の時間をかけない。
     */
    private fun codeClose(from: Int, to: Int, n: Int): Int {
        val starts = runs[n] ?: return -1
        var lo = 0
        var hi = starts.size
        while (lo < hi) {
            val mid = (lo + hi) ushr 1
            if (starts[mid] < from) lo = mid + 1 else hi = mid
        }
        if (lo >= starts.size) return -1
        val k = starts[lo]
        return if (k + n <= to) k else -1
    }

    private fun backtickRuns(cps: IntArray): Map<Int, IntArray> {
        val out = HashMap<Int, MutableList<Int>>()
        var k = 0
        while (k < cps.size) {
            if (isMark(cps, k, cps.size)) {
                k += 2
            } else if (cps[k] == BACKTICK) {
                val m = run(cps, k, cps.size)
                out.getOrPut(m) { mutableListOf() } += k
                k += m
            } else {
                k++
            }
        }
        return out.mapValues { it.value.toIntArray() }
    }

    /** 文の中のコードの中身。改行は空白にし、両端が空白で中身が空白だけでなければ、1 つずつ外す。 */
    private fun codeText(cps: IntArray, from: Int, to: Int): String {
        val body = unmarked(cps, from, to).map { if (it == NL) SPACE else it }
        val trimmed = if (body.size >= 2 && body.first() == SPACE && body.last() == SPACE && body.any { it != SPACE }) {
            body.subList(1, body.size - 1)
        } else {
            body
        }
        return String(trimmed.toIntArray(), 0, trimmed.size)
    }

    /** `<scheme:…>` の `>` の位置。読めなければ -1。 */
    private fun autolinkEnd(cps: IntArray, from: Int, to: Int): Int {
        var q = from
        while (q < to && cps[q] != GREATER && cps[q] != LESS && !isSpace(cps[q])) {
            // 埋め込んだ値の入った <…> は、自動のリンクにしない（値が URL を作らないように）。
            if (readsValueMarks && cps[q] == SduiMarkdown.VALUE_MARK) return -1
            q++
        }
        if (q >= to || cps[q] != GREATER) return -1
        // 名前（英字で始まり、英数字・+ . - が 2〜32 文字）と : が要る。
        var k = from
        if (k >= q || !isAsciiLetter(cps[k])) return -1
        while (k < q && (isAlnum(cps[k]) || cps[k] == PLUS || cps[k] == DOT || cps[k] == DASH)) k++
        val scheme = k - from
        if (scheme < 2 || scheme > 32 || k >= q || cps[k] != COLON) return -1
        return q
    }

    /**
     * `[文字](URL)` の `]`・URL の始まり・`)` の位置。読めなければ `null`。リンクの文字は [SduiMarkdown.MAX_LINK_TEXT] コードポイントまで
     * （閉じの無い `[` が並んでも、`[` の数 × 文字数の時間をかけない）。
     */
    private fun link(cps: IntArray, open: Int, to: Int): Triple<Int, Int, Int>? {
        var level = 1
        var k = open + 1
        var closed = false
        while (k < to && k - open - 1 <= SduiMarkdown.MAX_LINK_TEXT) {
            val c = cps[k]
            when {
                isMark(cps, k, to) -> {
                    k += 2
                    continue
                }
                // `\` が飛ばすのは直後の ASCII の記号だけ。値の印（U+FFFF）は記号でないので飛ばさず、次の周で印として読む
                // （飛ばすと印の後ろの値の `]` がリンクを閉じ、印が文字として残る）。
                isEscape(cps, k, to) -> {
                    k += 2
                    continue
                }
                c == BACKTICK -> {
                    val n = run(cps, k, to)
                    val close = codeClose(k + n, to, n)
                    k = if (close >= 0) close + n else k + n
                    continue
                }
                c == BRACKET_OPEN -> level++
                c == BRACKET_CLOSE -> {
                    level--
                    if (level == 0) {
                        closed = true
                        break
                    }
                }
            }
            k++
        }
        if (!closed || k + 1 >= to || cps[k + 1] != PAREN_OPEN) return null
        val urlFrom = k + 2
        var r = urlFrom
        var depth = 0
        while (r < to && (depth > 0 || cps[r] != PAREN_CLOSE)) {
            if (isMark(cps, r, to) || isEscape(cps, r, to)) {
                r += 2
                continue
            }
            if (isSpace(cps[r]) || cps[r] == LESS) return null
            if (cps[r] == PAREN_OPEN && ++depth > MAX_URL_PARENS) return null
            if (cps[r] == PAREN_CLOSE) depth--
            r++
        }
        if (r >= to) return null
        return Triple(k, urlFrom, r)
    }

    /** リンクの URL の文字（値の印と、エスケープの `\` は外す）。 */
    private fun url(cps: IntArray, from: Int, to: Int): String {
        val out = StringBuilder()
        var k = from
        while (k < to) {
            if (isMark(cps, k, to) || isEscape(cps, k, to)) k++
            out.appendCodePoint(cps[k])
            k++
        }
        return out.toString()
    }
}
