extension SduiHtml {
    /// 文字の見た目。
    struct Look: Equatable {
        var bold = false
        var italic = false
        var strike = false
        var underline = false
        var code = false
        var link: String?

        /// URL は正規化せずに比べる（NFC と NFD は別の URL。`String` の `==` は同じとみなす）。
        static func == (a: Look, b: Look) -> Bool {
            a.bold == b.bold && a.italic == b.italic && a.strike == b.strike && a.underline == b.underline && a.code == b.code
                && sameText(a.link, b.link)
        }
    }

    /// 箇条書き。`next` は、次の項目の番号。
    final class ListState {
        let ordered: Bool
        var next: Int64

        init(ordered: Bool, next: Int64) {
            self.ordered = ordered
            self.next = next
        }
    }

    /// 読んだかたまりの置き場所（文書か、表のマス・表の外に出す文字）。
    final class Sink {
        var blocks: [(level: Int, draft: Draft)] = []
    }

    /// 表のマス。
    final class CellDraft {
        let spans: SduiHtmlTable.Spans
        let header: Bool
        let align: SduiAlignment?
        let sink = Sink()

        init(spans: SduiHtmlTable.Spans, header: Bool, align: SduiAlignment?) {
            self.spans = spans
            self.header = header
            self.align = align
        }

        /// 中の文字。段落・見出し・項目を改行でつなぐ。画像・表など、文字でないかたまりがあれば `nil`。
        func text() -> [Run]? {
            var out: [Run] = []
            func line(_ runs: [Run]) {
                if !out.isEmpty { out.append(.plain("\n")) }
                out.append(contentsOf: runs)
            }
            for (_, draft) in sink.blocks {
                switch draft {
                case let .spans(heading, runs): line(heading > 0 ? runs.map(\.bold) : runs)
                case let .list(list, start, items):
                    for (i, item) in items.enumerated() {
                        line([.plain(list.ordered ? "\(start + Int64(i)). " : "• ")] + item)
                    }
                case .fixed, .table: return nil
                }
            }
            // 見出しのマスは、つなぐ改行と項目の印も太字にする。
            return header ? out.map(\.bold) : out
        }
    }

    /// 見た目が同じ、続いた文字。
    struct Run {
        let look: Look
        var text = String.UnicodeScalarView()

        /// 飾らない文字。
        static func plain(_ text: String) -> Run { Run(look: Look(), text: text.unicodeScalars) }

        var bold: Run {
            var look = look
            look.bold = true
            return Run(look: look, text: text)
        }
    }

    /// 作りかけのかたまり。箇条書きは項目を足していく。
    enum Draft {
        case fixed(SduiMarkdownBlock)
        case spans(heading: Int, runs: [Run])
        case list(ListState, start: Int64, items: [[Run]])
        /// `texts` は `cells` と同じ並び。
        case table(SduiHtmlTable.Grid, cells: [CellDraft], texts: [[Run]])
    }
}
