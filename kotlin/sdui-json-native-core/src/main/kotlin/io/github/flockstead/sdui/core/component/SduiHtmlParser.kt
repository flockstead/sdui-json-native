package io.github.flockstead.sdui.core.component

import io.github.flockstead.sdui.core.component.SduiHtmlTags.BLOCKS
import io.github.flockstead.sdui.core.component.SduiHtmlTags.IMPLIED
import io.github.flockstead.sdui.core.component.SduiHtmlTags.LISTS
import io.github.flockstead.sdui.core.component.SduiHtmlTags.SECTIONS
import io.github.flockstead.sdui.core.component.SduiHtmlTags.TABLE_CLOSES
import io.github.flockstead.sdui.core.component.SduiHtmlTags.TABLE_ONLY
import io.github.flockstead.sdui.core.component.SduiHtmlTags.TABLE_SCOPE
import io.github.flockstead.sdui.core.component.SduiHtmlTags.isHeading
import io.github.flockstead.sdui.core.component.SduiHtmlText.CR
import io.github.flockstead.sdui.core.component.SduiHtmlText.NL
import io.github.flockstead.sdui.core.component.SduiHtmlText.SPACE
import io.github.flockstead.sdui.core.component.SduiHtmlText.isWhite
import io.github.flockstead.sdui.core.component.SduiHtmlValues.address
import io.github.flockstead.sdui.core.component.SduiHtmlValues.align
import io.github.flockstead.sdui.core.component.SduiHtmlValues.ascii
import io.github.flockstead.sdui.core.component.SduiHtmlValues.integer
import io.github.flockstead.sdui.core.component.SduiHtmlValues.link
import io.github.flockstead.sdui.core.component.SduiHtmlValues.pixels
import io.github.flockstead.sdui.core.component.SduiHtmlValues.stylePixels

/** タグを前から読み、作りかけのかたまりにする。 */
internal class SduiHtmlParser(private val scanner: SduiHtmlScanner, private val builder: SduiHtmlBlockBuilder) {
    private var state = State()
    private val frames = ArrayList<Frame>()
    private val out = ArrayList<Pair<Int, SduiHtmlDraft>>()

    /** 今のかたまりの文字。 */
    private var runs = ArrayList<SduiHtmlRun>()
    private var last = -1

    /** 空白の並びの見た目（次の文字の前に、空白 1 つにして置く）。無ければ `null`。 */
    private var space: SduiHtmlLook? = null

    /** 今の置き場所の最後が項目で、まだほかのかたまりを挟んでいないときの、その項目。 */
    private var openItem: Item? = null

    /** `pre` の直後の改行 1 つ（CRLF も 1 つ）を捨てるか。[droppedReturn] は、その CR だけを捨てた後。 */
    private var dropsNewline = false
    private var droppedReturn = false

    /** `ul`・`ol` の外の `li` が使う箇条書き。 */
    private val orphans = SduiHtmlList(ordered = false, next = 1)

    fun parse(): List<SduiMarkdownBlock> {
        while (!scanner.isAtEnd) {
            if (scanner.startsMarkup) scanner.markup()?.let(::tag) else text(scanner.character())
        }
        while (frames.isNotEmpty()) pop()
        flush()
        return out.map { (level, draft) ->
            val block = builder.block(draft)
            if (level > 0) SduiMarkdownBlock.Indented(level, block) else block
        }
    }

    // ---- タグ ----

    private fun tag(tag: SduiHtmlTag) {
        when {
            tag.name == "br" -> lineBreak()
            tag.isClosing -> close(tag.name)
            tag.name == "hr" -> {
                closeParagraph()
                flush()
                emit(state.level, SduiHtmlDraft.Fixed(SduiMarkdownBlock.Divider))
            }
            tag.name == "img" -> image(tag.attributes)
            else -> open(tag.name, tag.attributes)
        }
    }

    private fun close(name: String) {
        // 開いていない p の閉じも、段落を切る（ブラウザは空の段落を作る）。
        if (name == "p" && frames.none { it.name == "p" }) return flush()
        close({ it == name || (isHeading(name) && isHeading(it)) }, scoped(name, IMPLIED[name]?.second.orEmpty()))
    }

