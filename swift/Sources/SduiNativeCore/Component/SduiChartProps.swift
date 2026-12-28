import Foundation

extension PropReader {
    /// `chart` の `props`。`items`（オブジェクトの配列）の各項目から、`label` のパスで名前を、`series` の各 `value` のパスで値を読む。
    func chart() -> SduiComponent.Chart {
        typealias Chart = SduiComponent.Chart
        let variant = choice("variant", SduiChartVariant.allCases) ?? .bar
        let label = read("label", "a dot-separated path such as \"month\"") { $0.stringValue.flatMap { JsonPath(parsing: $0) } }
        var items = read("items", "an array of objects", { $0.arrayValue }) ?? []
        if items.count > Chart.maxItems {
            report?(SduiIssue(.invalidProp, at: "\(location).items", "only the first \(Chart.maxItems) items are shown"))
            items = Array(items.prefix(Chart.maxItems))
        }
        // オブジェクトでない項目は報告して飛ばす。
        var objects: [(index: Int, value: JsonValue)] = []
        for (i, item) in items.enumerated() {
            if case .object = item {
                objects.append((i, item))
            } else {
                report?(SduiIssue(.invalidProp, at: "\(location).items.\(i)", "expected an object"))
            }
        }
        let labels = objects.map { item -> String in
            guard let label else { return "" }
            let at = "\(location).items.\(item.index).\(label.description)"
            switch item.value.value(at: label) {
            case nil, .null?: return ""
            case .array?, .object?:
                report?(SduiIssue(.invalidProp, at: at, "expected a string, number or bool"))
                return ""
            case let value?: return SduiTemplate.embed(value)
            }
        }
        var series: [SduiChartSeries] = []
        let seriesAt = "\(location).series"
        switch props.exactValue(forKey: "series") {
        case nil, .null?:
            report?(SduiIssue(.invalidProp, at: seriesAt, "chart needs series"))
        case let .array(entries)?:
            if entries.isEmpty || entries.count > Chart.maxSeries {
                report?(SduiIssue(.invalidProp, at: seriesAt, "expected 1 to \(Chart.maxSeries) series"))
            }
            if variant.isCircular, entries.count > 1 {
                report?(SduiIssue(.invalidProp, at: seriesAt, "a pie or donut chart uses only the first series"))
            }
            for (j, entry) in entries.prefix(Chart.maxSeries).enumerated() {
                series.append(chartSeries(entry, at: "\(seriesAt).\(j)", items: objects, circular: variant.isCircular && j == 0))
            }
        default:
            report?(SduiIssue(.invalidProp, at: seriesAt, "expected an array of series"))
        }
        var min = number("min", "a number") { _ in true }
        var max = number("max", "a number") { _ in true }
        if let lo = min, let hi = max, lo >= hi {
            report?(SduiIssue(.invalidProp, at: "\(location).max", "max must be greater than min"))
            min = nil
            max = nil
        }
        let alt = text("alt")
        var chart = Chart(
            variant: variant, labels: labels, series: series, stacked: bool("stacked") ?? false, min: min, max: max,
            // 後ろは 0.3 までの名前。
            showsLegend: bool("showsLegend") ?? bool("showLegend"), showsGrid: bool("showsGrid") ?? bool("showGrid") ?? true,
            valuePrefix: text("valuePrefix"), valueSuffix: text("valueSuffix"), alt: alt.isEmpty ? nil : alt
        )
        chart.gradient = bool("gradient") ?? false
        chart.curve = choice("curve", SduiChartCurve.allCases) ?? .linear
        chart.tooltip = bool("tooltip") ?? false
        chart.animate = bool("animate") ?? false
        return chart
    }

    /// 系列 1 つ（`{name, value, color, variant}`）。読めない系列も位置（既定の色）を保つために、値の無い系列として残す。
    private func chartSeries(_ entry: JsonValue, at: String, items: [(index: Int, value: JsonValue)], circular: Bool) -> SduiChartSeries {
        guard case let .object(fields) = entry else {
            report?(SduiIssue(.invalidProp, at: at, "expected {name, value, color, variant}"))
            return SduiChartSeries(name: "", values: items.map { _ in nil })
        }
        reportUnknownKeys(fields, at: at, known: ["name", "value", "color", "variant"], "unknown series key")
        var reader = PropReader(props: fields, location: at, theme: theme, report: report)
        reader.code = code
        let path = reader.read("value", "a dot-separated path such as \"sales\"") { $0.stringValue.flatMap { JsonPath(parsing: $0) } }
        if path == nil, fields["value"] == nil || fields["value"] == .null {
            report?(SduiIssue(.invalidProp, at: "\(at).value", "a series needs value"))
        }
        let values = items.map { item -> Double? in
            guard let path else { return nil }
            let valueAt = "\(location).items.\(item.index).\(path.description)"
            switch item.value.value(at: path) {
            case nil, .null?: return nil
            case let .number(n)?:
                if circular, n < 0 {
                    report?(SduiIssue(.invalidProp, at: valueAt, "a pie or donut chart needs values of 0 or more"))
                    return nil
                }
                return n
            default:
                report?(SduiIssue(.invalidProp, at: valueAt, "expected a number"))
                return nil
            }
        }
        let variant = reader.choice("variant", [SduiChartVariant.bar, .line, .area])
        return SduiChartSeries(name: reader.text("name"), values: values, color: reader.color("color"), variant: variant)
    }
}
