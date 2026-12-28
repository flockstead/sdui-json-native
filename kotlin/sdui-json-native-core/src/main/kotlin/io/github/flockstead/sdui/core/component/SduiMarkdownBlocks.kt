package io.github.flockstead.sdui.core.component

import io.github.flockstead.sdui.core.component.SduiMarkdownText.BACKTICK
import io.github.flockstead.sdui.core.component.SduiMarkdownText.DASH
import io.github.flockstead.sdui.core.component.SduiMarkdownText.DIGIT_0
import io.github.flockstead.sdui.core.component.SduiMarkdownText.DIGIT_9
import io.github.flockstead.sdui.core.component.SduiMarkdownText.DOT
import io.github.flockstead.sdui.core.component.SduiMarkdownText.HASH
import io.github.flockstead.sdui.core.component.SduiMarkdownText.NL
import io.github.flockstead.sdui.core.component.SduiMarkdownText.PAREN_CLOSE
import io.github.flockstead.sdui.core.component.SduiMarkdownText.PLUS
import io.github.flockstead.sdui.core.component.SduiMarkdownText.SPACE
import io.github.flockstead.sdui.core.component.SduiMarkdownText.STAR
import io.github.flockstead.sdui.core.component.SduiMarkdownText.TAB
import io.github.flockstead.sdui.core.component.SduiMarkdownText.TILDE
import io.github.flockstead.sdui.core.component.SduiMarkdownText.UNDERSCORE
import io.github.flockstead.sdui.core.component.SduiMarkdownText.isBlank
import io.github.flockstead.sdui.core.component.SduiMarkdownText.string
import io.github.flockstead.sdui.core.component.SduiMarkdownText.trim

/** Markdown の行を、かたまりの並びにする（仕様 13.7 節）。 */
internal class SduiMarkdownBlocks(private val lines: List<IntArray>, private val inline: SduiMarkdownInline) {
    private val out = mutableListOf<SduiMarkdownBlock>()
    private var i = 0

    fun parse(): List<SduiMarkdownBlock> {
        while (i < lines.size) {
            val line = lines[i]
            if (isBlank(line)) {
                i++
                continue
            }
            val open = fence(line)
            val head = heading(line)
            val first = item(line)
            when {
                open != null -> code(open)
                head != null -> {
                    out += SduiMarkdownBlock.Heading(head.first, inline.spans(head.second))
                    i++
                }
                isBreak(line) -> {
                    out += SduiMarkdownBlock.Divider
                    i++
                }
                first != null -> list(first)
                else -> paragraph()
            }
        }
        return out
    }

    private fun paragraph() {
        val buf = mutableListOf<Int>()
        while (i < lines.size && !isBlank(lines[i]) && (buf.isEmpty() || !interrupts(lines[i]))) {
            if (buf.isNotEmpty()) buf += NL
            buf.addAll(trim(lines[i]).toList())
            i++
        }
        out += SduiMarkdownBlock.Paragraph(inline.spans(buf.toIntArray()))
    }

    private fun list(first: Item) {
        val items = mutableListOf<MutableList<Int>>()
        var current = first.content.toMutableList()
        i++
        while (i < lines.size) {
            val line = lines[i]
            val next = item(line)
            if (isBlank(line)) {
                var k = i
                while (k < lines.size && isBlank(lines[k])) k++
                val after = lines.getOrNull(k)?.let { item(it) }
                if (after != null && after.kind == first.kind && !isBreak(lines[k])) {
                    i = k
                    continue
                }
                break
            }
            if (next != null && !isBreak(line)) {
                if (next.kind != first.kind) break
                items += current
                current = next.content.toMutableList()
                i++
                continue
            }
            if (interrupts(line)) break
            current += NL
            current.addAll(trim(line).toList())
            i++
        }
        items += current
        out += SduiMarkdownBlock.ListBlock(first.ordered, first.start, items.map { inline.spans(it.toIntArray()) })
    }

