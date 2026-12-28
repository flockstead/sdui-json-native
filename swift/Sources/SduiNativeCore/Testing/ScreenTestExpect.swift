import Foundation

/// 手順の `expect` を確かめる。渡った `calls`・`requests` は、前の `expect` が比べ終えた続きから比べる。
/// 指したノードは `context` が引き、足りないものは確かめの種類ごとの失敗にする。Kotlin の `ScreenTestExpect` と同じ。
@MainActor
final class ScreenTestExpect {
    private let context: ScreenTestContext
    private let calls: CallRecorder
    private let requests: RequestSink
    /// 前の `actions`・`requests` の確かめまでに比べ終えた数。
    private var seenCalls = 0
    private var seenRequests = 0

    init(_ context: ScreenTestContext, calls: CallRecorder, requests: RequestSink) {
        self.context = context
        self.calls = calls
        self.requests = requests
    }

    /// `expect` を state → visible → hidden → enabled → disabled → text → props → actions → requests → issues の順に確かめる。
    func check(_ expect: [String: JsonValue], fail: ScreenTestFail) {
        for key in utf16Sorted(expect.keys) where !Self.keys.contains(where: { sameText($0, key) }) {
            fail(.step, "", "expect に知らないキー \(key)")
        }
        let scope = context.scope()
        if let want = expect.exactValue(forKey: "state") { checkState(want, fail: fail) }
        for check in [SduiScreenTestFailure.Check.visible, .hidden] { checkShown(expect, check, in: scope, fail: fail) }
        for check in [SduiScreenTestFailure.Check.enabled, .disabled] { checkEnabled(expect, check, in: scope, fail: fail) }
        if let texts = expect.exactValue(forKey: "text") { checkText(texts, in: scope, fail: fail) }
        if let props = expect.exactValue(forKey: "props") { checkProps(props, in: scope, fail: fail) }
        if let want = expect.exactValue(forKey: "actions") {
            seenCalls = checkRecorded(want, .actions, "アクション", all: calls.items, seen: seenCalls, fail: fail)
        }
        if let want = expect.exactValue(forKey: "requests") {
            seenRequests = checkRecorded(want, .requests, "取得", all: requests.items, seen: seenRequests, fail: fail)
        }
        if let want = expect.exactValue(forKey: "issues") { checkIssues(want, fail: fail) }
    }

    private func checkState(_ want: JsonValue, fail: ScreenTestFail) {
        guard case .object = want else { return fail(.step, "", "expect.state はオブジェクトで書く") }
        compare(want, context.store.value(at: JsonPath([SduiStore.stateScope])), path: "state") { fail(.state, $0, $1) }
    }

    private func checkShown(_ expect: [String: JsonValue], _ check: SduiScreenTestFailure.Check, in scope: SduiScope, fail: ScreenTestFail) {
        for id in expectedIds(expect, check, fail: fail) {
            guard let target = context.lookup(id, check: check, fail: fail) else { continue }
            let shown = switch target {
            case let .node(found, indices): found.locals(in: scope, indices: indices) != nil
            case let .bar(bar): bar.shown
            }
            if check == .visible && !shown { fail(check, id, "\(id) が出ていない") }
            if check == .hidden && shown { fail(check, id, "\(id) が出ている") }
        }
    }

    private func checkEnabled(_ expect: [String: JsonValue], _ check: SduiScreenTestFailure.Check, in scope: SduiScope, fail: ScreenTestFail) {
        for id in expectedIds(expect, check, fail: fail) {
            guard let target = context.lookup(id, check: check, fail: fail) else { continue }
            // バーのボタン・検索欄は disabled を持たない。出ていないノードも props を評価して見る（text と同じ）。
            var disabled = false
            if case let .node(found, indices) = target {
                guard let props = props(of: found, indices, id: id, check, in: scope, fail: fail) else { continue }
                disabled = props.exactValue(forKey: "disabled") == .bool(true)
            }
            if check == .enabled && disabled { fail(check, id, "\(id) は disabled") }
            if check == .disabled && !disabled { fail(check, id, "\(id) は disabled でない") }
        }
    }

    private func checkText(_ value: JsonValue, in scope: SduiScope, fail: ScreenTestFail) {
        guard let map = value.objectValue else { return fail(.step, "", "expect.text は id → 文字 のオブジェクトで書く") }
        for id in utf16Sorted(map.keys) {
            guard let target = context.lookup(id, check: .text, fail: fail), let want = map.exactValue(forKey: id) else { continue }
            var actual: JsonValue
            switch target {
            case let .node(found, indices):
                guard let props = props(of: found, indices, id: id, .text, in: scope, fail: fail) else { continue }
                actual = screenTestText(type: found.node.type, props: props)
            case let .bar(bar):
                // バーのボタンは文字（label）、検索欄は入っている文字（bind の値）。
                actual = bar.label?.evaluate(in: scope, report: nil) ?? bar.bind.map { context.store.value(at: $0) } ?? .null
            }
            // 描くときと同じく、数値・bool は `${}` の埋め込みと同じ文字にして比べる（`"${state.qty}"` は `"1"` と出る）。
            switch actual {
            case .number, .bool: actual = .string(SduiTemplate.embed(actual))
            default: break
            }
            if !actual.strictlyEquals(want) { fail(.text, id, "\(id) の文字は \(want.canonicalJSON) のはずが \(actual.canonicalJSON)") }
        }
    }

