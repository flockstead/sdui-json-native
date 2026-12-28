import Foundation

/// グラフの並べ方（仕様 13 節の「グラフ」。共有の表 `schema/samples/chart/layout.json`。Kotlin の `SduiChartLayout` と同じ）。
@_spi(Renderer) public enum SduiChartLayout {
    /// 項目の幅のうち、棒（系列が 2 つ以上なら並べた棒の組）が使う割合。
    public static let barGroupFraction = 0.6
    /// 目盛りの数のめやす（間の数）。
    static let targetIntervals = 4.0
    /// きりのよい値を切り捨て・切り上げるときに、浮動小数の誤差とみなす幅（刻みに対する割合）。
    static let epsilon = 1e-9

    /// 縦の軸。[values] は描く値（積み上げなら積んだ上端）、[includeZero] なら 0 も入れる（棒・面）。
    ///
    /// 決め方: 値の最小と最大（値が無ければ 0 と 1）を、書いた `min`・`max` で置き換える。上端が下端以下なら広げる（片方だけ
    /// 書いたなら書いていない側を `|書いた値|`（0 なら 1）ずらす。どちらも値からなら、両方 0 なら上端を 1、正なら下端を 0、負なら
    /// 上端を 0）。刻みは (上端 − 下端) / 4 を 1・2・5 × 10 の累乗に切り上げたもの。書いていない端は刻みの倍数に広げ、目盛りは
    /// 下端と上端の間の刻みの倍数。
    public static func axis(values: [Double], includeZero: Bool, min: Double?, max: Double?) -> SduiChartAxis {
        let finite = values.filter(\.isFinite)
        let points = finite + (includeZero ? [0] : [])
        var lo = min ?? points.min() ?? 0
        var hi = max ?? points.max() ?? 1
        if hi <= lo {
            if min != nil, max == nil {
                hi = lo + (lo != 0 ? abs(lo) : 1)
            } else if max != nil, min == nil {
                lo = hi - (hi != 0 ? abs(hi) : 1)
            } else if hi == 0 {
                hi = 1
            } else if lo > 0 {
                lo = 0
            } else {
                hi = 0
            }
        }
        let fallback = SduiChartAxis(lower: 0, upper: 1, ticks: [0, 0.25, 0.5, 0.75, 1], fractionDigits: 2)
        let raw = (hi - lo) / targetIntervals
        guard raw.isFinite, raw > 0 else { return fallback }
        let (s, e) = niceStep(raw)
        let step = multiple(1, s, e)
        let first = min != nil ? (lo / step - epsilon).rounded(.up) : (lo / step + epsilon).rounded(.down)
        let last = max != nil ? (hi / step + epsilon).rounded(.down) : (hi / step - epsilon).rounded(.up)
        var ticks: [Double] = []
        var k = first
        while k <= last, ticks.count < 64 {
            ticks.append(multiple(k, s, e))
            k += 1
        }
        let lower = min ?? ticks.first ?? lo
        let upper = max ?? ticks.last ?? hi
        // 数が大きすぎる・細かすぎて目盛りを作れない（無限大・同じ値の目盛り・端が逆）なら、0〜1 の軸にする。
        let distinct = zip(ticks, ticks.dropFirst()).allSatisfy { $0 < $1 }
        guard lower.isFinite, upper.isFinite, lower < upper, ticks.count >= 2, distinct, ticks.allSatisfy(\.isFinite) else { return fallback }
        return SduiChartAxis(lower: lower, upper: upper, ticks: ticks, fractionDigits: Swift.min(Swift.max(0, -e), SduiNumberFormat.maxFraction))
    }

    /// 系列ごと・項目ごとの下端と上端。積み上げなら、項目ごとに正の値は 0 から上へ、負の値は 0 から下へ、系列の順に積む。
    public static func segments(_ values: [[Double?]], stacked: Bool) -> [[SduiChartSegment?]] {
        segments(values, stacked: stacked, groups: [])
    }

    /// ``segments(_:stacked:)`` の、[groups] の組ごとに積むもの。[groups] は系列ごとの組の番号（同じ組の系列どうしで積む。
    /// 空・足りない系列は組 0）。
    public static func segments(_ values: [[Double?]], stacked: Bool, groups: [Int]) -> [[SduiChartSegment?]] {
        let count = values.map(\.count).max() ?? 0
        var positive: [Int: [Double]] = [:]
        var negative: [Int: [Double]] = [:]
        return values.enumerated().map { j, row in
            let group = j < groups.count ? groups[j] : 0
            return row.enumerated().map { i, value -> SduiChartSegment? in
                guard let value, value.isFinite else { return nil }
                guard stacked else { return SduiChartSegment(base: 0, value: value) }
                if value >= 0 {
                    let base = positive[group]?[i] ?? 0
                    positive[group, default: [Double](repeating: 0, count: count)][i] = base + value
                    return SduiChartSegment(base: base, value: base + value)
                }
                let base = negative[group]?[i] ?? 0
                negative[group, default: [Double](repeating: 0, count: count)][i] = base + value
                return SduiChartSegment(base: base, value: base + value)
            }
        }
    }

