extension SduiHtml {
    /// タグ 1 つ。`isClosing` は `</…>`。
    struct Tag {
        let name: String
        let attributes: [String: String]
        let isClosing: Bool
    }

    /// HTML の文字を前から読み、文字とタグに分ける。コメントと、中身を出さないタグは読み飛ばす。
    struct Scanner {
        /// `&` から `;` までの長さの上限。
        private static let maxReference = 32

        private let scalars: [UInt32]
        /// 次に読む位置。
        private var p = 0

        init(_ scalars: [UInt32]) { self.scalars = scalars }

        var isAtEnd: Bool { p >= scalars.count }

        /// 今の `<` が、文字でなく、タグかコメントの始まりか。
        var startsMarkup: Bool {
            guard at(p) == less else { return false }
            let next = at(p + 1)
            return isLetter(next) || next == slash || next == bang || next == question
        }

        /// 最後に読んだ 2 文字が、文字のまま書いた CRLF か。
        var endsWithCrlf: Bool { p >= 2 && scalars[p - 1] == newline && scalars[p - 2] == carriageReturn }

        private func at(_ i: Int) -> UInt32? { i < scalars.count ? scalars[i] : nil }

        /// 文字を 1 つ読む（文字参照は、指す文字にする）。
        mutating func character() -> UInt32 { character(end: scalars.count) }

        private mutating func character(end: Int) -> UInt32 {
            if scalars[p] == amp { return reference(end: end) }
            p += 1
            return scalars[p - 1]
        }

        /// タグかコメントを 1 つ読む（`startsMarkup` のときに呼ぶ）。中身を出さないもの・閉じていないタグは `nil`。
        mutating func markup() -> Tag? {
            let isClosing = at(p + 1) == slash
            guard isLetter(at(isClosing ? p + 2 : p + 1)) else {
                skipDeclaration()
                return nil
            }
            p += isClosing ? 2 : 1
            let name = name()
            guard let attributes = attributes() else { return nil }
            if isClosing { return Tag(name: name, attributes: attributes, isClosing: true) }
            if raw.contains(name) {
                skipRaw(name)
            } else if dropped.contains(name) {
                if at(p - 2) != slash { skipNested(name) }
            } else if !void.contains(name) {
                return Tag(name: name, attributes: attributes, isClosing: false)
            }
            return nil
        }

        /// コメントか、`<!…>`・`<?…>`・`</…>` を読み飛ばす。
        private mutating func skipDeclaration() {
            guard at(p + 1) == bang, at(p + 2) == dash, at(p + 3) == dash else { return skip(to: greater) }
            var q = p + 2
            while q < scalars.count, !(scalars[q] == dash && at(q + 1) == dash && at(q + 2) == greater) { q += 1 }
            p = min(q + 3, scalars.count)
        }

        private mutating func skip(to c: UInt32) {
            while p < scalars.count, scalars[p] != c { p += 1 }
            if p < scalars.count { p += 1 }
        }

        /// `p` から始まる `&…;` を読んで進める。文字参照でなければ `&` だけを進める。`end` は読んでよい終わり。
        private mutating func reference(end: Int) -> UInt32 {
            var q = p + 1
            let limit = min(end, p + Self.maxReference)
            while q < limit, scalars[q] != semicolon, isLetter(scalars[q]) || isDigit(scalars[q]) || scalars[q] == hash { q += 1 }
            if q < limit, scalars[q] == semicolon {
                let name = scalars[(p + 1)..<q]
                let found: UInt32?
                if name.first == hash {
                    let digits = name.dropFirst()
                    let hex = digits.first == 0x78 || digits.first == 0x58
                    found = hex ? number(digits.dropFirst(), radix: 16) : number(digits, radix: 10)
                } else {
                    found = SduiHtmlEntities.named(string(name))
                }
                if let found {
                    p = q + 1
                    return found
                }
            }
            p += 1
            return amp
        }

