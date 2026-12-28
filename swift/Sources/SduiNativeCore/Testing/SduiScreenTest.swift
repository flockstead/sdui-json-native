import Foundation

/// 画面ドキュメントを描かずに、コアの Store・アクションの実行・式の評価だけで「操作 → 状態・アクション・表示」を確かめる
/// （仕様 `docs/spec/screen-tests.md`）。Kotlin の `SduiScreenTest` と同じ書式・同じ判定。
///
/// アプリのハンドラ・取得は、テストの `given` に書いた返事を返す偽物に置き換える（ネットワークに出ない）。
@MainActor
public enum SduiScreenTest {
    /// テスト（`{name?, given?, steps}`）を 1 つ実行します。
    ///
    /// - Parameters:
    ///   - functions: アプリが登録した式の関数。
    ///   - strings: `t(key, 値…)` が引く文言の表。
    public static func run(
        _ document: SduiDocument,
        test: JsonValue,
        functions: SduiFunctions = SduiFunctions(),
        strings: SduiStrings = SduiStrings()
    ) async -> SduiScreenTestResult {
        guard let fields = test.objectValue else {
            return SduiScreenTestResult(name: nil, failures: [SduiScreenTestFailure(step: -1, check: .step, target: "", message: "テストはオブジェクトで書く")])
        }
        let name = fields.exactValue(forKey: "name")?.stringValue
        var failures: [SduiScreenTestFailure] = []
        func givenError(_ message: String) {
            failures.append(SduiScreenTestFailure(step: -1, check: .step, target: "", message: message))
        }
        let given = readGiven(fields.exactValue(forKey: "given"), error: givenError)
        let steps = fields.exactValue(forKey: "steps")?.arrayValue
        if steps == nil { givenError("steps が無い（配列で書く）") }
        for key in utf16Sorted(fields.keys) where !testKeys.contains(where: { sameText($0, key) }) { givenError("知らないキー \(key)") }
        guard failures.isEmpty, let given, let steps else { return SduiScreenTestResult(name: name, failures: failures) }

        let store = SduiStore(state: mergeGivenState(document.state, given.state), env: given.env)
        // 画面の data は読み込む前の値（status: idle）から始め、given.data で上書きする（描いたときに出る値と同じ）。
        for (source, declared) in document.data { store.setData(SduiDataSourceState(declared).published, for: source) }
        for (source, value) in given.data { store.setData(value, for: source) }
        let issues = IssueSink()
        let calls = CallRecorder()
        let requests = RequestSink()
        let recording = RecordingHandler(calls: calls, responses: given.actions)
        let reach = ScreenTestDataReach()
        reach.add(store.value(at: JsonPath([SduiStore.dataScope])).objectValue?.keys.map { $0 } ?? [])
        let runner = SduiActionRunner(
            store: store,
            actions: document.actions,
            handler: recording,
            fetcher: QueueFetcher(given.fetch, requests: requests),
            functions: functions,
            report: { issues.append($0) },
            strings: strings,
            // reload・loadMore は取得をせず、アプリに渡ったアクションと同じく actions に記録する。Kotlin と同じ。
            reload: { source in recording.dataAction("reload", source: source) },
            loadMore: { source in recording.dataAction("loadMore", source: source) },
            // setData は通信をしないので、画面と同じく値を替える（仕様 11.5 節）。見えない名前は、画面と同じく書かずに報告する。
            setData: { source, value in
                guard reach.sees(source) else { return .notHandled }
                store.setData(SduiDataSourceState.written(value, over: store.value(at: JsonPath([SduiStore.dataScope, source]))), for: source)
                return .handled(value)
            }
        )
        let context = ScreenTestContext(
            store: store, runner: runner, nodes: ScreenTestNodeIndex(document.body, navigation: document.navigation), functions: functions, strings: strings, issues: issues, reach: reach
        )
        let expect = ScreenTestExpect(context, calls: calls, requests: requests)
        for (index, step) in steps.enumerated() {
            func fail(_ check: SduiScreenTestFailure.Check, _ target: String, _ message: String) {
                failures.append(SduiScreenTestFailure(step: index, check: check, target: target, message: message))
            }
            guard let stepFields = step.objectValue else {
                fail(.step, "", "手順は \(stepKinds.joined(separator: "・")) のどれか 1 つのキーのオブジェクトで書く")
                continue
            }
            let kinds = stepKinds.filter { kind in stepFields.keys.contains { sameText($0, kind) } }
            guard stepFields.count == 1, kinds.count == 1, let value = stepFields.exactValue(forKey: kinds[0]) else {
                fail(.step, "", "手順は \(stepKinds.joined(separator: "・")) のどれか 1 つのキーのオブジェクトで書く")
                continue
            }
            if kinds[0] != "expect" {
                await context.perform(kinds[0], value, fail: fail)
            } else if let fields = value.objectValue {
                expect.check(fields, fail: fail)
            } else {
                fail(.step, "", "expect はオブジェクトで書く")
            }
            // 開いた画面が返した結果（given.actions の navigate の handled）で、手順の後に onResult を走らせる。Kotlin と同じ。
            reach.path = []
            var delivered = 0
            while !calls.results.isEmpty {
                let (onResult, result) = calls.results.removeFirst()
                delivered += 1
                if delivered > maxResultsPerStep {
                    calls.results.removeAll()
                    fail(.step, "", "onResult の中の navigate が続き、1 つの手順で \(maxResultsPerStep) 回を超えた")
                    break
                }
                await runner.run(onResult, at: resultLocation, locals: ["result": result])
            }
        }
        return SduiScreenTestResult(name: name, failures: failures)
    }

    /// `given` の中身。
    private struct Given {
        var state: [String: JsonValue] = [:]
        var data: [String: JsonValue] = [:]
        var env: JsonValue = .object([:])
        var actions: [String: JsonValue] = [:]
        var fetch: [JsonValue] = []
    }

    private static func readGiven(_ value: JsonValue?, error: (String) -> Void) -> Given? {
        guard let value else { return Given() }
        guard let fields = value.objectValue else {
            error("given はオブジェクトで書く")
            return nil
        }
        var ok = true
        for key in utf16Sorted(fields.keys) where !givenKeys.contains(where: { sameText($0, key) }) {
            error("given に知らないキー \(key)")
            ok = false
        }
        func object(_ key: String) -> [String: JsonValue] {
            guard let v = fields.exactValue(forKey: key) else { return [:] }
            guard let o = v.objectValue else {
                error("given.\(key) はオブジェクトで書く")
                ok = false
                return [:]
            }
            return o
        }
        var given = Given()
        given.state = object("state")
        given.data = object("data")
        given.env = .object(object("env"))
        given.actions = object("actions")
        if let fetch = fields.exactValue(forKey: "fetch") {
            if let list = fetch.arrayValue {
                given.fetch = list
            } else {
                error("given.fetch は配列で書く")
                ok = false
            }
        }
        return ok ? given : nil
    }

    private static let testKeys = ["name", "given", "steps"]

    /// 1 つの手順の後に走らせる onResult の数の上限（onResult の中の navigate が結果を返し続けても止まる）。
    private static let maxResultsPerStep = 16

    /// onResult の報告の場所（描画の SduiView と同じ）。
    private static let resultLocation = "onResult"
    private static let givenKeys = ["state", "data", "env", "actions", "fetch"]
    private static let stepKinds = ["tap", "event", "input", "swipe", "menu", "swipeAction", "reorder", "data", "env", "expect"]
}