    private fun open(name: String, attributes: Map<String, String>) {
        val block = name in BLOCKS
        if (block) closeParagraph()
        IMPLIED[name]?.let { (names, stops) -> close({ it in names }, scoped(name, stops)) }
        TABLE_CLOSES[name]?.let { names -> while (close({ it in names }, TABLE_ONLY)) Unit }
        if (name == "a") close({ it == "a" }, scoped(name, emptySet()))
        if (block) flush()
        val before = state
        val next = when (name) {
            "h1", "h2", "h3", "h4", "h5", "h6" -> state.copy(heading = name[1] - '0')
            "pre" -> state.copy(pre = true)
            "blockquote", "dd" -> state.copy(level = deeper(state.level))
            in LISTS -> {
                val ordered = name == "ol"
                // 項目に入れずに、箇条書きのすぐ中に書いた箇条書きも 1 段下げる。
                val level = if (state.list != null && state.item == null) deeper(state.level) else state.level
                state.copy(list = SduiHtmlList(ordered, attributes["start"]?.takeIf { ordered }?.let(::integer) ?: 1L), item = null, level = level)
            }
            "li" -> {
                val list = state.list ?: orphans
                if (list.ordered) attributes["value"]?.let(::integer)?.let { list.next = it }
                val item = Item(list, list.next, state.level)
                list.next++
                state.copy(level = deeper(state.level), item = item)
            }
            else -> state.copy(look = dressed(state.look, name, attributes["href"]?.let(::link)))
        }
        if (name == "pre") dropsNewline = true
        if (frames.size >= SduiHtml.MAX_DEPTH) return
        frames += Frame(name, block, before)
        state = if (name in TABLE_CLOSES) tablePart(name, attributes, next) else next
    }

    /** 表のタグでなければ、探すのをやめるタグに表・マスを足す。 */
    private fun scoped(name: String, stops: Set<String>): Set<String> = if (name in TABLE_CLOSES) TABLE_ONLY else stops + TABLE_SCOPE

    /** 表のタグを開いた後の様子。表の外の `tr`・`td` などは、段落を切るだけ。 */
    private fun tablePart(name: String, attributes: Map<String, String>, state: State): State {
        if (name == "table") {
            val role = attributes["role"].orEmpty().trim { isWhite(it.code) }.map(::ascii).joinToString("")
            return state.inside(null).copy(table = TableDraft(role == "presentation" || role == "none"), section = SduiHtmlTableSection.BODY, rowAlign = null)
        }
        val table = state.table ?: return state
        val section = SECTIONS[name]
        return when {
            section != null -> {
                table.group++
                table.row = null
                state.copy(section = section)
            }
            name == "tr" -> {
                table.addRow(state.section)
                state.copy(rowAlign = align(attributes))
            }
            name == "caption" -> state
            else -> {
                val cell = SduiHtmlCell(
                    columnSpan = (attributes["colspan"]?.let(::integer) ?: 1).coerceIn(1, SduiHtmlTable.MAX_COLUMNS.toLong()).toInt(),
                    // 整数は 9 桁までなので Int に収まる。
                    rowSpan = (attributes["rowspan"]?.let(::integer) ?: 1).let { if (it < 0) 1 else it.toInt() },
                    header = name == "th",
                    align = align(attributes) ?: state.rowAlign,
                )
                (table.row ?: table.addRow(state.section)).cells += cell
                state.inside(cell)
            }
        }
    }

    /** 読み終えた表を、今の置き場所に置く。表にしない形なら、マスの中身を順に置く。 */
    private fun closeTable(table: TableDraft) {
        for ((level, draft) in table.loose) emit(level, draft)
        val rows = table.rows.sortedBy { it.section }
        val cells = rows.flatMap { it.cells }
        val grid = if (table.plain) null else SduiHtmlTable.place(rows)
        val texts = HashMap<SduiHtmlCell, List<SduiHtmlRun>>()
        if (grid == null || !cells.all { cell -> cell.text()?.also { texts[cell] = it } != null }) {
            for (cell in cells) for ((level, draft) in cell.blocks) emit(level, draft)
            return
        }
        if (texts.values.any { it.isNotEmpty() }) emit(state.level, SduiHtmlDraft.Table(grid, texts))
    }

    /** 今の置き場所（文書か、表のマス・表の外に出す文字）。 */
    private val sink: MutableList<Pair<Int, SduiHtmlDraft>> get() = state.cell?.blocks ?: state.table?.loose ?: out

    private fun deeper(level: Int): Int = minOf(level + 1, SduiHtml.MAX_INDENT)

