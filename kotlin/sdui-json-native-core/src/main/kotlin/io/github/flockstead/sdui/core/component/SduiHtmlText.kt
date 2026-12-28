package io.github.flockstead.sdui.core.component

/** 読み手が見る文字の種類。 */
internal object SduiHtmlText {
    fun isLetter(c: Int): Boolean = c in 0x61..0x7A || c in 0x41..0x5A

    fun isDigit(c: Int): Boolean = c in 0x30..0x39

    /** HTML の空白（全角の空白・改行しない空白は文字のまま残す）。 */
    fun isWhite(c: Int): Boolean = c == SPACE || c == TAB || c == NL || c == CR || c == 0x0C

    const val TAB: Int = 0x09
    const val NL: Int = 0x0A
    const val CR: Int = 0x0D
    const val SPACE: Int = 0x20
    const val BANG: Int = 0x21
    const val QUOTE: Int = 0x22
    const val HASH: Int = 0x23
    const val AMP: Int = 0x26
    const val APOSTROPHE: Int = 0x27
    const val DASH: Int = 0x2D
    const val SLASH: Int = 0x2F
    const val SEMICOLON: Int = 0x3B
    const val LESS: Int = 0x3C
    const val EQUALS: Int = 0x3D
    const val GREATER: Int = 0x3E
    const val QUESTION: Int = 0x3F
}