    private fun code(open: Fence) {
        val body = mutableListOf<String>()
        i++
        while (i < lines.size) {
            val line = lines[i]
            if (closes(line, open)) {
                i++
                break
            }
            // 開きの囲みの字下げ（3 つまで）だけ、各行の頭の空白を外す。
            var drop = 0
            while (drop < open.indent && drop < line.size && line[drop] == SPACE) drop++
            body += string(line, drop, line.size)
            i++
        }
        out += SduiMarkdownBlock.Code(body.joinToString("\n"), open.language)
    }

    private fun interrupts(line: IntArray): Boolean = fence(line) != null || heading(line) != null || isBreak(line) || item(line) != null
}

private class Fence(val char: Int, val length: Int, val indent: Int, val language: String?)

private class Item(val kind: String, val ordered: Boolean, val start: Long, val content: IntArray)

private fun indent(line: IntArray): Int {
    var n = 0
    while (n < line.size && (line[n] == SPACE || line[n] == TAB)) n++
    return n
}

private fun fence(line: IntArray): Fence? {
    val ind = indent(line)
    if (ind > 3 || ind >= line.size) return null
    val c = line[ind]
    if (c != BACKTICK && c != TILDE) return null
    var n = 0
    while (ind + n < line.size && line[ind + n] == c) n++
    if (n < 3) return null
    // 空白とタブだけを外す（Unicode の空白の決まりに依らない）。
    val info = trim(line.copyOfRange(ind + n, line.size)).let { string(it, 0, it.size) }
    if (c == BACKTICK && info.contains('`')) return null
    val language = info.split(' ', '\t').firstOrNull()?.takeIf { it.isNotEmpty() }
    return Fence(c, n, ind, language)
}

private fun closes(line: IntArray, open: Fence): Boolean {
    val ind = indent(line)
    if (ind > 3) return false
    var n = 0
    while (ind + n < line.size && line[ind + n] == open.char) n++
    if (n < open.length) return false
    for (k in ind + n until line.size) if (line[k] != SPACE && line[k] != TAB) return false
    return true
}

private fun heading(line: IntArray): Pair<Int, IntArray>? {
    val ind = indent(line)
    if (ind > 3) return null
    var n = 0
    while (ind + n < line.size && line[ind + n] == HASH) n++
    if (n !in 1..6) return null
    val rest = ind + n
    if (rest < line.size && line[rest] != SPACE && line[rest] != TAB) return null
    var content = trim(line.copyOfRange(rest, line.size))
    // 閉じの # の並び（前に空白があるか、それだけのもの）を外す。
    var end = content.size
    while (end > 0 && content[end - 1] == HASH) end--
    if (end == 0 || content[end - 1] == SPACE || content[end - 1] == TAB) content = trim(content.copyOfRange(0, end))
    return n to content
}

private fun isBreak(line: IntArray): Boolean {
    if (indent(line) > 3) return false
    var mark = 0
    var count = 0
    for (c in line) {
        when {
            c == SPACE || c == TAB -> continue
            (c == DASH || c == STAR || c == UNDERSCORE) && (mark == 0 || mark == c) -> {
                mark = c
                count++
            }
            else -> return false
        }
    }
    return count >= 3
}

private fun item(line: IntArray): Item? {
    val ind = indent(line)
    if (ind > 3 || ind >= line.size) return null
    val c = line[ind]
    var after: Int
    val kind: String
    var start = 0L
    val ordered: Boolean
    if (c == DASH || c == STAR || c == PLUS) {
        after = ind + 1
        kind = String(Character.toChars(c))
        ordered = false
    } else {
        var n = 0
        while (ind + n < line.size && line[ind + n] in DIGIT_0..DIGIT_9 && n < 10) n++
        if (n !in 1..9 || ind + n >= line.size) return null
        val d = line[ind + n]
        if (d != DOT && d != PAREN_CLOSE) return null
        start = string(line, ind, ind + n).toLong()
        after = ind + n + 1
        kind = String(Character.toChars(d))
        ordered = true
    }
    if (after < line.size && line[after] != SPACE && line[after] != TAB) return null
    while (after < line.size && (line[after] == SPACE || line[after] == TAB)) after++
    return Item(kind, ordered, start, trim(line.copyOfRange(after, line.size)))
}
