extension SduiHtml {
    /// タグを前から読み、作りかけのかたまりにする。
    struct Parser {
        private var scanner: Scanner
        private(set) var builder: BlockBuilder

        private var state = State()
        private var frames: [Frame] = []
        private let out = Sink()
        /// 今のかたまりの文字。
        private var runs: [Run] = []
        private var last: UInt32?
        /// 空白の並びの見た目（次の文字の前に、空白 1 つにして置く）。無ければ `nil`。
        private var space: Look?
        /// 今の置き場所の最後が項目で、まだほかのかたまりを挟んでいないときの、その項目。
        private var openItem: Item?
        /// `pre` の直後の改行 1 つ（CRLF も 1 つ）を捨てるか。`droppedReturn` は、その CR だけを捨てた後。
        private var dropsNewline = false
        private var droppedReturn = false
        /// `ul`・`ol` の外の `li` が使う箇条書き。
        private let orphans = ListState(ordered: false, next: 1)

        init(scanner: Scanner, builder: BlockBuilder) {
            self.scanner = scanner
            self.builder = builder
        }

        mutating func parse() -> [SduiMarkdownBlock] {
            while !scanner.isAtEnd {
                if !scanner.startsMarkup {
                    text(scanner.character())
                } else if let found = scanner.markup() {
                    tag(found)
                }
            }
            while !frames.isEmpty { pop() }
            flush()
            var blocks: [SduiMarkdownBlock] = []
            for (level, draft) in out.blocks {
                let block = builder.block(draft)
                blocks.append(level > 0 ? .indented(level: level, block: block) : block)
            }
            return blocks
        }

        // MARK: タグ

        private mutating func tag(_ tag: Tag) {
            if tag.name == "br" {
                lineBreak()
            } else if tag.isClosing {
                close(tag.name)
            } else if tag.name == "hr" {
                closeParagraph()
                flush()
                emit(state.level, .fixed(.divider))
            } else if tag.name == "img" {
                image(tag.attributes)
            } else {
                open(tag.name, tag.attributes)
            }
        }

        private mutating func close(_ name: String) {
            // 開いていない p の閉じも、段落を切る（ブラウザは空の段落を作る）。
            if name == "p", !frames.contains(where: { $0.name == "p" }) { return flush() }
            close(stops: scoped(name, implied(name)?.stops ?? [])) { sameText($0, name) || (isHeading(name) && isHeading($0)) }
        }

        private mutating func open(_ name: String, _ attributes: [String: String]) {
            let block = blocks.contains(name)
            if block { closeParagraph() }
            if let implied = implied(name) { close(stops: scoped(name, implied.stops)) { implied.closes.contains($0) } }
            if let closes = tableCloses(name) { while close(stops: tableOnly, { closes.contains($0) }) {} }
            if name == "a" { close(stops: scoped(name, [])) { $0 == "a" } }
            if block { flush() }
            let before = state
            var next = state
            switch name {
            case "h1": next.heading = 1
            case "h2": next.heading = 2
            case "h3": next.heading = 3
            case "h4": next.heading = 4
            case "h5": next.heading = 5
            case "h6": next.heading = 6
            case "pre":
                next.pre = true
                dropsNewline = true
            case "blockquote", "dd": next.level = deeper(state.level)
            case "ul", "ol", "menu":
                let ordered = name == "ol"
                // 項目に入れずに、箇条書きのすぐ中に書いた箇条書きも 1 段下げる。
                if state.list != nil, state.item == nil { next.level = deeper(state.level) }
                next.list = ListState(ordered: ordered, next: (ordered ? attributes["start"].flatMap(integer) : nil) ?? 1)
                next.item = nil
            case "li":
                let list = state.list ?? orphans
                if list.ordered, let value = attributes["value"].flatMap(integer) { list.next = value }
                next.item = Item(list: list, number: list.next, level: state.level)
                list.next += 1
                next.level = deeper(state.level)
            default: next.look = dressed(state.look, name, attributes["href"].flatMap(link))
            }
            if frames.count >= SduiHtml.maxDepth { return }
            frames.append(Frame(name: name, block: block, before: before))
            state = next
            openTablePart(name, attributes)
        }