    /** 開いている `p` を閉じる（`p` の中に段落を切るタグは入らない）。中の飾りとリンクは、開いたまま次のかたまりへ引き継ぐ。 */
    private fun closeParagraph() {
        val i = frames.indexOfLast { it.block }
        if (i < 0 || frames[i].name != "p") return
        flush()
        frames.removeAt(i)
    }

    /** タグ [name] の中の文字の見た目。[link] は `a` のときだけ使う。 */
    private fun dressed(look: SduiHtmlLook, name: String, link: String?): SduiHtmlLook = when (name) {
        "b", "strong", "th" -> look.copy(bold = true)
        "i", "em", "cite", "dfn", "var" -> look.copy(italic = true)
        "s", "strike", "del" -> look.copy(strike = true)
        "u", "ins" -> look.copy(underline = true)
        "code", "kbd", "samp", "tt" -> look.copy(code = true)
        "a" -> look.copy(link = link)
        else -> look
    }

    /** 文の中のタグ（[index] 番目）だけを閉じる。その中で開いたタグは、開いたままにする。 */
    private fun unwrap(index: Int) {
        var look = frames.removeAt(index).before.look
        for (i in index until frames.size) {
            val frame = frames[i]
            val inside = (frames.getOrNull(i + 1)?.before ?: state).look
            frames[i] = Frame(frame.name, frame.block, frame.before.copy(look = look))
            look = dressed(look, frame.name, inside.link)
        }
        state = state.copy(look = look)
    }

    /** 上から探して最初に [matches] するタグまで閉じる（中に段落があれば、そのタグだけ）。[stops] に先に当たれば何もしない。閉じたか。 */
    private fun close(matches: (String) -> Boolean, stops: Set<String>): Boolean {
        for (i in frames.indices.reversed()) {
            if (matches(frames[i].name)) {
                if (!frames[i].block && frames.indexOfLast { it.block } > i) unwrap(i) else while (frames.size > i) pop()
                return true
            }
            if (frames[i].name in stops) return false
        }
        return false
    }

    private fun pop() {
        val frame = frames.removeAt(frames.size - 1)
        if (frame.block) flush()
        val table = state.table
        state = frame.before
        when {
            table == null -> Unit
            frame.name == "table" -> closeTable(table)
            frame.name == "tr" -> table.row = null
            frame.name in SECTIONS -> {
                table.group++
                table.row = null
            }
        }
    }

    // ---- 文字 ----

    private fun text(c: Int) {
        if (state.pre) {
            val drops = (dropsNewline && (c == NL || c == CR)) || (droppedReturn && c == NL)
            droppedReturn = dropsNewline && c == CR
            dropsNewline = false
            if (drops) return
            // CRLF と CR は改行 1 つ。
            when {
                c == CR -> append(NL, state.look)
                c == NL && scanner.endsWithCrlf -> Unit
                else -> append(c, state.look)
            }
        } else if (isWhite(c)) {
            white()
        } else {
            space?.let { if (last != -1 && last != NL) append(SPACE, it) }
            space = null
            append(c, state.look)
        }
    }

    private fun white() {
        if (space == null) space = state.look
    }

    private fun lineBreak() {
        space = null
        dropsNewline = false
        // かたまりの頭の改行は描かない。
        if (last != -1) append(NL, state.look)
    }

    private fun append(c: Int, look: SduiHtmlLook) {
        val run = runs.lastOrNull()?.takeIf { it.look == look } ?: SduiHtmlRun(look).also { runs += it }
        run.text.appendCodePoint(c)
        last = c
    }

    private fun image(attributes: Map<String, String>) {
        val alt = attributes["alt"].orEmpty().split(' ', '\t', '\n', '\r', '\u000C').filter { it.isNotEmpty() }.joinToString(" ")
        val source = address(attributes["src"].orEmpty())
        // 遅れて読み込む画像は、本物の URL を data-src に持つ（src は無いか、仮の data:）。
        val url = if (source.isEmpty() || source.startsWith("data:")) address(attributes["data-src"].orEmpty()).ifEmpty { source } else source
        if (url.isEmpty()) {
            alt.codePoints().forEach { text(it) }
            return
        }
        val style = attributes["style"].orEmpty()
        val width = stylePixels(style, "width") ?: attributes["width"]?.let(::pixels)
        val height = stylePixels(style, "height") ?: attributes["height"]?.let(::pixels)
        // 計測用の 1×1・0×0 の画像は出さない。
        if (width != null && height != null && width <= 1 && height <= 1) return
        flush()
        val image = SduiMarkdownBlock.Image(url, alt.ifEmpty { null }, width?.takeIf { it > 0 }, height?.takeIf { it > 0 }, state.look.link)
        emit(state.level, SduiHtmlDraft.Fixed(image))
    }

