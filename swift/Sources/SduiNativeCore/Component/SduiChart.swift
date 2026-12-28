import Foundation

extension SduiComponent {
    /// 数の並びのグラフ（仕様 13 節の `chart`）。軸の範囲・目盛り・積み上げ・円の割合・棒の位置はコア（``SduiChartLayout``）で決め、
    /// 各 OS は描くだけにする。Kotlin の `SduiComponent.Chart` と同じ読み方。
    @_spi(Renderer) public struct Chart: Sendable, Hashable {
        /// 項目（`items`）の数の上限。
        public static let maxItems = 200
        /// 系列（`series`）の数の上限。
        public static let maxSeries = 8
        /// 高さを書かないときの高さ（pt / dp）。
        public static let defaultHeight: Double = 200
        /// 系列（円では項目）の既定の色。9 番目からは頭に戻る。
        public static let palette: [SduiColor] = [
            SduiColor(red: 0x4E, green: 0x79, blue: 0xA7), SduiColor(red: 0xF2, green: 0x8E, blue: 0x2B),
            SduiColor(red: 0xE1, green: 0x57, blue: 0x59), SduiColor(red: 0x76, green: 0xB7, blue: 0xB2),
            SduiColor(red: 0x59, green: 0xA1, blue: 0x4F), SduiColor(red: 0xED, green: 0xC9, blue: 0x48),
            SduiColor(red: 0xB0, green: 0x7A, blue: 0xA1), SduiColor(red: 0xFF, green: 0x9D, blue: 0xA7),
        ]

        public var variant: SduiChartVariant
        /// 項目ごとの名前（横の軸・円の凡例）。
        public var labels: [String]
        /// 系列（1〜``maxSeries``。円は 1 つ目だけを使う）。どの系列も値は ``labels`` と同じ数。
        public var series: [SduiChartSeries]
        /// 棒・線・面を積み上げるか（円では使わない）。
        public var stacked: Bool
        /// 縦の軸の下端・上端（書いたときだけ。無ければ値からきりのよい値に決める）。
        public var min: Double?
        public var max: Double?
        public var showsLegend: Bool
        public var showsGrid: Bool
        /// 目盛り・読み上げの値の前と後ろに付ける文字（`¥`・`%` など）。
        public var valuePrefix: String
        public var valueSuffix: String
        /// 読み上げの説明。`nil` なら ``spokenSummary`` が値から作る。
        public var alt: String?
        /// 棒・面をグラデーションで塗るか（棒は値の端から下端へ、面は描く所の上端から下端へ薄くする）。
        public var gradient: Bool = false
        /// 線・面の線のつなぎ方。
        public var curve: SduiChartCurve = .linear
        /// 押す・横になぞると、その項目の値を吹き出しで出すか。
        public var tooltip: Bool = false
        /// 出たときに、棒を伸ばし・線を書き始め側から引き・円を回して描くか。
        public var animate: Bool = false
        /// 出たときの動きの長さ（ミリ秒）。
        public static let animationDuration: Double = 700

        public init(
            variant: SduiChartVariant = .bar, labels: [String], series: [SduiChartSeries], stacked: Bool = false,
            min: Double? = nil, max: Double? = nil, showsLegend: Bool? = nil, showsGrid: Bool = true,
            valuePrefix: String = "", valueSuffix: String = "", alt: String? = nil
        ) {
            self.variant = variant
            self.labels = labels
            self.series = series
            self.stacked = stacked
            self.min = min
            self.max = max
            self.showsLegend = showsLegend ?? (variant.isCircular || series.count > 1)
            self.showsGrid = showsGrid
            self.valuePrefix = valuePrefix
            self.valueSuffix = valueSuffix
            self.alt = alt
        }

        /// 系列 [index] の描き方（棒・線・面）。系列の `variant` が無ければグラフの ``variant``。円ではグラフの ``variant``。
        public func seriesVariant(_ index: Int) -> SduiChartVariant {
            guard !variant.isCircular, series.indices.contains(index) else { return variant }
            return series[index].variant ?? variant
        }

        /// 項目 [item] の系列 [series] の棒（棒の系列でなければ `nil`）。棒の系列だけを数えて並べる（線・面の系列は場所を取らない）。
        public func bar(item: Int, series index: Int) -> SduiChartBar? {
            guard seriesVariant(index) == .bar else { return nil }
            let bars = series.indices.filter { seriesVariant($0) == .bar }
            guard let position = bars.firstIndex(of: index) else { return nil }
            return SduiChartLayout.bar(item: item, series: position, itemCount: labels.count, seriesCount: bars.count, stacked: stacked)
        }

        /// 系列 [index] の色（書いていなければ ``palette`` から）。
        public func seriesColor(_ index: Int) -> SduiColor {
            (series.indices.contains(index) ? series[index].color : nil) ?? Self.palette[Swift.max(index, 0) % Self.palette.count]
        }

