extension SduiHtml {
    /// 作りかけのかたまりを、`markdown` と同じかたまりにする。
    struct BlockBuilder {
        let linkColor: SduiColor?
        let codeBackground: SduiColor?
        /// 部分が多すぎて、残りを 1 つにまとめたか。
        private(set) var capped = false

        init(linkColor: SduiColor?, codeBackground: SduiColor?) {
            self.linkColor = linkColor
            self.codeBackground = codeBackground
        }

        mutating func block(_ draft: Draft) -> SduiMarkdownBlock {
            switch draft {
            case let .fixed(block): return block
            case let .spans(heading, runs):
                let spans = spans(runs)
                return heading > 0 ? .heading(level: heading, spans: spans) : .paragraph(spans)
            case let .list(list, start, items):
                var read: [[SduiTextSpan]] = []
                for item in items { read.append(spans(item)) }
                return .listBlock(ordered: list.ordered, start: list.ordered ? start : 0, items: read)
            case let .table(grid, cells, texts):
                var read: [SduiMarkdownTable.Cell] = []
                for (i, place) in grid.cells.enumerated() {
                    read.append(SduiMarkdownTable.Cell(
                        row: place.row, column: place.column, rowSpan: place.rowSpan, columnSpan: place.columnSpan,
                        header: cells[i].header, align: cells[i].align, spans: spans(texts[i])
                    ))
                }
                return .table(SduiMarkdownTable(columnCount: grid.columnCount, rowCount: grid.rowCount, cells: read))
            }
        }

        /// 同じ見た目の隣をつなぎ、多すぎれば残りを飾らない 1 つにまとめる（`markdown` と同じ）。
        private mutating func spans(_ runs: [Run]) -> [SduiTextSpan] {
            var merged: [Run] = []
            for run in runs {
                if merged.last?.look == run.look {
                    merged[merged.count - 1].text.append(contentsOf: run.text)
                } else {
                    merged.append(run)
                }
            }
            let max = SduiTextSpan.maxSpans
            if merged.count <= max { return merged.map(span) }
            capped = true
            var rest = String.UnicodeScalarView()
            for run in merged.dropFirst(max - 1) { rest.append(contentsOf: run.text) }
            return merged.prefix(max - 1).map(span) + [SduiTextSpan(text: String(rest))]
        }

        private func span(_ run: Run) -> SduiTextSpan {
            let look = run.look
            return SduiTextSpan(
                text: String(run.text),
                fontWeight: look.bold ? 700 : nil,
                color: look.link != nil ? linkColor : nil,
                backgroundColor: look.code ? codeBackground : nil,
                italic: look.italic ? true : nil,
                fontFamily: look.code ? .monospace : nil,
                // 線は 1 つだけ引ける（取り消し線が勝つ）。
                textDecoration: look.strike ? .strikethrough : look.underline ? .underline : nil,
                link: look.link.map { .string($0) }
            )
        }
    }
}