        /// 表のタグでなければ、探すのをやめるタグに表・マスを足す。
        private func scoped(_ name: String, _ stops: Set<String>) -> Set<String> {
            tableCloses(name) == nil ? stops.union(tableScope) : tableOnly
        }

        /// 表のタグを開いた後の様子にする。表の外の `tr`・`td` などは、段落を切るだけ。
        private mutating func openTablePart(_ name: String, _ attributes: [String: String]) {
            if name == "table" {
                let role = string(trimmed(lowered((attributes["role"] ?? "").unicodeScalars[...])))
                state.table = TableDraft(plain: role == "presentation" || role == "none")
                state.section = .body
                state.rowAlign = nil
                state.enter(nil)
                return
            }
            guard let table = state.table else { return }
            if let section = sections[name] {
                state.section = section
                table.crossSection()
            } else if name == "tr" {
                state.rowAlign = align(attributes)
                table.addRow(state.section)
            } else if name == "td" || name == "th" {
                let rowSpan = attributes["rowspan"].flatMap(integer) ?? 1
                let columnSpan = attributes["colspan"].flatMap(integer) ?? 1
                let cell = CellDraft(
                    // 整数は 9 桁までなので Int に収まる。
                    spans: .init(columnSpan: Int(min(max(columnSpan, 1), Int64(SduiHtmlTable.maxColumns))), rowSpan: rowSpan < 0 ? 1 : Int(rowSpan)),
                    header: name == "th", align: align(attributes) ?? state.rowAlign
                )
                table.add(cell, state.section)
                state.enter(cell)
            }
        }

        /// 読み終えた表を、今の置き場所に置く。表にしない形なら、マスの中身を順に置く。
        private mutating func closeTable(_ table: TableDraft) {
            for (level, draft) in table.loose.blocks { emit(level, draft) }
            let rows = SduiHtmlTableSection.allCases.flatMap { section in table.rows.filter { $0.section == section } }
            let cells = rows.flatMap(\.cells)
            let texts = cells.compactMap { $0.text() }
            guard !table.plain, texts.count == cells.count,
                  let grid = SduiHtmlTable.place(rows.map { ($0.group, $0.cells.map(\.spans)) }) else {
                for cell in cells { for (level, draft) in cell.sink.blocks { emit(level, draft) } }
                return
            }
            if texts.contains(where: { !$0.isEmpty }) { emit(state.level, .table(grid, cells: cells, texts: texts)) }
        }

        /// 今の置き場所。
        private var sink: Sink { state.cell?.sink ?? state.table?.loose ?? out }

        private func deeper(_ level: Int) -> Int { min(level + 1, SduiHtml.maxIndent) }

        /// 開いている `p` を閉じる（`p` の中に段落を切るタグは入らない）。中の飾りとリンクは、開いたまま次のかたまりへ引き継ぐ。
        private mutating func closeParagraph() {
            guard let i = frames.lastIndex(where: \.block), frames[i].name == "p" else { return }
            flush()
            frames.remove(at: i)
        }

        /// 上から探して最初に `matches` するタグまで閉じる（中に段落があれば、そのタグだけ）。`stops` に先に当たれば何もしない。閉じたか。
        @discardableResult
        private mutating func close(stops: Set<String>, _ matches: (String) -> Bool) -> Bool {
            for i in frames.indices.reversed() {
                if matches(frames[i].name) {
                    if !frames[i].block, frames[i...].contains(where: \.block) {
                        unwrap(i)
                    } else {
                        while frames.count > i { pop() }
                    }
                    return true
                }
                if stops.contains(frames[i].name) { return false }
            }
            return false
        }