    /// text と同じく、出ていないノードも評価して比べる。値は評価したまま（文字にしない）で部分一致。
    private func checkProps(_ value: JsonValue, in scope: SduiScope, fail: ScreenTestFail) {
        guard let map = value.objectValue, !map.values.contains(where: { $0.objectValue == nil }) else {
            return fail(.step, "", "expect.props は id → props のオブジェクトで書く")
        }
        for id in utf16Sorted(map.keys) {
            guard let target = context.lookup(id, check: .props, fail: fail), let want = map.exactValue(forKey: id) else { continue }
            guard case let .node(found, indices) = target else {
                fail(.props, id, "\(id) はナビゲーションのバーのボタン・検索欄で、props を比べられない（text で確かめる）")
                continue
            }
            guard let props = props(of: found, indices, id: id, .props, in: scope, fail: fail) else { continue }
            compare(want, .object(props), path: id) { fail(.props, $0, $1) }
        }
    }

    /// 記録 `all` の `seen` 個より後を、書いてある並びと比べる。比べ終えた数を返す（読めない書き方なら比べず `seen` のまま）。
    private func checkRecorded(
        _ value: JsonValue, _ check: SduiScreenTestFailure.Check, _ what: String, all: [JsonValue], seen: Int, fail: ScreenTestFail
    ) -> Int {
        guard let want = value.arrayValue else {
            fail(.step, "", "expect.\(check.rawValue) は配列で書く")
            return seen
        }
        let got = Array(all.dropFirst(seen))
        if want.count != got.count || want.indices.contains(where: { !contains(got[$0], want[$0]) }) {
            fail(check, "", "\(what)は \(JsonValue.array(want).canonicalJSON) のはずが \(JsonValue.array(got).canonicalJSON)")
        }
        return all.count
    }

    private func checkIssues(_ value: JsonValue, fail: ScreenTestFail) {
        guard let written = value.arrayValue?.map(\.stringValue), !written.contains(where: { $0 == nil }) else {
            return fail(.step, "", "expect.issues は報告の種類の配列で書く")
        }
        let want = written.compactMap { $0 }
        let got = context.issues.items.map(\.code.rawValue)
        if !want.elementsEqual(got, by: sameText) { fail(.issues, "", "報告は \(want) のはずが \(got)") }
    }

    /// `expect.<visible・hidden・enabled・disabled>` の id。書いていなければ空、id の配列でなければ報告して空。
    private func expectedIds(_ expect: [String: JsonValue], _ check: SduiScreenTestFailure.Check, fail: ScreenTestFail) -> [String] {
        guard let written = expect.exactValue(forKey: check.rawValue) else { return [] }
        let ids = written.arrayValue?.map(\.stringValue)
        if let ids, !ids.contains(where: { $0 == nil }) { return ids.compactMap { $0 } }
        fail(.step, "", "expect.\(check.rawValue) は id の配列で書く")
        return []
    }

    /// 出ていなくても評価した props。項目が無ければ `check` の失敗にして `nil`。
    private func props(
        of found: ScreenTestFoundNode, _ indices: [Int], id: String, _ check: SduiScreenTestFailure.Check, in scope: SduiScope, fail: ScreenTestFail
    ) -> [String: JsonValue]? {
        let props = found.props(in: scope, indices: indices)
        if props == nil { fail(check, id, "\(id) の項目が無い") }
        return props
    }

    /// `want` のキーが `actual` にすべてあり同じか（オブジェクトは入れ子まで部分一致、無いキーは `null`、ほかは同じ値）。キーは UTF-16 の順に見る。
    private func compare(_ want: JsonValue, _ actual: JsonValue, path: String, fail: (String, String) -> Void) {
        if case let .object(w) = want, case let .object(a) = actual {
            for key in utf16Sorted(w.keys) {
                guard let value = w.exactValue(forKey: key) else { continue }
                compare(value, a.exactValue(forKey: key) ?? .null, path: "\(path).\(key)", fail: fail)
            }
        } else if !actual.strictlyEquals(want) {
            fail(path, "\(path) は \(want.canonicalJSON) のはずが \(actual.canonicalJSON)")
        }
    }

    private func contains(_ actual: JsonValue, _ want: JsonValue) -> Bool {
        if case let .object(w) = want, case let .object(a) = actual {
            return w.allSatisfy { key, value in contains(a.exactValue(forKey: key) ?? .null, value) }
        }
        return actual.strictlyEquals(want)
    }

    private static let keys = ["state", "visible", "hidden", "enabled", "disabled", "text", "props", "actions", "requests", "issues"]
}
