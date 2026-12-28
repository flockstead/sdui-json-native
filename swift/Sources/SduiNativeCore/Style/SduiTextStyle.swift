/// 文字の揃え。左右は書字方向に従う。
@_spi(Renderer) public enum SduiTextAlign: String, Sendable, Hashable {
    /// 書き始め側（日本語・英語では左）。
    case start
    /// 中央。
    case center
    /// 書き終わり側（日本語・英語では右）。
    case end
}

/// 文字の見た目の指定（`props` の `fontSize`・`color` など）。`text` など文字を出すコンポーネントが読む。
///
/// どのプロパティも `nil` は「指定なし」（プラットフォームの既定）。読み方は `SduiStyle` と同じ。
@_spi(Renderer) public struct SduiTextStyle: Sendable, Hashable {
    /// 文字の大きさ（pt / sp）。
    public var fontSize: Double?
    /// 文字の太さ。100〜900（100 刻み）。400 が標準、700 が太字。
    public var fontWeight: Int?
    /// 文字の色。`colorGradient` があればその最初の色（グラデーションで塗れない部品が使う）。
    public var color: SduiColor?
    /// 文字を塗るグラデーション（`color` にオブジェクトを書いたとき）。`text`（`spans` を含む）・`button`・`markdown` が、描いた文字の範囲全体に掛ける。
    public var colorGradient: SduiGradient?
    /// 揃え。
    public var textAlign: SduiTextAlign?
    /// 1 以上。指定が無ければ行数を制限しない。
    public var maxLines: Int?
    /// `maxLines` の行に入りきらないとき、字の大きさをこの割合まで縮める（0 より大きく 1 以下）。`maxLines` が無ければ使わない。
    public var minimumScaleFactor: Double?
    /// 入りきらない文字の切り方。指定が無ければ `ellipsis`。描くときは `clipsOverflow` を見る。
    public var textOverflow: SduiTextOverflow?
    /// 書体。指定が無ければプラットフォームの標準。
    public var fontFamily: SduiFontFamily?
    /// 斜体にするか。
    public var italic: Bool?
    /// 行の高さ（pt / sp。行の上端から次の行の上端まで）。文字の大きさと同じく、利用者の設定に従って拡大する。
    public var lineHeight: Double?
    /// `lineHeight` の足し方。指定が無ければ `between`。`text`・`button` だけが使う。
    public var lineHeightMode: SduiLineHeightMode?
    /// 文字の間隔（pt / sp）。負で詰める。
    public var letterSpacing: Double?
    /// 文字の線。
    public var textDecoration: SduiTextDecoration?

    /// 入りきらない文字を `…` なしで切るか。縮める指定（`minimumScaleFactor`）が効いているときは、縮めた後の末尾を `…` にする（仕様 12 節）。
    public var clipsOverflow: Bool {
        textOverflow == .clip && (maxLines == nil || (minimumScaleFactor ?? 1) >= 1)
    }

    public init() {}

    static let maxFontSize = 1_000.0
    static let maxLinesLimit = 1_000
    static let weightNames: [String: Int] = [
        "ultraLight": 100, "thin": 200, "light": 300, "regular": 400, "medium": 500,
        "semibold": 600, "bold": 700, "heavy": 800, "black": 900,
    ]

    /// 評価済みの `props` から読みます。`location` は `props` の場所。
    /// `typography`（`@typography/…`）は `theme` から `fontSize`・`fontWeight` を決め、`props` に書いたものがそれに勝つ。
    public static func resolve(
        _ props: [String: JsonValue], location: String, theme: SduiTheme? = nil, report: SduiIssueReporter?
    ) -> SduiTextStyle {
        let reader = PropReader(props: props, location: location, theme: theme, report: report)
        var style = SduiTextStyle()
        let typography = reader.read("typography", "a @typography/ token defined in the theme") { value in
            SduiToken.parse(value).flatMap { theme?.typographyToken($0) }
        }
        style.fontSize = fontSize(reader) ?? typography?.fontSize
        style.fontWeight = fontWeight(reader) ?? typography?.fontWeight
        let (color, gradient) = reader.colorOrGradient("color", kind: "color")
        style.color = color ?? gradient?.stops.first?.color
        style.colorGradient = gradient
        style.textAlign = reader.read("textAlign", "start, center or end") { value in
            value.stringValue.flatMap { name in
                [SduiTextAlign.start, .center, .end].first { sameText($0.rawValue, name) }
            }
        }
        style.maxLines = reader.read("maxLines", "an integer from 1 to 1000") { value in
            guard case let .number(n) = value, n >= 1, n <= Double(maxLinesLimit), n.rounded(.towardZero) == n else { return nil }
            return Int(n)
        }
        style.minimumScaleFactor = reader.number("minimumScaleFactor", "a number greater than 0 and up to 1") { $0 > 0 && $0 <= 1 }
        style.textOverflow = reader.read("textOverflow", "ellipsis or clip") { value in
            value.stringValue.flatMap { name in
                SduiTextOverflow.allCases.first { sameText($0.rawValue, name) }
            }
        }
        style.lineHeightMode = reader.read("lineHeightMode", "between or box") { value in
            value.stringValue.flatMap { name in
                SduiLineHeightMode.allCases.first { sameText($0.rawValue, name) }
            }
        }
        style.readFontDetails(reader)
        return style
    }

    static func fontSize(_ reader: PropReader) -> Double? {
        reader.number("fontSize", "a number greater than 0 and up to 1000") { $0 > 0 && $0 <= maxFontSize }
    }

    static func fontWeight(_ reader: PropReader) -> Int? {
        reader.read("fontWeight", "a weight name or 100 to 900 by 100") { value in
            switch value {
            case let .string(name): return weightNames.exactValue(forKey: name)
            case let .number(n):
                guard n >= 100, n <= 900, n.truncatingRemainder(dividingBy: 100) == 0 else { return nil }
                return Int(n)
            default: return nil
            }
        }
    }
}