        /// タグ `name` の中の文字の見た目。`link` は `a` のときだけ使う。
        private func dressed(_ look: Look, _ name: String, _ link: String?) -> Look {
            var out = look
            switch name {
            case "b", "strong", "th": out.bold = true
            case "i", "em", "cite", "dfn", "var": out.italic = true
            case "s", "strike", "del": out.strike = true
            case "u", "ins": out.underline = true
            case "code", "kbd", "samp", "tt": out.code = true
            case "a": out.link = link
            default: break
            }
            return out
        }

        /// 文の中のタグ（`index` 番目）だけを閉じる。その中で開いたタグは、開いたままにする。
        private mutating func unwrap(_ index: Int) {
            var look = frames.remove(at: index).before.look
            for i in index..<frames.count {
                let inside = i + 1 < frames.count ? frames[i + 1].before.look : state.look
                frames[i].before.look = look
                look = dressed(look, frames[i].name, inside.link)
            }
            state.look = look
        }

        private mutating func pop() {
            guard let frame = frames.popLast() else { return }
            if frame.block { flush() }
            let table = state.table
            state = frame.before
            guard let table else { return }
            if frame.name == "table" {
                closeTable(table)
            } else if sections[frame.name] != nil {
                table.crossSection()
            } else if frame.name == "tr" {
                table.rowIsOpen = false
            }
        }

        // MARK: 文字

        private mutating func text(_ c: UInt32) {
            if state.pre {
                let drops = (dropsNewline && (c == newline || c == carriageReturn)) || (droppedReturn && c == newline)
                droppedReturn = dropsNewline && c == carriageReturn
                dropsNewline = false
                if drops { return }
                // CRLF と CR は改行 1 つ。
                if c == carriageReturn {
                    append(newline, state.look)
                } else if c == newline, scanner.endsWithCrlf {
                    return
                } else {
                    append(c, state.look)
                }
            } else if isWhite(c) {
                white()
            } else {
                if let space, let last, last != newline { append(blank, space) }
                space = nil
                append(c, state.look)
            }
        }

        private mutating func white() {
            if space == nil { space = state.look }
        }

        private mutating func lineBreak() {
            space = nil
            dropsNewline = false
            // かたまりの頭の改行は描かない。
            if last != nil { append(newline, state.look) }
        }

        private mutating func append(_ c: UInt32, _ look: Look) {
            guard let scalar = Unicode.Scalar(c) else { return }
            if runs.last?.look != look { runs.append(Run(look: look)) }
            runs[runs.count - 1].text.append(scalar)
            last = c
        }

        private mutating func image(_ attributes: [String: String]) {
            let words = (attributes["alt"] ?? "").unicodeScalars.split { isWhite($0.value) }.map { String($0) }
            let alt = words.joined(separator: " ")
            var url = address(attributes["src"] ?? "")
            // 遅れて読み込む画像は、本物の URL を data-src に持つ（src は無いか、仮の data:）。
            if url.isEmpty || url.unicodeScalars.starts(with: "data:".unicodeScalars) {
                let real = address(attributes["data-src"] ?? "")
                if !real.isEmpty { url = real }
            }
            if url.isEmpty {
                for scalar in alt.unicodeScalars { text(scalar.value) }
                return
            }
            let style = attributes["style"] ?? ""
            let width = stylePixels(style, "width") ?? attributes["width"].flatMap(pixels)
            let height = stylePixels(style, "height") ?? attributes["height"].flatMap(pixels)
            // 計測用の 1×1・0×0 の画像は出さない。
            if let width, let height, width <= 1, height <= 1 { return }
            flush()
            emit(state.level, .fixed(.image(SduiMarkdownImage(
                url: url, alt: alt.isEmpty ? nil : alt, width: width == 0 ? nil : width, height: height == 0 ? nil : height,
                link: state.look.link
            ))))
        }

        // MARK: かたまり

        private mutating func emit(_ level: Int, _ draft: Draft) {
            sink.blocks.append((level, draft))
            openItem = nil
        }