    /// なめらかな線（`curve: smooth`）の、続く点の値 [values] の間ごとの制御点（数は点の数 − 1）。点は等しい間で並ぶとして、
    /// 単調な 3 次エルミート曲線（Steffen の方法）にする：間の傾きを d とし、中の点の傾きは前後の d が同じ符号なら
    /// 符号 × min(|前の d|, |後の d|, |前後の d の平均| / 2) × 2、違う符号（山・谷）なら 0、端の点はその間の d。
    /// 制御点は値 + 傾き / 3 と 次の値 − 次の傾き / 3。この傾きなら、曲線は隣り合う 2 点の値の間から出ない。
    public static func smooth(_ values: [Double]) -> [SduiChartCubic] {
        guard values.count >= 2 else { return [] }
        let d = zip(values, values.dropFirst()).map { $1 - $0 }
        var slopes = [Double](repeating: 0, count: values.count)
        slopes[0] = d[0]
        slopes[values.count - 1] = d[d.count - 1]
        for i in 1..<(values.count - 1) {
            let a = d[i - 1], b = d[i]
            guard a * b > 0 else { continue }
            let sign: Double = a > 0 ? 1 : -1
            slopes[i] = sign * 2 * Swift.min(abs(a), abs(b), abs(a + b) / 4)
        }
        // 差が数の範囲を超えた（無限大）所は傾きを 0 にする（制御点を有限に保つ）。
        for i in slopes.indices where !slopes[i].isFinite { slopes[i] = 0 }
        return d.indices.map { i in
            SduiChartCubic(control1: values[i] + slopes[i] / 3, control2: values[i + 1] - slopes[i + 1] / 3)
        }
    }

    /// 円の割合。値の無い項目・0 以下の項目は大きさ 0。正の値が無ければどれも大きさ 0。
    public static func slices(_ values: [Double?]) -> [SduiChartSlice] {
        let sizes = values.map { v -> Double in v.map { $0.isFinite && $0 > 0 ? $0 : 0 } ?? 0 }
        let total = sizes.reduce(0, +)
        guard total > 0, total.isFinite else { return sizes.map { _ in SduiChartSlice(start: 0, end: 0) } }
        var sum = 0.0
        return sizes.map { size in
            defer { sum += size }
            return SduiChartSlice(start: sum / total, end: (sum + size) / total)
        }
    }

    /// 項目 [item] の系列 [series] の棒の、描く幅を 1 とした書き始め側からの位置と幅。項目は等しい幅に分け、棒（の組）は項目の幅の
    /// ``barGroupFraction`` を真ん中に置く。積み上げでない 2 つ以上の系列は、組を系列の数で等分して並べる。
    public static func bar(item: Int, series: Int, itemCount: Int, seriesCount: Int, stacked: Bool) -> SduiChartBar {
        guard itemCount > 0 else { return SduiChartBar(start: 0, width: 0) }
        let band = 1 / Double(itemCount)
        let group = band * barGroupFraction
        let groupStart = Double(item) * band + (band - group) / 2
        guard !stacked, seriesCount > 1 else { return SduiChartBar(start: groupStart, width: group) }
        let width = group / Double(seriesCount)
        return SduiChartBar(start: groupStart + Double(series) * width, width: width)
    }

    /// 項目 [item] の真ん中の、描く幅を 1 とした書き始め側からの位置（線・面の点と、横の軸の名前の位置）。
    public static func center(item: Int, itemCount: Int) -> Double {
        guard itemCount > 0 else { return 0 }
        return (Double(item) + 0.5) / Double(itemCount)
    }

    /// 横の軸の名前を何項目おきに出すか（0・その倍数の項目だけ出す）。項目の幅 [band] の倍数が、いちばん広い名前の幅 [labelWidth] と
    /// 間の 4 を合わせた幅以上になる最小の数（最大は項目の数）。
    public static func labelStride(itemCount: Int, band: Double, labelWidth: Double) -> Int {
        guard itemCount > 1, band.isFinite, band > 0, labelWidth.isFinite else { return 1 }
        var k = 1
        while k < itemCount, Double(k) * band < labelWidth + 4 { k += 1 }
        return k
    }

