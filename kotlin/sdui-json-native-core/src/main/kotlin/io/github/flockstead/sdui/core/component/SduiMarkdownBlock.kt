package io.github.flockstead.sdui.core.component

import io.github.flockstead.sdui.core.SduiRendererApi

/** `markdown` の 1 つのかたまり（仕様 13.7 節）。Swift の `SduiMarkdownBlock` と同じ。 */
@SduiRendererApi
public sealed interface SduiMarkdownBlock {
    /** 段落。行の区切りはそのまま改行として描く。 */
    public data class Paragraph(val spans: List<SduiTextSpan>) : SduiMarkdownBlock

    /** 見出し。[level] は 1〜6。 */
    public data class Heading(val level: Int, val spans: List<SduiTextSpan>) : SduiMarkdownBlock

    /** 箇条書き。[ordered] なら番号付きで、最初の番号は [start]。[items] は項目ごとの部分の並び。 */
    public data class ListBlock(val ordered: Boolean, val start: Long, val items: List<List<SduiTextSpan>>) : SduiMarkdownBlock {
        /** [index] 番目（0 から）の項目の印（`•`・`3.`）。 */
        public fun marker(index: Int): String = if (ordered) "${start + index}." else "•"
    }

    /** コードのかたまり。[text] はそのまま（装飾しない）。[language] は囲みの後ろの最初の語（無ければ `null`）。 */
    public data class Code(val text: String, val language: String?) : SduiMarkdownBlock

    /** 区切り線。 */
    public data object Divider : SduiMarkdownBlock

    /**
     * 画像（`html` だけが作る。仕様 13.7.1 節）。[width]・[height] は `img` に書いた大きさ（無ければ `null`）。[link] はリンクの中の
     * 画像の URL（押すと `onLink`）。
     */
    public data class Image(val url: String, val alt: String?, val width: Int?, val height: Int?, val link: String?) : SduiMarkdownBlock {
        /** 枠の幅 ÷ 高さ（1/[MAX_ASPECT_RATIO]〜[MAX_ASPECT_RATIO]）。大きさが 2 つそろっていなければ [DEFAULT_ASPECT_RATIO]。 */
        public val aspectRatio: Double
            get() = if (width != null && height != null && width > 0 && height > 0) {
                (width.toDouble() / height).coerceIn(1 / MAX_ASPECT_RATIO, MAX_ASPECT_RATIO)
            } else {
                DEFAULT_ASPECT_RATIO
            }

        public companion object {
            /** 大きさの分からない画像の枠の幅 ÷ 高さ。 */
            public const val DEFAULT_ASPECT_RATIO: Double = 1.5

            /** 幅 ÷ 高さの上限（逆数が下限）。サーバの文字列だけで、画面に置けない大きさの枠を作らせない。 */
            public const val MAX_ASPECT_RATIO: Double = 20.0
        }
    }

    /** 表（`html` だけが作る。仕様 13.7.1 節）。[cells] は結合を解いた置き場所を持つマスで、行の順・列の順。列は 2 以上。 */
    public data class Table(val columnCount: Int, val rowCount: Int, val cells: List<Cell>) : SduiMarkdownBlock {
        /**
         * マス。[row]・[column] は 0 からの番号、[rowSpan]・[columnSpan] はまたぐ数（1 以上）。[header] は見出し（`th`）、[align] は横の揃え
         * （書いていなければ `null`。ノードの `textAlign` に従う）。
         */
        public data class Cell(
            val row: Int,
            val column: Int,
            val rowSpan: Int = 1,
            val columnSpan: Int = 1,
            val header: Boolean = false,
            val align: SduiAlignment? = null,
            val spans: List<SduiTextSpan>,
        ) {
            /** 途中で折り返すと読みにくいマスか（[SduiTableCellAppearance.keepsOneLine]）。 */
            public val keepsOneLine: Boolean get() = SduiTableCellAppearance(spans.joinToString("") { it.text }).keepsOneLine
        }
    }

    /** 字下げしたかたまり（`html` だけが作る。箇条書きの中・引用など）。[level] は段（1 から）。[block] は字下げを含まない。 */
    public data class Indented(val level: Int, val block: SduiMarkdownBlock) : SduiMarkdownBlock {
        public companion object {
            /** 1 段の字下げ（pt / dp）。 */
            public const val WIDTH: Double = 20.0
        }
    }
}
