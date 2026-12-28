/// 幅・高さ。ケースは今後増えうる（割合の指定など）ので、`switch` には `default` を書いてください。
@_spi(Renderer) public enum SduiSize: Sendable, Hashable {
    /// 固定の長さ（iOS は pt、Android は dp）。
    case fixed(Double)
    /// 親の幅（高さ）いっぱいに広げる。
    case fill
}

/// 上下左右の余白（iOS は pt、Android は dp）。左右は書字方向に従う（`start` は日本語・英語では左）。
@_spi(Renderer) public struct SduiEdgeInsets: Sendable, Hashable {
    /// 上の余白。
    public var top: Double
    /// 書き始め側（日本語・英語では左）の余白。
    public var start: Double
    /// 下の余白。
    public var bottom: Double
    /// 書き終わり側（日本語・英語では右）の余白。
    public var end: Double

    public init(top: Double = 0, start: Double = 0, bottom: Double = 0, end: Double = 0) {
        self.top = top
        self.start = start
        self.bottom = bottom
        self.end = end
    }
}

/// 角ごとの角丸の半径（pt / dp。`cornerRadius`）。左右は書字方向に従う（`topStart` は書き始め側の上の角）。Kotlin の
/// `SduiCornerRadii` と同じ。
@_spi(Renderer) public struct SduiCornerRadii: Sendable, Hashable {
    /// 書き始め側の上の角。
    public var topStart: Double
    /// 書き終わり側の上の角。
    public var topEnd: Double
    /// 書き始め側の下の角。
    public var bottomStart: Double
    /// 書き終わり側の下の角。
    public var bottomEnd: Double

    public init(topStart: Double = 0, topEnd: Double = 0, bottomStart: Double = 0, bottomEnd: Double = 0) {
        self.topStart = topStart
        self.topEnd = topEnd
        self.bottomStart = bottomStart
        self.bottomEnd = bottomEnd
    }

    /// 4 つの角が同じ半径。
    public init(all: Double) {
        self.init(topStart: all, topEnd: all, bottomStart: all, bottomEnd: all)
    }

    /// 4 つの角が同じ半径か。
    public var isUniform: Bool { topStart == topEnd && topStart == bottomStart && topStart == bottomEnd }

    /// 幅 `width`・高さ `height` の枠に収めた半径（仕様 12 節）。負・NaN・無限の角と、負・NaN の大きさは 0 とみなす。
    ///
    /// 書き始め側の上下の和が短い辺を超えたらその 2 つを同じ比で縮め、書き終わり側も同じに縮め（Compose の
    /// `RoundedCornerShape` と同じ）、まだ上・下の辺の長さを超える組が残れば 4 つを同じ比で縮める（Skia の角丸と同じ）。
    /// 4 つ同じ値なら短い辺の半分まで。Kotlin の `SduiCornerRadii.fitted` と同じ。
    public func fitted(width: Double, height: Double) -> SduiCornerRadii {
        func corner(_ value: Double) -> Double { value.isFinite && value >= 0 ? value : 0 }
        func length(_ value: Double) -> Double { value >= 0 ? value : 0 }
        let width = length(width), height = length(height)
        var ts = corner(topStart), te = corner(topEnd), bs = corner(bottomStart), be = corner(bottomEnd)
        let shorter = min(width, height)
        if ts + bs > shorter {
            let scale = shorter / (ts + bs)
            ts *= scale
            bs *= scale
        }
        if te + be > shorter {
            let scale = shorter / (te + be)
            te *= scale
            be *= scale
        }
        var scale = 1.0
        if ts + te > width { scale = min(scale, width / (ts + te)) }
        if bs + be > width { scale = min(scale, width / (bs + be)) }
        return SduiCornerRadii(topStart: ts * scale, topEnd: te * scale, bottomStart: bs * scale, bottomEnd: be * scale)
    }
}

/// `stack` の中の置き場所を割合で書いたもの（仕様 12 節の `stackAlignment` の `{x, y}`）。子の真ん中を、`stack` の幅の `x`・高さの `y` の
/// 所に置く。写真の中の場所を指すので、書字方向によらず `x` は左から。Kotlin の `SduiStackPoint` と同じ。
@_spi(Renderer) public struct SduiStackPoint: Sendable, Hashable {
    /// 左からの割合（0〜1）。
    public var x: Double
    /// 上からの割合（0〜1）。
    public var y: Double

    public init(x: Double = 0.5, y: Double = 0.5) {
        self.x = x
        self.y = y
    }
}

/// 描く位置のずらし（`offset`。pt / dp）。並びの中の大きさ・位置は変えず、描く所・押せる所・読み上げの枠だけを動かす。
/// Kotlin の `SduiOffset` と同じ。
@_spi(Renderer) public struct SduiOffset: Sendable, Hashable {
    /// 横のずらし。正は書き終わり側（日本語・英語では右）。
    public var x: Double
    /// 縦のずらし。正は下。
    public var y: Double

    public init(x: Double = 0, y: Double = 0) {
        self.x = x
        self.y = y
    }

    /// `x`・`y` の絶対値の上限（`shadow` の `x`・`y` と同じ）。
    public static let maxValue = 1_000.0
}

/// 枠線。
@_spi(Renderer) public struct SduiBorder: Sendable, Hashable {
    /// 線の太さ（pt / dp）。JSON で省略すると 1。
    public var width: Double
    /// 線の色。
    public var color: SduiColor

    public init(width: Double, color: SduiColor) {
        self.width = width
        self.color = color
    }
}

/// 枠の外側に落とす影（仕様 12 節の `shadow`）。数の意味は Figma のドロップシャドウ（CSS の `box-shadow`）と同じ。
@_spi(Renderer) public struct SduiShadow: Sendable, Hashable {
    /// 影の色。JSON で省略すると `#00000040`（25% の黒）。
    public var color: SduiColor
    /// ぼかし（pt / dp。0〜100）。ガウスぼかしの標準偏差はこの半分。JSON で省略すると 4。
    public var blur: Double
    /// 横のずらし（pt / dp。-1000〜1000）。正で書き終わり側（日本語・英語では右）。JSON で省略すると 0。
    public var x: Double
    /// 縦のずらし（pt / dp。-1000〜1000）。正で下。JSON で省略すると 4。
    public var y: Double

    public init(color: SduiColor = SduiShadow.defaultColor, blur: Double = 4, x: Double = 0, y: Double = 4) {
        self.color = color
        self.blur = blur
        self.x = x
        self.y = y
    }

    /// JSON で `color` を省略したときの色（Figma のドロップシャドウの既定と同じ）。
    public static let defaultColor = SduiColor(red: 0, green: 0, blue: 0, alpha: 0x40)
    /// `blur` の上限。
    static let maxBlur = 100.0
    /// `x`・`y` の絶対値の上限。
    static let maxOffset = 1_000.0
}
