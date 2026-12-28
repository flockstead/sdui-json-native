/// 日付・時間の書式の文字列を区切ったもの。そのまま出す文字か、同じ英字の続き（`yyyy`・`MM` など）。
enum SduiDatePatternPiece {
    case literal(String)
    case letters(Unicode.Scalar, count: Int)

    /// 書式の文字列を区切る（`formatDate`・`datePicker`・`formatDuration` で同じ引用の規則）。`''` は `'` 1 つ、`'…'` の中はそのまま
    /// （中の `''` も `'` 1 つ）、英字でない文字はそのまま。閉じていない `'`・空の文字列は `nil`。Kotlin の `sduiDatePatternPieces` と同じ。
    static func pieces(of pattern: String) -> [SduiDatePatternPiece]? {
        let scalars = Array(pattern.unicodeScalars)
        guard !scalars.isEmpty else { return nil }
        var pieces: [SduiDatePatternPiece] = []
        var literal = String.UnicodeScalarView()
        func flush() {
            if !literal.isEmpty { pieces.append(.literal(String(literal))) }
            literal = String.UnicodeScalarView()
        }
        var quoted = false
        var i = 0
        while i < scalars.count {
            let c = scalars[i]
            var count = 1
            if c == "'", i + 1 < scalars.count, scalars[i + 1] == "'" {
                literal.append(c)
                count = 2
            } else if c == "'" {
                quoted.toggle()
            } else if quoted || !((0x41...0x5A).contains(c.value) || (0x61...0x7A).contains(c.value)) {
                literal.append(c)
            } else {
                while i + count < scalars.count, scalars[i + count] == c { count += 1 }
                flush()
                pieces.append(.letters(c, count: count))
            }
            i += count
        }
        flush()
        return quoted ? nil : pieces
    }
}
