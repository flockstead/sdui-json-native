/// `markdown` の 1 つのかたまり（仕様 13.7 節）。Kotlin の `SduiMarkdownBlock` と同じ。
@_spi(Renderer) public indirect enum SduiMarkdownBlock: Sendable, Hashable {
    /// 段落。行の区切りはそのまま改行として描く。
    case paragraph([SduiTextSpan])
    /// 見出し。`level` は 1〜6。
    case heading(level: Int, spans: [SduiTextSpan])
    /// 箇条書き。`ordered` なら番号付きで、最初の番号は `start`。`items` は項目ごとの部分の並び。
    case listBlock(ordered: Bool, start: Int64, items: [[SduiTextSpan]])
    /// コードのかたまり。`text` はそのまま（装飾しない）。`language` は囲みの後ろの最初の語（無ければ `nil`）。
    case code(text: String, language: String?)
    /// 区切り線。
    case divider
    /// 画像（`html` だけが作る。仕様 13.7.1 節）。
    case image(SduiMarkdownImage)
    /// 表（`html` だけが作る。仕様 13.7.1 節）。
    case table(SduiMarkdownTable)
    /// 字下げしたかたまり（`html` だけが作る。箇条書きの中・引用など）。`level` は段（1 から）。`block` は字下げを含まない。
    case indented(level: Int, block: SduiMarkdownBlock)

    /// 1 段の字下げ（pt / dp。Kotlin では `Indented.WIDTH`）。
    public static let indentWidth: Double = 20

    /// 箇条書きの `index` 番目（0 から）の項目の印（`•`・`3.`）。箇条書きでなければ空文字（Kotlin では `ListBlock.marker`）。
    public func marker(_ index: Int) -> String {
        guard case let .listBlock(ordered, start, _) = self else { return "" }
        return ordered ? "\(start + Int64(index))." : "•"
    }
}

/// `html` の中の表（仕様 13.7.1 節）。Kotlin の `SduiMarkdownBlock.Table` と同じ。
@_spi(Renderer) public struct SduiMarkdownTable: Sendable, Hashable {
    /// マス。
    public struct Cell: Sendable, Hashable {
        /// 行・列の番号（0 から）と、またぐ数（1 以上）。
        public var row: Int
        public var column: Int
        public var rowSpan: Int
        public var columnSpan: Int
        /// 見出し（`th`）か。
        public var header: Bool
        /// 横の揃え（書いていなければ `nil`。ノードの `textAlign` に従う）。
        public var align: SduiAlignment?
        public var spans: [SduiTextSpan]

        public init(
            row: Int, column: Int, rowSpan: Int = 1, columnSpan: Int = 1, header: Bool = false, align: SduiAlignment? = nil,
            spans: [SduiTextSpan]
        ) {
            self.row = row
            self.column = column
            self.rowSpan = rowSpan
            self.columnSpan = columnSpan
            self.header = header
            self.align = align
            self.spans = spans
        }

        /// 途中で折り返すと読みにくいマスか（``SduiTableCellAppearance/keepsOneLine``）。
        public var keepsOneLine: Bool { SduiTableCellAppearance(text: spans.map(\.text).joined()).keepsOneLine }
    }

    /// 列の数（2 以上）。
    public var columnCount: Int
    public var rowCount: Int
    /// 結合を解いた置き場所を持つマス。行の順・列の順。
    public var cells: [Cell]

    public init(columnCount: Int, rowCount: Int, cells: [Cell]) {
        self.columnCount = columnCount
        self.rowCount = rowCount
        self.cells = cells
    }
}

/// `html` の中の画像（仕様 13.7.1 節）。Kotlin の `SduiMarkdownBlock.Image` と同じ。
@_spi(Renderer) public struct SduiMarkdownImage: Sendable, Hashable {
    /// 大きさの分からない画像の枠の幅 ÷ 高さ。
    public static let defaultAspectRatio: Double = 1.5
    /// 幅 ÷ 高さの上限（逆数が下限）。サーバの文字列だけで、画面に置けない大きさの枠を作らせない。
    public static let maxAspectRatio: Double = 20

    public var url: String
    /// 読み上げの名前。無い・空なら `nil`（飾り）。
    public var alt: String?
    /// `img` に書いた幅（無ければ `nil`）。
    public var width: Int?
    /// `img` に書いた高さ（無ければ `nil`）。
    public var height: Int?
    /// リンクの中の画像の URL（押すと `onLink`）。
    public var link: String?

    public init(url: String, alt: String? = nil, width: Int? = nil, height: Int? = nil, link: String? = nil) {
        self.url = url
        self.alt = alt
        self.width = width
        self.height = height
        self.link = link
    }

    /// 枠の幅 ÷ 高さ（1/``maxAspectRatio``〜``maxAspectRatio``）。大きさが 2 つそろっていなければ ``defaultAspectRatio``。
    public var aspectRatio: Double {
        guard let width, let height, width > 0, height > 0 else { return Self.defaultAspectRatio }
        return min(max(Double(width) / Double(height), 1 / Self.maxAspectRatio), Self.maxAspectRatio)
    }
}
