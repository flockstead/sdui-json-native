package io.github.flockstead.sdui.core.component

import io.github.flockstead.sdui.core.component.SduiHtmlValues.address
import io.github.flockstead.sdui.core.component.SduiHtmlValues.link

/** タグの種類。 */
internal object SduiHtmlTags {
    /** 中を文字のまま読み、丸ごと捨てるタグ。 */
    val RAW = setOf("script", "style", "title", "textarea", "iframe", "noembed", "noframes", "xmp")

    /** 中のタグごと捨てるタグ。 */
    val DROPPED = setOf("svg", "math", "template", "object", "applet", "select", "datalist", "video", "audio", "canvas")

    /** 中身を持たないタグ（`br`・`hr`・`img` は別に読む）。 */
    val VOID = setOf("meta", "link", "input", "wbr", "col", "area", "base", "embed", "param", "source", "track")

    /** 前後で段落を切るタグ。 */
    val BLOCKS = setOf(
        "p", "div", "section", "article", "header", "footer", "main", "nav", "aside", "figure", "figcaption", "address", "blockquote",
        "ul", "ol", "li", "menu", "dl", "dt", "dd", "pre", "h1", "h2", "h3", "h4", "h5", "h6", "hgroup", "fieldset", "legend", "form",
        "details", "summary", "center", "table", "caption", "thead", "tbody", "tfoot", "tr", "td", "th", "html", "head", "body",
    )

    val LISTS = setOf("ul", "ol", "menu")

    /** 閉じを省けるタグと、さかのぼって探すのをやめるタグ。 */
    val IMPLIED: Map<String, Pair<Set<String>, Set<String>>> = mapOf(
        "li" to (setOf("li") to LISTS),
        "dt" to (setOf("dt", "dd") to setOf("dl")),
        "dd" to (setOf("dt", "dd") to setOf("dl")),
    )

    /** 表の区切りのタグ。 */
    val SECTIONS = mapOf("thead" to SduiHtmlTableSection.HEAD, "tbody" to SduiHtmlTableSection.BODY, "tfoot" to SduiHtmlTableSection.FOOT)

    val CELL_TAGS = setOf("td", "th", "caption")
    val ROW_TAGS = CELL_TAGS + "tr"

    /** 表のタグと、開いたときに閉じるタグ（いちばん内側の表の中の、開いたままのものを全部）。`table` は何も閉じない。 */
    val TABLE_CLOSES: Map<String, Set<String>> =
        mapOf("table" to emptySet<String>(), "tr" to ROW_TAGS) + CELL_TAGS.associateWith { CELL_TAGS } + SECTIONS.keys.associateWith { ROW_TAGS + SECTIONS.keys }

    val TABLE_ONLY = setOf("table")

    /** 表のタグでない閉じ・閉じの省略が、越えて探さないタグ（マスの中から外のタグを閉じない）。 */
    val TABLE_SCOPE = CELL_TAGS + "table"

    fun isHeading(name: String): Boolean = name.length == 2 && name[0] == 'h' && name[1] in '1'..'6'
}
