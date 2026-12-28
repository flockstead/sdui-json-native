extension SduiMarkdown {
    /// リンクの URL の中の、かっこの入れ子の上限。超えたらリンクにしない。
    private static let maxURLParens = 32
    /// 強調の閉じから、開きを探す深さ。
    private static let maxLookback = 32

    /// 強調の記号の並び。
    private final class Delim {
        let char: UInt32
        let length: Int
        let canOpen: Bool
        let canClose: Bool
        /// 閉じとして使った数（使った順。内側から）。
        var closes: [Int] = []
        /// 開きとして使った数（使った順。内側から）。
        var opens: [Int] = []
        var left: Int

        init(char: UInt32, length: Int, canOpen: Bool, canClose: Bool) {
            self.char = char
            self.length = length
            self.canOpen = canOpen
            self.canClose = canClose
            left = length
        }
    }

    private indirect enum Token {
        case text([UInt32])
        case delim(Delim)
        case code(String)
        case link(url: String, children: [Token])
    }

    /// 字句を 1 つ読んだ結果。飾らない文字（`char` を `count` 個）か、トークン。
    private enum Lexeme {
        case text(UInt32, count: Int)
        case token(Token)
    }

    private struct Style: Equatable {
        var bold = 0
        var italic = 0
        var strike = 0

        func applying(_ char: UInt32, _ use: Int, _ sign: Int) -> Style {
            var s = self
            if char == tilde {
                s.strike += sign
            } else if use == 2 {
                s.bold += sign
            } else {
                s.italic += sign
            }
            return s
        }
    }

    /// 文の中の記法（強調・コード・リンク・URL）を、部分の並びにする。
    final class Inline {
        let linkColor: SduiColor?
        let codeBackground: SduiColor?
        /// 逆引用符の並び（両端まで続くもの）の始まりを、長さごとに前から並べたもの。閉じを探すのを二分探索にする。
        private var runs: [Int: [Int]] = [:]

        let onCapped: () -> Void
        /// 埋め込んだ値の印（`valueMark` + ASCII の記号）を読むか（`text` の `format: markdown`）。`markdown` の部品は読まない。
        let readsValueMarks: Bool

        init(linkColor: SduiColor?, codeBackground: SduiColor?, onCapped: @escaping () -> Void, readsValueMarks: Bool = false) {
            self.readsValueMarks = readsValueMarks
            self.linkColor = linkColor
            self.codeBackground = codeBackground
            self.onCapped = onCapped
        }

        /// `k` が値の印（`valueMark` + ASCII の記号）の始まりか。
        private func isMark(_ cps: [UInt32], _ k: Int, _ to: Int) -> Bool {
            readsValueMarks && cps[k] == valueMark && k + 1 < to && isPunct(cps[k + 1])
        }

        /// `k` がエスケープ（`\` + ASCII の記号）の始まりか。
        private func isEscape(_ cps: [UInt32], _ k: Int, _ to: Int) -> Bool {
            cps[k] == backslash && k + 1 < to && isPunct(cps[k + 1])
        }

        /// `from..<to` の文字から、値の印を外す（印の直後の記号だけを残す）。
        private func unmarked(_ cps: [UInt32], _ from: Int, _ to: Int) -> [UInt32] {
            var out: [UInt32] = []
            var k = from
            while k < to {
                if isMark(cps, k, to) { k += 1 }
                out.append(cps[k])
                k += 1
            }
            return out
        }

        func spans(_ cps: [UInt32]) -> [SduiTextSpan] {
            runs = backtickRuns(cps)
            let tokens = tokenize(cps, 0, cps.count, inLink: false)
            match(tokens)
            var out: [SduiTextSpan] = []
            emit(tokens, Style(), nil, &out)
            return cap(merge(out))
        }

        /// 部分が多すぎるときは、上限の 1 つ前までを残し、残りの文字を飾らない 1 つの部分にまとめる（描く手間を抑える）。
        private func cap(_ spans: [SduiTextSpan]) -> [SduiTextSpan] {
            let limit = SduiTextSpan.maxSpans
            guard spans.count > limit else { return spans }
            onCapped()
            let rest = spans[(limit - 1)...].map(\.text).joined()
            return Array(spans.prefix(limit - 1)) + [SduiTextSpan(text: rest)]
        }

        private func tokenize(_ cps: [UInt32], _ from: Int, _ to: Int, inLink: Bool) -> [Token] {
            var tokens: [Token] = []
            var buf: [UInt32] = []
            var p = from
            while p < to {
                let (lexeme, next) = lex(cps, p, from: from, to: to, inLink: inLink)
                switch lexeme {
                case let .text(char, count):
                    buf += repeatElement(char, count: count)
                case let .token(token):
                    if !buf.isEmpty {
                        tokens.append(.text(buf))
                        buf.removeAll()
                    }
                    tokens.append(token)
                }
                p = next
            }
            if !buf.isEmpty { tokens.append(.text(buf)) }
            return tokens
        }

        /// `p` から始まる字句を 1 つ読み、その結果と次の位置を返す。字句: 文字の印・`\` のエスケープ・コード・
        /// 自動リンク（`<…>`）・リンク（`[…](…)`）・強調の記号・ふつうの文字。リンクの中ではリンクを読まない。
        private func lex(_ cps: [UInt32], _ p: Int, from: Int, to: Int, inLink: Bool) -> (Lexeme, next: Int) {
            let c = cps[p]
            if isMark(cps, p, to) { return (.text(cps[p + 1], count: 1), p + 2) }
            if isEscape(cps, p, to) { return (.text(cps[p + 1], count: 1), p + 2) }
            if c == backtick {
                let n = run(cps, p, to)
                guard let close = codeClose(p + n, to, n) else { return (.text(backtick, count: n), p + n) }
                return (.token(.code(codeText(cps, p + n, close))), close + n)
            }
            if c == less, !inLink, let q = autolinkEnd(cps, p + 1, to) {
                let url = Array(cps[(p + 1)..<q])
                return (.token(.link(url: string(url), children: [.text(url)])), q + 1)
            }
            if c == bracketOpen, !inLink, let link = link(cps, p, to) {
                let children = tokenize(cps, p + 1, link.textEnd, inLink: true)
                match(children)
                return (.token(.link(url: url(cps, link.urlFrom, link.urlTo), children: children)), link.urlTo + 1)
            }
            if c == star || c == underscore || c == tilde {
                let n = run(cps, p, to)
                // `~` は 2 つ以上続いたときだけ打ち消し線の記号。
                if c == tilde, n < 2 { return (.text(c, count: 1), p + 1) }
                return (.token(.delim(delimiter(cps, p, n, from: from, to: to))), p + n)
            }
            return (.text(c, count: 1), p + 1)
        }

        /// `p` から `n` 個続く強調の記号。前後の文字から、開き・閉じになれるかを決める（前後が空白や端ならなれない。
        /// `_` は語の中では開き・閉じにならない）。
        private func delimiter(_ cps: [UInt32], _ p: Int, _ n: Int, from: Int, to: Int) -> Delim {
            let c = cps[p]
            let before: UInt32? = p > from ? cps[p - 1] : nil
            let after: UInt32? = p + n < to ? cps[p + n] : nil
            var canOpen = after.map { !isSpace($0) } ?? false
            var canClose = before.map { !isSpace($0) } ?? false
            if c == underscore {
                canOpen = canOpen && !(before.map(isAlnum) ?? false)
                canClose = canClose && !(after.map(isAlnum) ?? false)
            }
            return Delim(char: c, length: n, canOpen: canOpen, canClose: canClose)
        }

        /// 強調の開きと閉じを組にする。記号ごとの積み上げで、交差する組は作らない（間の開きは捨てる）。開きは上から
        /// `maxLookback` 個まで探す。開きと閉じのどちらかが両方になれる記号で、長さの和が 3 の倍数なら組にしない
        /// （どちらも 3 の倍数のときを除く。CommonMark の「3 の規則」）。
        private func match(_ tokens: [Token]) {
            var stacks: [UInt32: [Int]] = [:]
            for (index, token) in tokens.enumerated() {
                guard case let .delim(closer) = token else { continue }
                if closer.canClose {
                    while closer.left > 0 {
                        let own = stacks[closer.char] ?? []
                        guard let found = openerDepth(for: closer, in: own, tokens),
                              case let .delim(opener) = tokens[own[found]] else { break }
                        let top = own[found]
                        let use = used(opener, closer)
                        // 間にある開きは、もう閉じられない（組が交差しないように）。
                        var kept = Array(own[...found])
                        // 積み上げは添字の昇順なので、末尾から外すだけでよい（写し直さない）。
                        for char in Array(stacks.keys) where char != closer.char {
                            while let last = stacks[char]?.last, last > top { stacks[char]?.removeLast() }
                        }
                        opener.opens.append(use)
                        opener.left -= use
                        closer.closes.append(use)
                        closer.left -= use
                        if opener.left == 0 { kept.removeLast() }
                        stacks[closer.char] = kept
                    }
                }
                if closer.canOpen, closer.left > 0 { stacks[closer.char, default: []].append(index) }
            }
        }

        /// `closer` と組になれる開きを、積み上げ `own`（`tokens` の添字）の上から `maxLookback` 個まで探し、`own` の中の位置を返す。
        private func openerDepth(for closer: Delim, in own: [Int], _ tokens: [Token]) -> Int? {
            var depth = own.count - 1
            while depth >= 0, own.count - depth <= maxLookback {
                if case let .delim(opener) = tokens[own[depth]], pairs(opener, closer) { return depth }
                depth -= 1
            }
            return nil
        }

        /// 組にした開きと閉じで使う記号の数。`~~` は 2、`*`・`_` は両方に 2 つ以上残っていれば 2（太字）、でなければ 1（斜体）。
        private func used(_ opener: Delim, _ closer: Delim) -> Int {
            closer.char == tilde ? 2 : (opener.left >= 2 && closer.left >= 2 ? 2 : 1)
        }

        private func pairs(_ opener: Delim, _ closer: Delim) -> Bool {
            if closer.char == tilde { return opener.left >= 2 && closer.left >= 2 }
            let both = (opener.canOpen && opener.canClose) || (closer.canOpen && closer.canClose)
            return !(both && (opener.length + closer.length) % 3 == 0 && !(opener.length % 3 == 0 && closer.length % 3 == 0))
        }

        private func emit(_ tokens: [Token], _ outer: Style, _ link: String?, _ out: inout [SduiTextSpan]) {
            var style = outer
            for token in tokens {
                switch token {
                case let .text(cps): out.append(span(string(cps), style, link, code: false))
                case let .code(text): out.append(span(text, style, link, code: true))
                case let .link(url, children): emit(children, style, url, &out)
                case let .delim(d):
                    for use in d.closes { style = style.applying(d.char, use, -1) }
                    if d.left > 0 { out.append(span(string([UInt32](repeating: d.char, count: d.left)), style, link, code: false)) }
                    for use in d.opens { style = style.applying(d.char, use, 1) }
                }
            }
        }

        private func span(_ text: String, _ style: Style, _ link: String?, code: Bool) -> SduiTextSpan {
            SduiTextSpan(
                text: text,
                fontWeight: style.bold > 0 ? 700 : nil,
                color: link != nil ? linkColor : nil,
                backgroundColor: code ? codeBackground : nil,
                italic: style.italic > 0 ? true : nil,
                fontFamily: code ? .monospace : nil,
                textDecoration: style.strike > 0 ? .strikethrough : nil,
                link: link.map(JsonValue.string)
            )
        }

        /// 見た目とリンクが同じ隣り合う部分をつなぐ。空の部分は捨てる（文字はためておき、つなぐたびに写さない）。
        private func merge(_ spans: [SduiTextSpan]) -> [SduiTextSpan] {
            var out: [SduiTextSpan] = []
            var head: SduiTextSpan?
            var text = ""
            for s in spans where !s.text.isEmpty {
                if let h = head, Self.sameLook(h, s) {
                    text += s.text
                } else {
                    if var h = head {
                        h.text = text
                        out.append(h)
                    }
                    head = s
                    text = s.text
                }
            }
            if var h = head {
                h.text = text
                out.append(h)
            }
            return out
        }

        private static func sameLink(_ a: JsonValue?, _ b: JsonValue?) -> Bool {
            switch (a, b) {
            case (nil, nil): return true
            case let (a?, b?): return a.strictlyEquals(b)
            default: return false
            }
        }

        private static func sameLook(_ a: SduiTextSpan, _ b: SduiTextSpan) -> Bool {
            a.fontWeight == b.fontWeight && a.italic == b.italic && a.textDecoration == b.textDecoration && a.fontFamily == b.fontFamily
                && a.backgroundColor == b.backgroundColor && a.color == b.color && a.fontSize == b.fontSize
                // URL はコードポイントの並びで比べる（`==` は正準等価で、NFC と NFD の URL のリンクをつないでしまう。Kotlin と同じ）。
                && sameLink(a.link, b.link)
        }

        private func run(_ cps: [UInt32], _ p: Int, _ to: Int) -> Int {
            var n = 0
            while p + n < to, cps[p + n] == cps[p] { n += 1 }
            return n
        }

        /// 長さ `n` の逆引用符の並びで閉じる位置（`from` 以降で最初の、ちょうど `n` の並び）。
        /// `from` は開きの並びの直後なので、そこから先の並びは両端まで続く並びだけ。表を引くだけにして、長い入力でも
        /// 開きの数 × 文字数の時間をかけない。
        private func codeClose(_ from: Int, _ to: Int, _ n: Int) -> Int? {
            guard let starts = runs[n] else { return nil }
            var lo = 0
            var hi = starts.count
            while lo < hi {
                let mid = (lo + hi) / 2
                if starts[mid] < from { lo = mid + 1 } else { hi = mid }
            }
            guard lo < starts.count, starts[lo] + n <= to else { return nil }
            return starts[lo]
        }

        private func backtickRuns(_ cps: [UInt32]) -> [Int: [Int]] {
            var out: [Int: [Int]] = [:]
            var k = 0
            while k < cps.count {
                if isMark(cps, k, cps.count) {
                    k += 2
                } else if cps[k] == backtick {
                    let m = run(cps, k, cps.count)
                    out[m, default: []].append(k)
                    k += m
                } else {
                    k += 1
                }
            }
            return out
        }

        /// 文の中のコードの中身。改行は空白にし、両端が空白で中身が空白だけでなければ、1 つずつ外す。
        private func codeText(_ cps: [UInt32], _ from: Int, _ to: Int) -> String {
            var body = unmarked(cps, from, to).map { $0 == nl ? space : $0 }
            if body.count >= 2, body.first == space, body.last == space, body.contains(where: { $0 != space }) {
                body = Array(body.dropFirst().dropLast())
            }
            return string(body)
        }

        /// `<scheme:…>` の `>` の位置。
        private func autolinkEnd(_ cps: [UInt32], _ from: Int, _ to: Int) -> Int? {
            var q = from
            while q < to, cps[q] != greater, cps[q] != less, !isSpace(cps[q]) {
                // 埋め込んだ値の入った <…> は、自動のリンクにしない（値が URL を作らないように）。
                if readsValueMarks, cps[q] == valueMark { return nil }
                q += 1
            }
            guard q < to, cps[q] == greater else { return nil }
            // 名前（英字で始まり、英数字・+ . - が 2〜32 文字）と : が要る。
            var k = from
            guard k < q, isAsciiLetter(cps[k]) else { return nil }
            while k < q, isAlnum(cps[k]) || cps[k] == plus || cps[k] == dot || cps[k] == dash { k += 1 }
            let scheme = k - from
            guard scheme >= 2, scheme <= 32, k < q, cps[k] == colon else { return nil }
            return q
        }

        /// `[文字](URL)` の `]`・URL の始まり・`)` の位置。リンクの文字は `maxLinkText` コードポイントまで
        /// （閉じの無い `[` が並んでも、`[` の数 × 文字数の時間をかけない）。
        private func link(_ cps: [UInt32], _ open: Int, _ to: Int) -> (textEnd: Int, urlFrom: Int, urlTo: Int)? {
            var level = 1
            var k = open + 1
            var closed = false
            scan: while k < to, k - open - 1 <= maxLinkText {
                let c = cps[k]
                if isMark(cps, k, to) {
                    k += 2
                    continue
                }
                // `\` が飛ばすのは直後の ASCII の記号だけ。値の印（U+FFFF）は記号でないので飛ばさず、次の周で印として読む
                // （飛ばすと印の後ろの値の `]` がリンクを閉じ、印が文字として残る）。
                if isEscape(cps, k, to) {
                    k += 2
                    continue
                }
                if c == backtick {
                    let n = run(cps, k, to)
                    if let close = codeClose(k + n, to, n) { k = close + n } else { k += n }
                    continue
                }
                if c == bracketOpen { level += 1 }
                if c == bracketClose {
                    level -= 1
                    if level == 0 {
                        closed = true
                        break scan
                    }
                }
                k += 1
            }
            guard closed, k + 1 < to, cps[k + 1] == parenOpen else { return nil }
            let urlFrom = k + 2
            var r = urlFrom
            var depth = 0
            while r < to, depth > 0 || cps[r] != parenClose {
                if isMark(cps, r, to) || isEscape(cps, r, to) {
                    r += 2
                    continue
                }
                if isSpace(cps[r]) || cps[r] == less { return nil }
                if cps[r] == parenOpen { depth += 1 }
                if cps[r] == parenClose { depth -= 1 }
                if depth > maxURLParens { return nil }
                r += 1
            }
            guard r < to else { return nil }
            return (k, urlFrom, r)
        }

        /// リンクの URL の文字（値の印と、エスケープの `\` は外す）。
        private func url(_ cps: [UInt32], _ from: Int, _ to: Int) -> String {
            var out: [UInt32] = []
            var k = from
            while k < to {
                if isMark(cps, k, to) || isEscape(cps, k, to) { k += 1 }
                out.append(cps[k])
                k += 1
            }
            return string(out)
        }
    }
}
