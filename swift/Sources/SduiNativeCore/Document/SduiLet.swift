/// ノードの `let`（式に付けた名前。仕様 1.1 節「式に名前を付ける」）。Kotlin の `SduiLet` と同じ。
///
/// 値はノードの外側のスコープで評価し、そのノードの `props`・イベントと子孫から `let.<名前>` で読む。並べた名前どうしも
/// 読める（読まれる方から先に評価する。``SduiLetNames``）。自分と同じ名前は、外側の値を読む。
enum SduiLet {
    /// 一時スコープの名前。
    static let scope = "let"

    /// `let` を読む。オブジェクトでなければ報告して `nil`、式の名前として書けない名前（`[A-Za-z_][A-Za-z0-9_]*` でないもの）は
    /// 報告して除く。残りが無ければ `nil`。式の構文の報告は `collected` に足す。
    static func parse(_ value: JsonValue?, location: String, issues: inout [SduiIssue], collected: inout [SduiIssue]) -> SduiLetNames? {
        guard let value, !value.isNull else { return nil }
        guard case let .object(fields) = value else {
            issues.append(SduiIssue(.invalidNode, at: location, "let must be an object"))
            return nil
        }
        var named: [String: JsonValue] = [:]
        for name in fields.keys.sorted(by: JsonValue.utf16Less) {
            if isName(name) {
                named[name] = fields[name]
            } else {
                issues.append(SduiIssue(.invalidNode, at: "\(location).\(name)", "a name in let must be letters, digits and '_', and not start with a digit"))
            }
        }
        guard !named.isEmpty else { return nil }
        let names = SduiLetNames(binding: SduiNode.compileCollecting(.object(named), location: location, into: &collected), location: location)
        for name in names.stuck { issues.append(SduiIssue(.invalidNode, at: "\(location).\(name)", "names in let read each other")) }
        return names
    }

    private static func isName(_ name: String) -> Bool {
        let bytes = Array(name.utf8)
        guard let first = bytes.first, !(0x30...0x39).contains(first) else { return false }
        return bytes.allSatisfy { $0 == 0x5F || (0x30...0x39).contains($0) || (0x41...0x5A).contains($0) || (0x61...0x7A).contains($0) }
    }

    /// 外側の一時スコープ `locals` に、`scope`（`locals` を含む）で評価した `let` を足したもの。同じ名前は内側が優先する。
    ///
    /// 読まれる名前から先に評価する。輪になった名前と、それを読む名前（``SduiLetNames/stuck``）は、互いの値を `null` として最後に評価する。
    /// `let` を読む値（並べた名前・自分と同じ名前や外側の名前）は、つなぐ・重ねると深さも大きさも際限なく増えるので、1 つずつと合計を ``SduiStateLimits`` で止める（超えたら `null` にして報告する）。
    static func adding(
        _ names: SduiLetNames, to locals: [String: JsonValue], in scope: SduiScope, report: SduiIssueReporter?
    ) -> [String: JsonValue] {
        let outer = locals[Self.scope]?.objectValue ?? [:]
        var all = outer
        if case let .object(fields) = names.binding {
            var settled: [String: JsonValue] = [:]
            var total = SduiStateLimits.Total()
            func evaluate(_ name: String) -> JsonValue {
                guard let field = fields[name] else { return .null }
                guard names.bounded.contains(name) else { return field.evaluate(in: scope, report: report) }
                var inside = scope
                if let reads = names.reads[name] {
                    var seen: [String: JsonValue] = [:]
                    for key in reads {
                        if key != name, fields.exactValue(forKey: key) != nil {
                            seen[key] = settled[key] ?? .null
                        } else if let value = outer.exactValue(forKey: key) {
                            seen[key] = value
                        }
                    }
                    inside = scope.adding([Self.scope: .object(seen)])
                }
                let value = field.evaluate(in: inside, report: report)
                guard let exceeded = total.add(value) else { return value }
                report?(SduiIssue(.evaluationStepLimit, at: "\(names.location).\(name)", "let: the value has \(exceeded)"))
                return .null
            }
            for name in names.order { settled[name] = evaluate(name) }
            let last = names.stuck.map { ($0, evaluate($0)) }
            all.merge(settled) { _, new in new }
            for (name, value) in last { all[name] = value }
        } else {
            all.merge(names.binding.evaluate(in: scope, report: report).objectValue ?? [:]) { _, new in new }
        }
        var out = locals
        out[Self.scope] = .object(all)
        return out
    }

