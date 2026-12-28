/// 同時に来たイベントの扱い。
public enum SduiConcurrency: String, Sendable, Hashable {
    /// 前のアクション列が終わるまで、次を無視する（既定）。
    case drop
    /// 前のアクション列を取り消して、新しい方を走らせる。
    case replace
}

/// イベントに書くアクションの列。
///
/// JSON では、アクション 1 つ・アクションの配列・`{"do": [...], "finally": [...]}` のどれでも書けます。
public struct SduiActionList: Sendable, Hashable {
    /// 順に実行するアクション。失敗したらそこで止まる。
    public var steps: [SduiAction]
    /// `steps` が成功しても失敗しても、最後に必ず実行するアクション。
    public var finally: [SduiAction]
    public var concurrency: SduiConcurrency
    /// `onChange` などで、最後のイベントからこの時間（ミリ秒）待ってから実行する。
    public var debounceMs: Int?

    public init(
        steps: [SduiAction] = [],
        finally: [SduiAction] = [],
        concurrency: SduiConcurrency = .drop,
        debounceMs: Int? = nil
    ) {
        self.steps = steps
        self.finally = finally
        self.concurrency = concurrency
        self.debounceMs = debounceMs
    }

    public static let empty = SduiActionList()

    public var isEmpty: Bool { steps.isEmpty && finally.isEmpty }

    /// 各アクションの場所（列の場所からの相対。`.0`・`.do.1`・空文字列）。パースしたときの JSON の書き方を覚えておき、
    /// 実行時の報告もパース時と同じ場所にするために使う。`nil` なら `.i`・`.finally.i`。等価性には含めない。
    var stepLocations: [String]?
    var finallyLocations: [String]?

    func stepLocation(_ i: Int) -> String {
        if let l = stepLocations, l.indices.contains(i) { return l[i] }
        return ".\(i)"
    }

    func finallyLocation(_ i: Int) -> String {
        if let l = finallyLocations, l.indices.contains(i) { return l[i] }
        return ".finally.\(i)"
    }

    public static func == (a: SduiActionList, b: SduiActionList) -> Bool {
        a.steps == b.steps && a.finally == b.finally && a.concurrency == b.concurrency && a.debounceMs == b.debounceMs
    }

    public func hash(into hasher: inout Hasher) {
        hasher.combine(steps)
        hasher.combine(finally)
        hasher.combine(concurrency)
        hasher.combine(debounceMs)
    }
}

// MARK: - パース

extension SduiActionList {
    static func parse(_ value: JsonValue?, location: String, issues: inout [SduiIssue]) -> SduiActionList {
        guard let value, value != .null else { return .empty }
        switch value {
        case let .array(items):
            let steps = parseSteps(items, location: location, issues: &issues)
            return SduiActionList(steps: steps.map(\.action)).located(location, steps: steps, finally: [])
        case let .object(fields) where fields["type"] == nil && (fields["do"] != nil || fields["finally"] != nil):
            return parseBlock(fields, location: location, issues: &issues)
        case .object:
            let steps = parseSteps([value], location: location, issues: &issues, single: true)
            return SduiActionList(steps: steps.map(\.action)).located(location, steps: steps, finally: [])
        default:
            issues.append(SduiIssue(.invalidAction, at: location, "action must be an object or an array"))
            return .empty
        }
    }

    /// `{do, finally, concurrency, debounceMs}` の形の列を読む。
    /// 報告は JSON に書く順（`concurrency` → `debounceMs` → `do` → `finally`）に出す（Kotlin と同じ。表で固めている）。
    private static func parseBlock(_ fields: [String: JsonValue], location: String, issues: inout [SduiIssue]) -> SduiActionList {
        var concurrency: SduiConcurrency?
        if let c = fields["concurrency"] { concurrency = parseConcurrency(c, location: "\(location).concurrency", issues: &issues) }
        var debounceMs: Int?
        if let d = fields["debounceMs"] { debounceMs = parseDebounceMs(d, location: "\(location).debounceMs", issues: &issues) }
        let steps = parseStepsValue(fields["do"], location: "\(location).do", issues: &issues)
        let finally = parseStepsValue(fields["finally"], location: "\(location).finally", issues: &issues)
        var list = SduiActionList(steps: steps.map(\.action), finally: finally.map(\.action))
            .located(location, steps: steps, finally: finally)
        if let concurrency { list.concurrency = concurrency }
        if let debounceMs { list.debounceMs = debounceMs }
        return list
    }

    /// `concurrency`（`drop`・`replace`）。読めなければ報告して `nil`。
    private static func parseConcurrency(_ value: JsonValue, location: String, issues: inout [SduiIssue]) -> SduiConcurrency? {
        if let s = value.stringValue, let parsed = SduiConcurrency(rawValue: s) { return parsed }
        issues.append(SduiIssue(.invalidAction, at: location, "concurrency must be 'drop' or 'replace'"))
        return nil
    }

    /// `debounceMs`（0〜600000 の整数）。読めなければ報告して `nil`。
    private static func parseDebounceMs(_ value: JsonValue, location: String, issues: inout [SduiIssue]) -> Int? {
        if let n = value.numberValue, n >= 0, n == n.rounded(), n <= 600_000 { return Int(n) }
        issues.append(SduiIssue(.invalidAction, at: location, "debounceMs must be an integer in 0...600000"))
        return nil
    }

    typealias Located = (action: SduiAction, location: String)

    private func located(_ base: String, steps: [Located], finally: [Located]) -> SduiActionList {
        var list = self
        // スカラー単位で外す。書記素の数は、名前の末尾の前置型の文字（U+0600 など）が続く「.」と 1 つに数えられて合わない（JsonPath と同じ）。
        let prefix = base.unicodeScalars.count
        let relative = { (location: String) in String(String.UnicodeScalarView(location.unicodeScalars.dropFirst(prefix))) }
        list.stepLocations = steps.map { relative($0.location) }
        list.finallyLocations = finally.map { relative($0.location) }
        return list
    }

    private static func parseStepsValue(_ value: JsonValue?, location: String, issues: inout [SduiIssue]) -> [Located] {
        guard let value, value != .null else { return [] }
        if case let .array(items) = value {
            return parseSteps(items, location: location, issues: &issues)
        }
        return parseSteps([value], location: location, issues: &issues, single: true)
    }

    private static func parseSteps(
        _ items: [JsonValue], location: String, issues: inout [SduiIssue], single: Bool = false
    ) -> [Located] {
        var out: [Located] = []
        for (i, item) in items.enumerated() {
            let loc = single ? location : "\(location).\(i)"
            if let action = SduiAction.parse(item, location: loc, issues: &issues) {
                out.append((action, loc))
            }
        }
        return out
    }
}
