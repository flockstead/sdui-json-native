/// Markdown（CommonMark の一部と、取り消し線の `~~`）を、かたまりと部分の並びにする（仕様 13.7 節）。Kotlin の `SduiMarkdown` と同じ。
///
/// 文字はコードポイント（Unicode scalar）で数える。記号はどれも ASCII なので、日本語・絵文字・結合文字は、そのまま文字として通す。
@_spi(Renderer) public enum SduiMarkdown {
    /// 読む長さの上限（コードポイント）。超えた分は読まずに報告する。
    static let maxLength = 20_000
    /// リンクの文字（`[` と `]` の間）の長さの上限（コードポイント）。超えたらリンクにしない。
    static let maxLinkText = 500
    /// 文字の大きさの指定が無いときの大きさ（仕様 13 節）。
    static let defaultFontSize = 17.0

    /// 見出しの文字の大きさ（pt / sp。`level` 1〜6）。
    static func headingFontSize(_ level: Int) -> Double {
        switch level {
        case 1: 28
        case 2: 22
        case 3: 20
        default: 17
        }
    }

    /// 見出しの文字の太さ。
    static func headingFontWeight(_ level: Int) -> Int { level <= 2 ? 700 : 600 }

    /// 見出しを描く文字の見た目（ノードの見た目に、見出しの大きさと太さを重ねる）。
    public static func headingStyle(base: SduiTextStyle, level: Int) -> SduiTextStyle {
        var style = base
        style.fontSize = headingFontSize(level)
        style.fontWeight = headingFontWeight(level)
        style.maxLines = nil
        return style
    }

    /// コードのかたまりを描く文字の見た目（等幅で、ノードの大きさより 2 小さい。下限は 1）。
    public static func codeStyle(base: SduiTextStyle) -> SduiTextStyle {
        var style = base
        style.fontFamily = .monospace
        style.fontSize = max(1, (base.fontSize ?? defaultFontSize) - 2)
        style.maxLines = nil
        return style
    }

    /// `text` を読みます。リンクの部分は `linkColor` で塗り、`link` に URL の文字列を入れる。文の中のコードは等幅で
    /// `codeBackground` を敷く。長さは呼ぶ側が `maxLength` で切る。1 つの段落・見出し・項目の部分が
    /// `SduiTextSpan.maxSpans` を超えたら、超えた所から後ろを飾らない 1 つの部分にまとめ、`onCapped` を呼ぶ。
    static func parse(
        _ text: String, linkColor: SduiColor?, codeBackground: SduiColor?, onCapped: @escaping () -> Void = {}
    ) -> [SduiMarkdownBlock] {
        let lines = scalars(text).split(separator: nl, omittingEmptySubsequences: false).map(Array.init)
        var parser = BlockParser(lines: lines, inline: Inline(linkColor: linkColor, codeBackground: codeBackground, onCapped: onCapped))
        return parser.parse()
    }

    /// `text` の `format: markdown`（仕様 13.6 節）: 文の中の記法だけを読み、かたまり（見出し・箇条書き・コードの囲み）は作らない。
    /// 改行・行頭と行末の空白は文字のまま残す。部分が `SduiTextSpan.maxSpans` を超えたら `parse` と同じくまとめて `onCapped` を呼ぶ。
    static func inline(
        _ text: String, linkColor: SduiColor?, codeBackground: SduiColor?, onCapped: @escaping () -> Void = {}
    ) -> [SduiTextSpan] {
        Inline(linkColor: linkColor, codeBackground: codeBackground, onCapped: onCapped, readsValueMarks: true).spans(scalars(text))
    }

    /// 埋め込んだ値の ASCII の記号の前に置く印（U+FFFF。Unicode の非文字で、文字としては使わない）。`inline` は、印の直後の
    /// ASCII の記号を、どこにあっても（コードの中・リンクの URL の中を含む）ただの文字として読み、印は描かない。
    static let valueMark: UInt32 = 0xFFFF

    /// `${}` で埋め込んだ値 `value` を、記法として読ませない形にする（`text` の `format: markdown`。仕様 13.6 節）。
    /// ASCII の記号の前に `valueMark` を置く。日本語・絵文字・結合文字・空白・改行はそのまま。
    static func markValue(_ value: String) -> String {
        var scalars = String.UnicodeScalarView()
        for s in value.unicodeScalars {
            // 不変条件: valueMark（U+FFFF）は代用対の範囲の外なので、Unicode.Scalar はいつも作れる。
            if isPunct(s.value), let mark = Unicode.Scalar(valueMark) { scalars.append(mark) }
            scalars.append(s)
        }
        return String(scalars)
    }

    /// 印（`valueMark` + ASCII の記号）を 1 文字と数えて、`max` コードポイントまでの前の部分（印と記号の間では切らない）。
    /// `unmarked` はその部分から印を外した文字、`cut` は切ったか。
    static func prefixCountingMarks(_ text: String, max: Int) -> (text: String, unmarked: String, cut: Bool) {
        let cps = Array(text.unicodeScalars)
        var kept = String.UnicodeScalarView()
        var unmarked = String.UnicodeScalarView()
        var count = 0
        var k = 0
        while k < cps.count, count < max {
            if cps[k].value == valueMark, k + 1 < cps.count, isPunct(cps[k + 1].value) {
                kept.append(cps[k])
                k += 1
            }
            kept.append(cps[k])
            unmarked.append(cps[k])
            k += 1
            count += 1
        }
        return (String(kept), String(unmarked), k < cps.count)
    }

    /// CRLF と CR を LF にそろえたコードポイントの並び。
    private static func scalars(_ text: String) -> [UInt32] {
        var scalars: [UInt32] = []
        scalars.reserveCapacity(text.unicodeScalars.count)
        var previousCR = false
        for s in text.unicodeScalars {
            // CRLF と CR は LF にそろえる。
            if s.value == 0x0D {
                scalars.append(nl)
                previousCR = true
                continue
            }
            if s.value == nl, previousCR {
                previousCR = false
                continue
            }
            previousCR = false
            scalars.append(s.value)
        }
        return scalars
    }
}
