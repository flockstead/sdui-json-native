/// HTML の文字列を、`markdown` と同じかたまりと部分の並びにする（`html` の部品。仕様 13.7.1 節）。Kotlin の `SduiHtml` と同じ。
///
/// ブラウザの組み立てをそのままなぞるのではなく、本文に使うタグだけを前から 1 回で読む。スクリプト・埋め込み・スタイルは捨て、
/// 知らないタグは中の文字だけを出す。どんな入力でも落ちず、長さに比例する手間で終わる（再帰しない）。
enum SduiHtml {
    /// 読む長さの上限（コードポイント）。超えた分は読まずに報告する。
    static let maxLength = 50_000
    /// 開いたままのタグの深さの上限。超えたタグは見た目を足さず、中の文字だけを出す。
    static let maxDepth = 256
    /// 字下げの段の上限。
    static let maxIndent = 8

    static func parse(
        _ text: String, linkColor: SduiColor?, codeBackground: SduiColor?, onCapped: () -> Void = {}
    ) -> [SduiMarkdownBlock] {
        var parser = Parser(
            scanner: Scanner(text.unicodeScalars.map(\.value)),
            builder: BlockBuilder(linkColor: linkColor, codeBackground: codeBackground)
        )
        let blocks = parser.parse()
        if parser.builder.capped { onCapped() }
        return blocks
    }
}
