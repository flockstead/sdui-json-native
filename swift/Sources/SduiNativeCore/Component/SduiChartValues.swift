import Foundation

/// グラフの種類（`variant`）。
@_spi(Renderer) public enum SduiChartVariant: String, Sendable, Hashable, CaseIterable {
    /// 棒（既定）。系列が 2 つ以上なら項目の中で横に並べる（`stacked` なら積む）。
    case bar
    /// 折れ線。
    case line
    /// 折れ線の下を塗ったもの。
    case area
    /// 円。
    case pie
    /// 真ん中の空いた円。
    case donut

    /// 円（`pie`・`donut`）か。
    public var isCircular: Bool { self == .pie || self == .donut }
}

/// 線・面の線のつなぎ方（`curve`）。
@_spi(Renderer) public enum SduiChartCurve: String, Sendable, Hashable, CaseIterable {
    /// 点と点を直線でつなぐ（既定）。
    case linear
    /// なめらかな曲線でつなぐ。点の値を飛び越えない（隣り合う 2 点の間で、両端の値の外へ出ない）。
    case smooth
}

/// グラフの系列。
@_spi(Renderer) public struct SduiChartSeries: Sendable, Hashable {
    /// 凡例・読み上げの名前。
    public var name: String
    /// 項目ごとの値。値の無い項目は `nil`。
    public var values: [Double?]
    /// 色。`nil` なら ``SduiComponent/Chart/palette`` から。
    public var color: SduiColor?
    /// 描き方（`bar`・`line`・`area`）。`nil` ならグラフの `variant`。棒と線を 1 つのグラフに重ねるときに書く。
    public var variant: SduiChartVariant? = nil

    public init(name: String, values: [Double?], color: SduiColor? = nil, variant: SduiChartVariant? = nil) {
        self.name = name
        self.values = values
        self.color = color
        self.variant = variant
    }
}

/// なめらかな線の、点 i から点 i + 1 への 3 次ベジェ曲線の 2 つの制御点の値。横の位置は点 i から項目の幅の 1/3 と 2/3。
@_spi(Renderer) public struct SduiChartCubic: Sendable, Hashable {
    public var control1: Double
    public var control2: Double

    public init(control1: Double, control2: Double) {
        self.control1 = control1
        self.control2 = control2
    }
}

/// 縦の軸。
@_spi(Renderer) public struct SduiChartAxis: Sendable, Hashable {
    /// 下端と上端（`lower < upper`）。
    public var lower: Double
    public var upper: Double
    /// 目盛りの値（小さい順。どれも下端と上端の間）。
    public var ticks: [Double]
    /// 目盛りの文字の小数の桁数。
    public var fractionDigits: Int

    public init(lower: Double, upper: Double, ticks: [Double], fractionDigits: Int) {
        self.lower = lower
        self.upper = upper
        self.ticks = ticks
        self.fractionDigits = fractionDigits
    }

    /// 値 [value] の高さの割合（下端 0・上端 1。範囲の外は 0〜1 の外になり、描く側が切る）。
    public func fraction(_ value: Double) -> Double { (value - lower) / (upper - lower) }
}

/// 棒（線・面の点）の下端 ``base`` と上端 ``value``（積み上げなら前の系列の上に積んだ位置。線・面の点は ``value``）。
@_spi(Renderer) public struct SduiChartSegment: Sendable, Hashable {
    public var base: Double
    public var value: Double

    public init(base: Double, value: Double) {
        self.base = base
        self.value = value
    }
}

/// 円の 1 項目。真上から時計回りに、1 周を 1 とした割合の始まりと終わり。
@_spi(Renderer) public struct SduiChartSlice: Sendable, Hashable {
    public var start: Double
    public var end: Double

    public init(start: Double, end: Double) {
        self.start = start
        self.end = end
    }
}

/// 凡例の 1 つ。
@_spi(Renderer) public struct SduiChartLegendItem: Sendable, Hashable {
    public var name: String
    public var color: SduiColor

    public init(name: String, color: SduiColor) {
        self.name = name
        self.color = color
    }
}

/// 吹き出し（`tooltip`）の中身。
@_spi(Renderer) public struct SduiChartTooltip: Sendable, Hashable {
    /// 見出し（項目の名前）。
    public var title: String
    /// 系列ごとの行（円は 1 行）。
    public var rows: [SduiChartTooltipRow]

    public init(title: String, rows: [SduiChartTooltipRow]) {
        self.title = title
        self.rows = rows
    }
}

/// 吹き出しの 1 行（色の丸・名前・値）。名前が空なら値だけを出す。
@_spi(Renderer) public struct SduiChartTooltipRow: Sendable, Hashable {
    public var name: String
    public var text: String
    public var color: SduiColor

    public init(name: String, text: String, color: SduiColor) {
        self.name = name
        self.text = text
        self.color = color
    }
}

/// 棒の、描く幅を 1 とした書き始め側からの位置と幅。
@_spi(Renderer) public struct SduiChartBar: Sendable, Hashable {
    public var start: Double
    public var width: Double

    public init(start: Double, width: Double) {
        self.start = start
        self.width = width
    }
}
