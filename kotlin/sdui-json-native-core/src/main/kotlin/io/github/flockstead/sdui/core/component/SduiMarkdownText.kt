package io.github.flockstead.sdui.core.component

/** Markdown の読み手が使う文字の種類。どれも ASCII と全角の空白だけで決め、Unicode の版に依らない。 */
internal object SduiMarkdownText {
    const val NL = 0x0A
    const val TAB = 0x09
    const val SPACE = 0x20
    const val IDEOGRAPHIC_SPACE = 0x3000
    const val HASH = '#'.code
    const val STAR = '*'.code
    const val UNDERSCORE = '_'.code
    const val TILDE = '~'.code
    const val DASH = '-'.code
    const val PLUS = '+'.code
    const val DOT = '.'.code
    const val COLON = ':'.code
    const val BACKTICK = '`'.code
    const val BACKSLASH = '\\'.code
    const val LESS = '<'.code
    const val GREATER = '>'.code
    const val BRACKET_OPEN = '['.code
    const val BRACKET_CLOSE = ']'.code
    const val PAREN_OPEN = '('.code
    const val PAREN_CLOSE = ')'.code
    const val DIGIT_0 = '0'.code
    const val DIGIT_9 = '9'.code

    fun isSpace(c: Int): Boolean = c == SPACE || c == TAB || c == NL || c == IDEOGRAPHIC_SPACE

    fun isAsciiLetter(c: Int): Boolean = c in 'a'.code..'z'.code || c in 'A'.code..'Z'.code

    fun isAlnum(c: Int): Boolean = isAsciiLetter(c) || c in DIGIT_0..DIGIT_9

    fun isPunct(c: Int): Boolean = c in 0x21..0x2F || c in 0x3A..0x40 || c in 0x5B..0x60 || c in 0x7B..0x7E

    fun isBlank(line: IntArray): Boolean = line.all { it == SPACE || it == TAB }

    fun trim(line: IntArray): IntArray {
        var a = 0
        var b = line.size
        while (a < b && (line[a] == SPACE || line[a] == TAB)) a++
        while (b > a && (line[b - 1] == SPACE || line[b - 1] == TAB)) b--
        return line.copyOfRange(a, b)
    }

    fun string(cps: IntArray, from: Int, to: Int): String = String(cps, from, to - from)
}