    /// 縦の軸の目盛り [index] の文字を出すか。目盛りの間が文字の高さより狭いとき（大きな文字など）は [labelStride] で
    /// [stride] おきに間引き、0 の目盛りがあれば 0 を必ず残す（0 から数える）。線は間引かない。
    public static func tickLabelShown(index: Int, ticks: [Double], stride: Int) -> Bool {
        guard stride > 1 else { return true }
        let anchor = ticks.firstIndex(of: 0) ?? 0
        let offset = (index - anchor) % stride
        return offset == 0
    }

    /// 押した所の項目。[position] は描く所の幅を 1 とした書き始め側からの位置（0〜1。両端を含む）。項目の幅で等分した
    /// どの項目に入るか（右端の 1 は最後の項目）。項目が無い・範囲の外・数でなければ `nil`。
    public static func item(at position: Double, itemCount: Int) -> Int? {
        guard itemCount > 0, position.isFinite, position >= 0, position <= 1 else { return nil }
        return Swift.min(Int((position * Double(itemCount)).rounded(.down)), itemCount - 1)
    }

    /// 円を押した所の項目。[dx]・[dy] は真ん中からのずれ（右と下が正）、[radius] は外の半径、[hole] は穴の半径（円は 0）。
    /// 真ん中からの距離が穴の半径以上・外の半径以下で、真上から時計回りの割合（0 以上 1 未満）が切れの始まり以上・終わり未満の
    /// 項目（大きさ 0 の切れは選ばない）。どれにも入らなければ `nil`。
    public static func slice(dx: Double, dy: Double, radius: Double, hole: Double, slices: [SduiChartSlice]) -> Int? {
        guard dx.isFinite, dy.isFinite, radius > 0 else { return nil }
        let distance = (dx * dx + dy * dy).squareRoot()
        guard distance <= radius, distance >= hole else { return nil }
        // 0 - dy にする（-dy は dy が 0 のとき -0 になり、atan2(0, -0) が真下の π になる）。
        var turn = atan2(dx, 0 - dy) / (2 * Double.pi)
        if turn < 0 { turn += 1 }
        if turn >= 1 { turn = 0 }
        return slices.firstIndex { $0.end > $0.start && $0.start <= turn && turn < $0.end }
    }

    /// 出たときの動きの進み（0〜1）。出てからの [elapsed] ミリ秒を長さ [duration] で割って 0〜1 に収め、
    /// 1 − (1 − t)³ で終わりにかけてゆるめる。数でない・長さが 0 以下なら 1（動かさない）。
    public static func reveal(elapsed: Double, duration: Double) -> Double {
        guard elapsed.isFinite, duration.isFinite, duration > 0 else { return 1 }
        let t = Swift.min(Swift.max(elapsed / duration, 0), 1)
        let rest = 1 - t
        return 1 - rest * rest * rest
    }

    /// 吹き出しの書き始め側の端。項目の真ん中 [center] に吹き出しの真ん中を合わせ、幅 [available] の中へ収める（入らなければ 0）。
    public static func tooltipStart(center: Double, width: Double, available: Double) -> Double {
        guard center.isFinite, width.isFinite, available.isFinite else { return 0 }
        return Swift.max(0, Swift.min(center - width / 2, available - width))
    }

    /// raw 以上の、1・2・5 × 10^e のいちばん小さい値の (1・2・5, e)。
    private static func niceStep(_ raw: Double) -> (Int, Int) {
        var e = 0
        if raw >= 1 {
            while e < 400, power10(e + 1) <= raw { e += 1 }
        } else {
            while e > -400, power10(e) > raw { e -= 1 }
        }
        let m = raw / power10(e)
        let s = m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10
        return s == 10 ? (1, e + 1) : (s, e)
    }

    /// k × s × 10^e（10^e の割り算・掛け算は 1 回にして、0.1 + 0.2 のような誤差を出さない）。
    private static func multiple(_ k: Double, _ s: Int, _ e: Int) -> Double {
        e >= 0 ? k * Double(s) * power10(e) : k * Double(s) / power10(-e)
    }

    /// 10^n（n が負なら 1 / 10^-n）。掛け算を n 回くり返す（両 OS で同じ値になるように、`pow` を使わない）。
    private static func power10(_ n: Int) -> Double {
        if n < 0 { return 1 / power10(-n) }
        var r = 1.0
        for _ in 0..<n { r *= 10 }
        return r
    }
}
