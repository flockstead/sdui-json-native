import XCTest
@_spi(Renderer) @testable import SduiNativeCore

/// `schema/samples/events/unfinished.json`・`unfinished-walks.json` の 1 行を、本物のランナーで進める（手の書き方は unfinished.json の説明）。
@MainActor
final class ChainWalk {
    private struct Port: SduiDataFetcher, SduiActionHandler {
        let walk: ChainWalk
        let run: Int

        func fetch(_ request: JsonValue) async throws -> JsonValue {
            let ok = switch request["path"]?.stringValue {
            // 取り消したとき、wait には apply がすぐ返事をし、slow は finish まで返さない。
            case "wait", "slow": await walk.wait(run)
            case "fail": false
            default: true
            }
            if !ok { throw SduiError("失敗") }
            return .null
        }

        func handle(_ action: SduiAction) async -> SduiActionResult {
            guard case .alert = action else { return .failed(SduiError("失敗")) }
            _ = await walk.wait(run)
            return .notHandled
        }
    }

    private let name: String
    private let store: SduiStore
    private let activity = SduiChainActivity()
    private var actions: [String: SduiActionList] = [:]
    private var issues: [SduiIssue] = []
    private var tasks: [Int: Task<Void, Never>] = [:]
    /// 返事を待っている列（真を返せば成功）。
    private var pending: [Int: CheckedContinuation<Bool, Never>] = [:]
    /// 終わった（取り消しで止まったものを含む）列。
    private var ended: Set<Int> = []
    private var index = 0

    init(name: String, state: JsonValue, actions: [String: JsonValue]) {
        self.name = name
        store = SduiStore(state: state)
        for (key, list) in actions { self.actions[key] = SduiActionList.parse(list, location: "actions.\(key)", issues: &issues) }
    }

    var live: JsonValue { store.value(at: JsonPath(["state"])) ?? .null }
    var saved: JsonValue { activity.settled(live) }

    func apply(_ step: JsonValue) async throws {
        let at = "\(name) step \(index)"
        func run(_ key: String) -> Int? { step[key]?.numberValue.map { Int($0) } }
        if let list = step["run"] {
            start(index, list)
            try await settle(index, at)
        } else if let cancel = run("cancel") {
            tasks[cancel]?.cancel()
            if step["late"]?.boolValue == true {
                XCTAssertNotNil(pending[cancel], at)
            } else {
                pending.removeValue(forKey: cancel)?.resume(returning: false)
                try await settle(cancel, at)
                XCTAssertTrue(ended.contains(cancel), at)
            }
        } else if let answer = run("answer") {
            try XCTUnwrap(pending.removeValue(forKey: answer), at).resume(returning: try XCTUnwrap(step["ok"]?.boolValue, at))
            try await settle(answer, at)
        } else if let finish = run("finish") {
            try XCTUnwrap(pending.removeValue(forKey: finish), at).resume(returning: true)
            try await settle(finish, at)
            XCTAssertTrue(ended.contains(finish), at)
        } else {
            let path = JsonPath(["state"] + (try XCTUnwrap(step["input"]?.stringValue, at)).split(separator: ".").map(String.init))
            try store.set(try XCTUnwrap(step["value"], at), at: path)
            activity.record("input", path: path)
        }
        XCTAssertEqual(issues, [], at)
        index += 1
    }

    func close() {
        for task in tasks.values { task.cancel() }
        for pending in pending.values { pending.resume(returning: false) }
        pending = [:]
    }

    private func start(_ run: Int, _ list: JsonValue) {
        let list = SduiActionList.parse(list, location: "run\(run)", issues: &issues)
        let port = Port(walk: self, run: run)
        let runner = SduiActionRunner(store: store, actions: actions, handler: port, fetcher: port, report: { [weak self] issue in
            MainActor.assumeIsolated { self?.issues.append(issue) }
        })
        let writer = SduiChainActivity.Writer(activity: activity, chain: "run\(run)")
        tasks[run] = Task {
            _ = await SduiChainActivity.$writer.withValue(writer) { await runner.run(list, at: "run\(run)") }
            ended.insert(run)
        }
    }

    private func wait(_ run: Int) async -> Bool {
        await withCheckedContinuation { pending[run] = $0 }
    }

    /// 列が次に待つ所か、終わりまで進むのを待つ。
    private func settle(_ run: Int, _ at: String) async throws {
        let limit = ContinuousClock.now + .seconds(5)
        while pending[run] == nil, !ended.contains(run) {
            guard ContinuousClock.now < limit else { return XCTFail("\(at): the chain did not stop") }
            await Task.yield()
        }
    }
}
