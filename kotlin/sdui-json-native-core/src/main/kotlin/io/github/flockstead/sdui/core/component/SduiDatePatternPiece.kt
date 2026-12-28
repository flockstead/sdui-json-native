package io.github.flockstead.sdui.core.component

/** 日付・時間の書式の文字列を区切ったもの。そのまま出す文字か、同じ英字の続き（`yyyy`・`MM` など）。 */
internal sealed interface SduiDatePatternPiece {
    data class Literal(val text: String) : SduiDatePatternPiece

    data class Letters(val letter: Char, val count: Int) : SduiDatePatternPiece
}

/**
 * 書式の文字列を区切る（`formatDate`・`datePicker`・`formatDuration` で同じ引用の規則）。`''` は `'` 1 つ、`'…'` の中はそのまま
 * （中の `''` も `'` 1 つ）、英字でない文字はそのまま。閉じていない `'`・空の文字列は `null`。
 */
internal fun sduiDatePatternPieces(pattern: String): List<SduiDatePatternPiece>? {
    if (pattern.isEmpty()) return null
    val pieces = mutableListOf<SduiDatePatternPiece>()
    val literal = StringBuilder()
    fun flush() {
        if (literal.isNotEmpty()) pieces += SduiDatePatternPiece.Literal(literal.toString())
        literal.clear()
    }
    var quoted = false
    var i = 0
    while (i < pattern.length) {
        val c = pattern[i]
        var count = 1
        when {
            c == '\'' && pattern.getOrNull(i + 1) == '\'' -> {
                literal.append(c)
                count = 2
            }
            c == '\'' -> quoted = !quoted
            // サロゲートの組もそのまま 1 文字ずつ写す（並びは変わらない）。
            quoted || (c !in 'A'..'Z' && c !in 'a'..'z') -> literal.append(c)
            else -> {
                while (pattern.getOrNull(i + count) == c) count += 1
                flush()
                pieces += SduiDatePatternPiece.Letters(c, count)
            }
        }
        i += count
    }
    flush()
    return if (quoted) null else pieces
}
