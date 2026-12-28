package io.github.flockstead.sdui.core.component

/** 文字の見た目。 */
internal data class SduiHtmlLook(
    val bold: Boolean = false,
    val italic: Boolean = false,
    val strike: Boolean = false,
    val underline: Boolean = false,
    val code: Boolean = false,
    val link: String? = null,
)

/** 箇条書き。[next] は、次の項目の番号。 */
internal class SduiHtmlList(val ordered: Boolean, var next: Long)

/** 表のマス。[blocks] は、字下げの段と中のかたまり。 */
internal class SduiHtmlCell(override val columnSpan: Int, override val rowSpan: Int, val header: Boolean, val align: SduiAlignment?) : SduiHtmlTable.Spans {
    val blocks = ArrayList<Pair<Int, SduiHtmlDraft>>()

    /** 中の文字。段落・見出し・項目を改行でつなぐ。画像・表など、文字でないかたまりがあれば `null`。 */
    fun text(): List<SduiHtmlRun>? {
        val out = ArrayList<SduiHtmlRun>()

        fun line(runs: List<SduiHtmlRun>) {
            if (out.isNotEmpty()) out += SduiHtmlRun.plain("\n")
            out += runs
        }
        for ((_, draft) in blocks) {
            when (draft) {
                is SduiHtmlDraft.Spans -> line(if (draft.heading > 0) draft.runs.bold() else draft.runs)
                is SduiHtmlDraft.ListItems -> draft.items.forEachIndexed { i, item ->
                    line(listOf(SduiHtmlRun.plain(if (draft.list.ordered) "${draft.start + i}. " else "• ")) + item)
                }
                is SduiHtmlDraft.Fixed, is SduiHtmlDraft.Table -> return null
            }
        }
        // 見出しのマスは、つなぐ改行と項目の印も太字にする。
        return if (header) out.bold() else out
    }
}

/** 見た目が同じ、続いた文字。 */
internal class SduiHtmlRun(val look: SduiHtmlLook) {
    val text = StringBuilder()

    companion object {
        /** 飾らない文字。 */
        fun plain(text: String): SduiHtmlRun = SduiHtmlRun(SduiHtmlLook()).also { it.text.append(text) }
    }
}

internal fun List<SduiHtmlRun>.bold(): MutableList<SduiHtmlRun> =
    mapTo(ArrayList()) { run -> SduiHtmlRun(run.look.copy(bold = true)).also { it.text.append(run.text) } }

/** 作りかけのかたまり。箇条書きは項目を足していく。 */
internal sealed interface SduiHtmlDraft {
    class Fixed(val block: SduiMarkdownBlock) : SduiHtmlDraft
    class Spans(val heading: Int, val runs: List<SduiHtmlRun>) : SduiHtmlDraft
    class ListItems(val list: SduiHtmlList, val start: Long, val items: MutableList<MutableList<SduiHtmlRun>>) : SduiHtmlDraft
    class Table(val grid: SduiHtmlTable.Grid<SduiHtmlCell>, val texts: Map<SduiHtmlCell, List<SduiHtmlRun>>) : SduiHtmlDraft
}