        /// 円の項目 [index] の色（``palette`` から）。
        public func sliceColor(_ index: Int) -> SduiColor { Self.palette[Swift.max(index, 0) % Self.palette.count] }

        /// 系列ごと・項目ごとの棒（線・面の点）の下端と上端。値の無い項目は `nil`。
        /// 積み上げは同じ描き方（棒・線・面）の系列どうしで積む。
        public var segments: [[SduiChartSegment?]] {
            let kinds: [SduiChartVariant] = [.bar, .line, .area]
            let groups = series.indices.map { kinds.firstIndex(of: seriesVariant($0)) ?? 0 }
            return SduiChartLayout.segments(series.map(\.values), stacked: stacked, groups: groups)
        }

        /// 縦の軸（範囲と目盛り）。
        public var axis: SduiChartAxis {
            let tops = segments.flatMap { $0.compactMap { $0?.value } }
            // 棒・面の系列が 1 つでもあれば 0 を入れる（線だけなら入れない）。
            let includeZero = series.isEmpty ? variant != .line : series.indices.contains { seriesVariant($0) != .line }
            return SduiChartLayout.axis(values: tops, includeZero: includeZero, min: min, max: max)
        }

        /// 円の項目ごとの割合（1 つ目の系列の値から）。
        public var slices: [SduiChartSlice] {
            SduiChartLayout.slices(series.first?.values ?? labels.map { _ in nil })
        }

        /// 凡例（円は項目の名前、ほかは系列の名前）。
        public var legend: [SduiChartLegendItem] {
            if variant.isCircular {
                return labels.indices.map { SduiChartLegendItem(name: labels[$0], color: sliceColor($0)) }
            }
            return series.indices.map { SduiChartLegendItem(name: series[$0].name, color: seriesColor($0)) }
        }

        /// 目盛りの文字（`formatNumber` と同じ書き方で、小数は目盛りの刻みの桁。負の数は `-` を前に付ける）。
        public func tickLabel(_ value: Double, axis: SduiChartAxis) -> String {
            value.isFinite ? valueText(value, fraction: axis.fractionDigits) : "-"
        }

        /// 読み上げの説明。``alt`` があればそれ。無ければ「名前: 値」を `; ` でつなぐ（系列が 2 つ以上なら「名前: 系列 値, 系列 値」、
        /// 円は「名前: 値 (割合%)」。値が割合と同じ文字なら割合を重ねない。値の無いものは `-`）。
        public var spokenSummary: String {
            if let alt { return alt }
            if variant.isCircular {
                let slices = self.slices
                return labels.indices.map { i in "\(labels[i]): \(sliceText(item: i, slices: slices))" }.joined(separator: "; ")
            }
            return labels.indices.map { i in
                let parts = series.map { s -> String in
                    let text = i < s.values.count ? s.values[i].map { valueText($0, fraction: nil) } ?? "-" : "-"
                    return series.count > 1 ? "\(s.name) \(text)" : text
                }
                return "\(labels[i]): \(parts.joined(separator: ", "))"
            }.joined(separator: "; ")
        }

        /// 項目 [item] の吹き出しの中身（項目が無ければ `nil`）。見出しは項目の名前。棒・線・面は系列ごとに 1 行（名前・値・色。
        /// 値の無いものは `-`）、円は 1 行（「値 (割合%)」と切れの色。値が割合と同じ文字なら値だけ）。値の書き方は読み上げと同じ。
        public func tooltipContent(item: Int) -> SduiChartTooltip? {
            guard labels.indices.contains(item) else { return nil }
            if variant.isCircular {
                let text = sliceText(item: item, slices: slices)
                return SduiChartTooltip(title: labels[item], rows: [SduiChartTooltipRow(name: "", text: text, color: sliceColor(item))])
            }
            let rows = series.indices.map { j -> SduiChartTooltipRow in
                let values = series[j].values
                let text = item < values.count ? values[item].map { valueText($0, fraction: nil) } ?? "-" : "-"
                return SduiChartTooltipRow(name: series[j].name, text: text, color: seriesColor(j))
            }
            return SduiChartTooltip(title: labels[item], rows: rows)
        }

        /// 円の切れ [item] の「値 (割合%)」。値の書き方が割合と同じ文字（割合を値に書いたグラフの「46%」など）なら、割合を重ねずに値だけ。
        private func sliceText(item: Int, slices: [SduiChartSlice]) -> String {
            let values = series.first?.values ?? []
            let value = item < values.count ? values[item] : nil
            let share = item < slices.count ? (slices[item].end - slices[item].start) * 100 : 0
            let percent = SduiNumberFormat.format(share, fraction: 0).body + "%"
            let text = value.map { valueText($0, fraction: nil) } ?? "-"
            return text == percent ? text : "\(text) (\(percent))"
        }

        private func valueText(_ value: Double, fraction: Int?) -> String {
            guard value.isFinite else { return "-" }
            let (negative, body) = SduiNumberFormat.format(value, fraction: fraction)
            return (negative ? "-" : "") + valuePrefix + body + valueSuffix
        }
    }
}
