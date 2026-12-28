extension SduiMarkdown {
    private struct Fence {
        let char: UInt32
        let length: Int
        let indent: Int
        let language: String?
    }

    private struct Item {
        let kind: UInt32
        let ordered: Bool
        let start: Int64
        let content: [UInt32]
    }

    /// Markdown の行を、かたまりの並びにする（仕様 13.7 節）。
    struct BlockParser {
        let lines: [[UInt32]]
        let inline: Inline
        var out: [SduiMarkdownBlock] = []
        var i = 0

        init(lines: [[UInt32]], inline: Inline) {
            self.lines = lines
            self.inline = inline
        }

        mutating func parse() -> [SduiMarkdownBlock] {
            while i < lines.count {
                let line = lines[i]
                if isBlank(line) {
                    i += 1
                    continue
                }
                if let open = fence(line) {
                    code(open)
                } else if let head = heading(line) {
                    out.append(.heading(level: head.level, spans: inline.spans(head.content)))
                    i += 1
                } else if isBreak(line) {
                    out.append(.divider)
                    i += 1
                } else if let first = item(line) {
                    list(first)
                } else {
                    paragraph()
                }
            }
            return out
        }

        private mutating func paragraph() {
            var buf: [UInt32] = []
            var first = true
            while i < lines.count, !isBlank(lines[i]), first || !interrupts(lines[i]) {
                if !first { buf.append(nl) }
                buf += trim(lines[i])
                first = false
                i += 1
            }
            out.append(.paragraph(inline.spans(buf)))
        }

        private mutating func list(_ first: Item) {
            var items: [[UInt32]] = []
            var current = first.content
            i += 1
            while i < lines.count {
                let line = lines[i]
                if isBlank(line) {
                    var k = i
                    while k < lines.count, isBlank(lines[k]) { k += 1 }
                    if k < lines.count, let after = item(lines[k]), after.kind == first.kind, !isBreak(lines[k]) {
                        i = k
                        continue
                    }
                    break
                }
                if let next = item(line), !isBreak(line) {
                    if next.kind != first.kind { break }
                    items.append(current)
                    current = next.content
                    i += 1
                    continue
                }
                if interrupts(line) { break }
                current.append(nl)
                current += trim(line)
                i += 1
            }
            items.append(current)
            out.append(.listBlock(ordered: first.ordered, start: first.start, items: items.map { inline.spans($0) }))
        }

        private mutating func code(_ open: Fence) {
            var body: [String] = []
            i += 1
            while i < lines.count {
                let line = lines[i]
                if closes(line, open) {
                    i += 1
                    break
                }
                // 開きの囲みの字下げ（3 つまで）だけ、各行の頭の空白を外す。
                var drop = 0
                while drop < open.indent, drop < line.count, line[drop] == space { drop += 1 }
                body.append(string(line[drop...]))
                i += 1
            }
            out.append(.code(text: body.joined(separator: "\n"), language: open.language))
        }

        private func interrupts(_ line: [UInt32]) -> Bool {
            fence(line) != nil || heading(line) != nil || isBreak(line) || item(line) != nil
        }
    }

    private static func indent(_ line: [UInt32]) -> Int {
        var n = 0
        while n < line.count, line[n] == space || line[n] == tab { n += 1 }
        return n
    }

    private static func fence(_ line: [UInt32]) -> Fence? {
        let ind = indent(line)
        guard ind <= 3, ind < line.count else { return nil }
        let c = line[ind]
        guard c == backtick || c == tilde else { return nil }
        var n = 0
        while ind + n < line.count, line[ind + n] == c { n += 1 }
        guard n >= 3 else { return nil }
        let info = trim(Array(line[(ind + n)...]))
        if c == backtick, info.contains(backtick) { return nil }
        let word = info.prefix { $0 != space && $0 != tab }
        return Fence(char: c, length: n, indent: ind, language: word.isEmpty ? nil : string(word))
    }

    private static func closes(_ line: [UInt32], _ open: Fence) -> Bool {
        let ind = indent(line)
        guard ind <= 3 else { return false }
        var n = 0
        while ind + n < line.count, line[ind + n] == open.char { n += 1 }
        guard n >= open.length else { return false }
        return line[(ind + n)...].allSatisfy { $0 == space || $0 == tab }
    }

    private static func heading(_ line: [UInt32]) -> (level: Int, content: [UInt32])? {
        let ind = indent(line)
        guard ind <= 3 else { return nil }
        var n = 0
        while ind + n < line.count, line[ind + n] == hash { n += 1 }
        guard (1...6).contains(n) else { return nil }
        let rest = ind + n
        if rest < line.count, line[rest] != space, line[rest] != tab { return nil }
        var content = trim(Array(line[rest...]))
        // 閉じの # の並び（前に空白があるか、それだけのもの）を外す。
        var end = content.count
        while end > 0, content[end - 1] == hash { end -= 1 }
        if end == 0 || content[end - 1] == space || content[end - 1] == tab { content = trim(Array(content[..<end])) }
        return (n, content)
    }

    private static func isBreak(_ line: [UInt32]) -> Bool {
        guard indent(line) <= 3 else { return false }
        var mark: UInt32 = 0
        var count = 0
        for c in line {
            if c == space || c == tab { continue }
            if c == dash || c == star || c == underscore, mark == 0 || mark == c {
                mark = c
                count += 1
            } else {
                return false
            }
        }
        return count >= 3
    }

    private static func item(_ line: [UInt32]) -> Item? {
        let ind = indent(line)
        guard ind <= 3, ind < line.count else { return nil }
        let c = line[ind]
        var after: Int
        let kind: UInt32
        var start: Int64 = 0
        let ordered: Bool
        if c == dash || c == star || c == plus {
            after = ind + 1
            kind = c
            ordered = false
        } else {
            var n = 0
            while ind + n < line.count, (digit0...digit9).contains(line[ind + n]), n < 10 { n += 1 }
            guard (1...9).contains(n), ind + n < line.count else { return nil }
            let d = line[ind + n]
            guard d == dot || d == parenClose else { return nil }
            for k in ind..<(ind + n) { start = start * 10 + Int64(line[k] - digit0) }
            after = ind + n + 1
            kind = d
            ordered = true
        }
        if after < line.count, line[after] != space, line[after] != tab { return nil }
        while after < line.count, line[after] == space || line[after] == tab { after += 1 }
        return Item(kind: kind, ordered: ordered, start: start, content: trim(Array(line[after...])))
    }
}