        /// 番号の参照。数でなければ `nil`。大きすぎる数は範囲の外（U+FFFD）にする。
        private func number(_ digits: ArraySlice<UInt32>, radix: UInt32) -> UInt32? {
            if digits.isEmpty { return nil }
            var n: UInt32 = 0
            for c in digits {
                let d: UInt32
                switch c {
                case 0x30...0x39: d = c - 0x30
                case 0x61...0x66: d = c - 0x61 + 10
                case 0x41...0x46: d = c - 0x41 + 10
                default: return nil
                }
                if d >= radix { return nil }
                n = min(n * radix + d, 0x110000)
            }
            return SduiHtmlEntities.numbered(n)
        }

        private mutating func name() -> String {
            let from = p
            while p < scalars.count, !isWhite(scalars[p]), scalars[p] != slash, scalars[p] != greater { p += 1 }
            return lower(from, p)
        }

        private func lower(_ from: Int, _ to: Int) -> String {
            string(scalars[from..<to].map { 0x41...0x5A ~= $0 ? $0 + 0x20 : $0 })
        }

        /// タグの名前の後から `>` までの属性。同じ名前は先のもの。閉じていなければ（文の終わりまで来たら）`nil`。
        private mutating func attributes() -> [String: String]? {
            var out: [String: String] = [:]
            while true {
                while p < scalars.count, isWhite(scalars[p]) || scalars[p] == slash { p += 1 }
                if p >= scalars.count { return nil }
                if scalars[p] == greater {
                    p += 1
                    return out
                }
                let from = p
                p += 1 // 先頭の `=` も名前の文字（HTML の決まり）。
                while p < scalars.count, !isWhite(scalars[p]), scalars[p] != slash, scalars[p] != greater, scalars[p] != equals { p += 1 }
                let name = lower(from, p)
                while p < scalars.count, isWhite(scalars[p]) { p += 1 }
                var value = ""
                if at(p) == equals {
                    p += 1
                    while p < scalars.count, isWhite(scalars[p]) { p += 1 }
                    if let mark = at(p), mark == quote || mark == apostrophe {
                        p += 1
                        var end = p
                        while end < scalars.count, scalars[end] != mark { end += 1 }
                        if end >= scalars.count {
                            p = end
                            return nil
                        }
                        value = self.value(end: end)
                        p = end + 1
                    } else {
                        var end = p
                        while end < scalars.count, !isWhite(scalars[end]), scalars[end] != greater { end += 1 }
                        value = self.value(end: end)
                    }
                }
                if out[name] == nil { out[name] = value }
            }
        }

        /// `p` から `end` までの属性の値（文字参照を読む）。
        private mutating func value(end: Int) -> String {
            var s: [UInt32] = []
            while p < end { s.append(character(end: end)) }
            return string(s)
        }

        /// `</name` まで（中は文字のまま）捨てる。閉じが無ければ最後まで。
        private mutating func skipRaw(_ name: String) {
            let length = name.unicodeScalars.count
            while p < scalars.count {
                if scalars[p] == less, at(p + 1) == slash {
                    let end = p + 2 + length
                    if end <= scalars.count, lower(p + 2, end) == name,
                       end == scalars.count || isWhite(scalars[end]) || scalars[end] == slash || scalars[end] == greater {
                        p = end
                        skip(to: greater)
                        return
                    }
                }
                p += 1
            }
        }

        /// 同じ名前の入れ子を数えて、対の閉じまで捨てる。閉じが無ければ最後まで。
        private mutating func skipNested(_ name: String) {
            var depth = 1
            while p < scalars.count, depth > 0 {
                if scalars[p] != less {
                    p += 1
                    continue
                }
                let end = at(p + 1) == slash
                if isLetter(at(end ? p + 2 : p + 1)) {
                    p += end ? 2 : 1
                    let inner = self.name()
                    if attributes() == nil { return }
                    if inner == name {
                        if end {
                            depth -= 1
                        } else if at(p - 2) != slash {
                            depth += 1
                        }
                    } else if !end, raw.contains(inner) {
                        skipRaw(inner)
                    }
                } else if at(p + 1) == bang {
                    skipDeclaration()
                } else {
                    p += 1
                }
            }
        }
    }
}