        /// ためた文字を、今いる所に合ったかたまりにする。文字が無ければ何も作らない。
        private mutating func flush() {
            space = nil
            var done = runs
            runs = []
            last = nil
            if state.pre {
                var code = String.UnicodeScalarView()
                for run in done { code.append(contentsOf: run.text) }
                if code.last?.value == newline { code.removeLast() }
                if code.contains(where: { $0.value != newline && $0.value != blank && $0.value != tab }) {
                    emit(state.level, .fixed(.code(text: String(code), language: nil)))
                }
                return
            }
            while let i = done.indices.last {
                while done[i].text.last?.value == newline { done[i].text.removeLast() }
                if !done[i].text.isEmpty { break }
                done.removeLast()
            }
            if done.isEmpty { return }
            guard let item = state.item else {
                emit(state.level, .spans(heading: state.heading, runs: done))
                return
            }
            let sink = sink
            if item.used {
                if openItem === item, state.heading == 0, case .list(let list, let start, var items)? = sink.blocks.last?.draft,
                   let body = items.indices.last {
                    // 同じ項目の次の段落は、改行を挟んで続ける。列から外してから足す（`sink.blocks.last` を名前に持つと、足すたびに項目を全部写す）。
                    let level = sink.blocks[sink.blocks.count - 1].level
                    sink.blocks.removeLast()
                    items[body].append(.plain("\n"))
                    items[body].append(contentsOf: done)
                    sink.blocks.append((level, .list(list, start: start, items: items)))
                } else {
                    emit(state.level, .spans(heading: state.heading, runs: done))
                }
                return
            }
            item.used = true
            if state.heading > 0 { done = done.map(\.bold) }
            if sink.blocks.last?.level == item.level, case .list(let list, let start, var items)? = sink.blocks.last?.draft, list === item.list,
               !list.ordered || start + Int64(items.count) == item.number {
                // 上と同じく、列から外してから足す。
                sink.blocks.removeLast()
                items.append(done)
                sink.blocks.append((item.level, .list(list, start: start, items: items)))
            } else {
                emit(item.level, .list(item.list, start: item.number, items: [done]))
            }
            openItem = item
        }

        // MARK: 状態

        private final class Item {
            let list: ListState
            let number: Int64
            let level: Int
            var used = false

            init(list: ListState, number: Int64, level: Int) {
                self.list = list
                self.number = number
                self.level = level
            }
        }

        /// 今いる所。タグを閉じると開く前のものに戻す。
        private struct State {
            var look = Look()
            var heading = 0
            var pre = false
            var level = 0
            var list: ListState?
            var item: Item?
            var table: TableDraft?
            var section = SduiHtmlTableSection.body
            /// `tr` に書いた揃え。
            var rowAlign: SduiAlignment?
            var cell: CellDraft?

            /// 表・マスの中の初めの様子にする（外の見出し・コード・箇条書きは持ち込まない。飾りと字下げは引き継ぐ）。
            mutating func enter(_ cell: CellDraft?) {
                self.cell = cell
                heading = 0
                pre = false
                list = nil
                item = nil
            }
        }

        /// 読んでいる表。
        private final class TableDraft {
            /// 並べるための表（`role`）で、表にしない。
            let plain: Bool
            var rows: [(section: SduiHtmlTableSection, group: Int, cells: [CellDraft])] = []
            /// 今の区切りの番号。区切りのタグを開く・閉じるたびに進める。
            private var group = 0
            /// 最後の行に、次のマスを足せるか。`tr` の外のマスは 1 行にまとめる。
            var rowIsOpen = false
            /// `caption` と、マスの外の文字。表の前に出す。
            let loose = Sink()

            init(plain: Bool) { self.plain = plain }

            /// 区切りのタグを開いた・閉じた。
            func crossSection() {
                group += 1
                rowIsOpen = false
            }

            func addRow(_ section: SduiHtmlTableSection) {
                rows.append((section, group, []))
                rowIsOpen = true
            }

            func add(_ cell: CellDraft, _ section: SduiHtmlTableSection) {
                if !rowIsOpen { addRow(section) }
                rows[rows.count - 1].cells.append(cell)
            }
        }

        private struct Frame {
            let name: String
            let block: Bool
            var before: State
        }
    }
}