    // ---- かたまり ----

    private fun emit(level: Int, draft: SduiHtmlDraft) {
        sink += level to draft
        openItem = null
    }

    /** ためた文字を、今いる所に合ったかたまりにする。文字が無ければ何も作らない。 */
    private fun flush() {
        space = null
        val done = runs
        runs = ArrayList()
        last = -1
        if (state.pre) {
            val code = done.joinToString("") { it.text }.removeSuffix("\n")
            if (code.any { it != '\n' && it != ' ' && it != '\t' }) emit(state.level, SduiHtmlDraft.Fixed(SduiMarkdownBlock.Code(code, null)))
            return
        }
        while (done.isNotEmpty()) {
            val text = done.last().text
            while (text.isNotEmpty() && text.last() == '\n') text.setLength(text.length - 1)
            if (text.isNotEmpty()) break
            done.removeAt(done.size - 1)
        }
        if (done.isEmpty()) return
        val item = state.item
        if (item == null) {
            emit(state.level, SduiHtmlDraft.Spans(state.heading, done))
            return
        }
        val previous = sink.lastOrNull()
        val list = previous?.second as? SduiHtmlDraft.ListItems
        if (item.used) {
            if (openItem === item && list != null && state.heading == 0) {
                // 同じ項目の次の段落は、改行を挟んで続ける。
                val body = list.items.last()
                body += SduiHtmlRun.plain("\n")
                body += done
            } else {
                emit(state.level, SduiHtmlDraft.Spans(state.heading, done))
            }
            return
        }
        item.used = true
        val body: MutableList<SduiHtmlRun> = if (state.heading > 0) done.bold() else done
        val continues = list != null && list.list === item.list && previous.first == item.level &&
            (!item.list.ordered || list.start + list.items.size == item.number)
        if (continues) list.items += body else emit(item.level, SduiHtmlDraft.ListItems(item.list, item.number, mutableListOf(body)))
        openItem = item
    }

    /** 開いている項目。[used] は、もう文字を置いたか。 */
    private class Item(val list: SduiHtmlList, val number: Long, val level: Int) {
        var used = false
    }

    /** 今いる所。タグを閉じると開く前のものに戻す。 */
    private data class State(
        val look: SduiHtmlLook = SduiHtmlLook(),
        val heading: Int = 0,
        val pre: Boolean = false,
        val level: Int = 0,
        val list: SduiHtmlList? = null,
        val item: Item? = null,
        val table: TableDraft? = null,
        val section: SduiHtmlTableSection = SduiHtmlTableSection.BODY,
        /** `tr` に書いた揃え。 */
        val rowAlign: SduiAlignment? = null,
        val cell: SduiHtmlCell? = null,
    ) {
        /** 表・マスの中の初めの様子（外の見出し・コード・箇条書きは持ち込まない。飾りと字下げは引き継ぐ）。 */
        fun inside(cell: SduiHtmlCell?): State = copy(cell = cell, heading = 0, pre = false, list = null, item = null)
    }

    /** 読んでいる表。[plain] は、並べるための表（`role`）で、表にしない。 */
    private class TableDraft(val plain: Boolean) {
        val rows = ArrayList<SduiHtmlTable.Row<SduiHtmlCell>>()

        /** 今の区切りの番号。区切りのタグを開く・閉じるたびに進める。 */
        var group = 0

        /** 今の行。`tr` の外のマスは 1 行にまとめる。 */
        var row: SduiHtmlTable.Row<SduiHtmlCell>? = null

        /** `caption` と、マスの外の文字。表の前に出す。 */
        val loose = ArrayList<Pair<Int, SduiHtmlDraft>>()

        fun addRow(section: SduiHtmlTableSection): SduiHtmlTable.Row<SduiHtmlCell> = SduiHtmlTable.Row<SduiHtmlCell>(section, group).also {
            rows += it
            row = it
        }
    }

    private class Frame(val name: String, val block: Boolean, val before: State)
}