    /// 列・取得を始めるときに評価し直す一時スコープ（``SduiNode/currentLocals(_:base:outside:)``）。
    static let refreshed: Set<String> = ["args", scope]

    /// 付けた名前（並べた順は UTF-16 の順）。値が全部定数なら、`binding` ごと定数になっている。
    static func names(of binding: SduiBinding) -> [String] {
        let names: [String] = switch binding {
        case let .object(fields): Array(fields.keys)
        case let .constant(value): Array((value.objectValue ?? [:]).keys)
        default: []
        }
        return names.sorted(by: JsonValue.utf16Less)
    }
}

/// ノードの `let`。`binding` は名前 → 値、`location` は `let` の場所。
struct SduiLetNames: Sendable, Hashable {
    let binding: SduiBinding
    let location: String
    /// 並べた名前を読む値の、読む `let` の名前（自分と外側の名前を含む。並べた名前を読まない値は入れない）。
    let reads: [String: [String]]
    /// 評価する順。
    let order: [String]
    /// 互いに読み合っていて順が決まらない名前と、それを読む名前（UTF-16 の順）。
    let stuck: [String]
    /// `let` を何か 1 つでも読む値の名前（大きさの上限を付ける）。
    let bounded: Set<String>

    /// 並べた名前どうしの読み方を調べる。名前を式に直に書いた読み方（`let.a`・`let['a']`）だけを数える。`let` を丸ごと読む値・
    /// 式で引く値（`let[state.k]`）は、並べた名前を見ない。自分と同じ名前は外側の値なので、待たない。
    init(binding: SduiBinding, location: String) {
        self.binding = binding
        self.location = location
        guard case let .object(fields) = binding else {
            (reads, order, stuck, bounded) = ([:], [], [], [])
            return
        }
        var reads: [String: [String]] = [:]
        var left: [String: Int] = [:]
        var readers: [String: [String]] = [:]
        var bounded: Set<String> = []
        let names = fields.keys.sorted(by: JsonValue.utf16Less)
        for name in names {
            guard let field = fields[name] else { continue }
            let found = SduiStateReads.of(field, SduiLet.scope)
            if !found.isEmpty { bounded.insert(name) }
            let keys = found.keys
            // 名前は ASCII だけなので、正規等価な別の文字（U+212A と K など）を同じにしない引き方をする。
            let beside = keys.filter { $0 != name && fields.exactValue(forKey: $0) != nil }
            if beside.isEmpty { continue }
            reads[name] = keys
            left[name] = beside.count
            for key in beside { readers[key, default: []].append(name) }
        }
        var order = names.filter { reads[$0] == nil }
        var next = 0
        while next < order.count {
            for reader in readers[order[next]] ?? [] {
                let rest = (left[reader] ?? 0) - 1
                left[reader] = rest
                if rest == 0 { order.append(reader) }
            }
            next += 1
        }
        let settled = Set(order)
        self.reads = reads
        self.order = order
        self.bounded = bounded
        stuck = names.filter { !settled.contains($0) }
    }

    /// 読み方は `binding` から決まるので、比べるのは `binding` と場所だけ。
    static func == (a: SduiLetNames, b: SduiLetNames) -> Bool { a.location == b.location && a.binding == b.binding }

    func hash(into hasher: inout Hasher) {
        hasher.combine(location)
        hasher.combine(binding)
    }
}
