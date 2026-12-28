package io.github.flockstead.sdui.core.component

import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.style.SduiColor
import io.github.flockstead.sdui.core.style.SduiFontFamily
import io.github.flockstead.sdui.core.style.SduiTextDecoration

/** 作りかけのかたまりを、`markdown` と同じかたまりにする。 */
internal class SduiHtmlBlockBuilder(
    private val linkColor: SduiColor?,
    private val codeBackground: SduiColor?,
    private val onCapped: () -> Unit,
) {
    fun block(draft: SduiHtmlDraft): SduiMarkdownBlock = when (draft) {
        is SduiHtmlDraft.Fixed -> draft.block
        is SduiHtmlDraft.Spans -> {
            val spans = spans(draft.runs)
            if (draft.heading > 0) SduiMarkdownBlock.Heading(draft.heading, spans) else SduiMarkdownBlock.Paragraph(spans)
        }
        is SduiHtmlDraft.ListItems ->
            SduiMarkdownBlock.ListBlock(draft.list.ordered, if (draft.list.ordered) draft.start else 0, draft.items.map(::spans))
        is SduiHtmlDraft.Table -> SduiMarkdownBlock.Table(
            draft.grid.columnCount,
            draft.grid.rowCount,
            draft.grid.cells.map {
                SduiMarkdownBlock.Table.Cell(it.row, it.column, it.rowSpan, it.columnSpan, it.cell.header, it.cell.align, spans(draft.texts[it.cell].orEmpty()))
            },
        )
    }

    /** 同じ見た目の隣をつなぎ、多すぎれば残りを飾らない 1 つにまとめる（`markdown` と同じ）。 */
    private fun spans(runs: List<SduiHtmlRun>): List<SduiTextSpan> {
        val merged = ArrayList<SduiHtmlRun>()
        for (run in runs) {
            val head = merged.lastOrNull()?.takeIf { it.look == run.look } ?: SduiHtmlRun(run.look).also { merged += it }
            head.text.append(run.text)
        }
        val max = SduiTextSpan.MAX_SPANS
        if (merged.size <= max) return merged.map(::span)
        onCapped()
        return merged.take(max - 1).map(::span) + SduiTextSpan(merged.drop(max - 1).joinToString("") { it.text })
    }

    private fun span(run: SduiHtmlRun): SduiTextSpan = SduiTextSpan(
        text = run.text.toString(),
        fontWeight = if (run.look.bold) 700 else null,
        color = if (run.look.link != null) linkColor else null,
        backgroundColor = if (run.look.code) codeBackground else null,
        italic = if (run.look.italic) true else null,
        fontFamily = if (run.look.code) SduiFontFamily.Monospace else null,
        // 線は 1 つだけ引ける（取り消し線が勝つ）。
        textDecoration = when {
            run.look.strike -> SduiTextDecoration.STRIKETHROUGH
            run.look.underline -> SduiTextDecoration.UNDERLINE
            else -> null
        },
        link = run.look.link?.let { JsonValue.Str(it) },
    )
}
