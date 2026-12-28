package io.github.flockstead.sdui.core.component

import io.github.flockstead.sdui.core.style.SduiColor

/**
 * HTML の文字列を、`markdown` と同じかたまりと部分の並びにする（`html` の部品。仕様 13.7.1 節）。Swift の `SduiHtml` と同じ。
 *
 * ブラウザの組み立てをそのままなぞるのではなく、本文に使うタグだけを前から 1 回で読む。スクリプト・埋め込み・スタイルは捨て、
 * 知らないタグは中の文字だけを出す。どんな入力でも落ちず、長さに比例する手間で終わる（再帰しない）。
 */
internal object SduiHtml {
    /** 読む長さの上限（コードポイント）。超えた分は読まずに報告する。 */
    const val MAX_LENGTH: Int = 50_000

    /** 開いたままのタグの深さの上限。超えたタグは見た目を足さず、中の文字だけを出す。 */
    const val MAX_DEPTH: Int = 256

    /** 字下げの段の上限。 */
    const val MAX_INDENT: Int = 8

    fun parse(text: String, linkColor: SduiColor?, codeBackground: SduiColor?, onCapped: () -> Unit = {}): List<SduiMarkdownBlock> =
        SduiHtmlParser(SduiHtmlScanner(text.codePoints().toArray()), SduiHtmlBlockBuilder(linkColor, codeBackground, onCapped)).parse()
}
