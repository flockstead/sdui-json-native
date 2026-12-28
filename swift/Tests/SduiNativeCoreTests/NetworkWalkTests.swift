import Foundation
import XCTest
@_spi(Renderer) @testable import SduiNativeCore

/// 共有の表 `schema/samples/network-walks/walks.json`：通信の途中の操作の組み合わせ。確かめることは表の `description`。
/// Kotlin 側（`NetworkWalkTest`）と同じ道順・同じ判定。
final class NetworkWalkTests: XCTestCase {
    @MainActor
    func testWalksLeaveNothingStuck() async throws {
        let table = try Samples.table("network-walks/walks.json")
        let document = try SduiDocument.parse(XCTUnwrap(table["document"]))
        let keys = try XCTUnwrap(table["keys"]?.objectValue).keys.sorted()
        var walks = [""]
        var all: [String] = []
        // 1 手ごとに Task が進むのを待つので、短いほうの長さまでにする（Kotlin は maxDepth まで）。
        for _ in 0 ..< Int(try XCTUnwrap(table["shortDepth"]?.numberValue)) {
            walks = walks.flatMap { walk in keys.map { walk + $0 } }
            all += walks
        }
        let listed = try XCTUnwrap(table["walks"]?.arrayValue).compactMap(\.stringValue)
        all += listed.filter { !all.contains($0) }
        var problems: [String] = []
        var walked = 0
        for walk in all {
            // 取り消しを聞く Fetcher と、聞かずに後から返事をする Fetcher。待っている返事の数が違うので、片方でだけたどれる道順がある。
            var isWalkable = false
            for stubborn in [false, true] {
                guard let found = await NetworkWalk(document: document, table: table, stubborn: stubborn).walk(walk) else { continue }
                isWalkable = true
                walked += 1
                problems += found.map { "\(walk)\(stubborn ? "（取り消しを聞かない）" : "")：\($0)" }
            }
            if !isWalkable, listed.contains(walk) { problems.append("\(walk)：たどれない道順が表にある") }
            // 壊れた実装で、時間切れまで待つ道順を何百も続けない。
            if problems.count >= 20 { break }
        }
        XCTAssertEqual(problems, [])
        XCTAssertGreaterThan(walked, 100)
    }
}

/// 返事を、テストが決めた順に返す Fetcher。
@MainActor
private final class WalkFetcher: SduiDataFetcher {
    struct Request {
        let id: Int
        let endpoint: String
        let reply: CheckedContinuation<JsonValue, any Error>
    }

    private(set) var waiting: [Request] = []
    private(set) var endpoints: [String] = []
    private let stubborn: Bool

    init(stubborn: Bool) { self.stubborn = stubborn }

    func fetch(_ request: JsonValue) async throws -> JsonValue {
        let id = endpoints.count
        let endpoint = request["endpoint"]?.stringValue ?? ""
        endpoints.append(endpoint)
        return try await withTaskCancellationHandler {
            try await withCheckedThrowingContinuation { continuation in
                if Task.isCancelled, !stubborn { return continuation.resume(throwing: CancellationError()) }
                waiting.append(Request(id: id, endpoint: endpoint, reply: continuation))
            }
        } onCancel: {
            Task { @MainActor in self.cancelled(id) }
        }
    }

    private func cancelled(_ id: Int) {
        guard !stubborn else { return }
        answer(id, .failure(CancellationError()))
    }

    func answer(_ id: Int, _ result: Result<JsonValue, any Error>) {
        guard let index = waiting.firstIndex(where: { $0.id == id }) else { return }
        waiting.remove(at: index).reply.resume(with: result)
    }
}

/// 1 つの道順をたどる画面（描かない）。
@MainActor
private final class NetworkWalk {
    private let document: SduiDocument
    private let table: JsonValue
    private let store: SduiStore
    private let fetcher: WalkFetcher
    private let sources: SduiDataSources
    private let runner: SduiActionRunner
    private var running: Set<Character> = []
    private var shown = false
    private var dataFailed = false
    private var searched = false

    init(document: SduiDocument, table: JsonValue, stubborn: Bool) {
        self.document = document
        self.table = table
        let store = SduiStore(state: document.state)
        let fetcher = WalkFetcher(stubborn: stubborn)
        let sources = SduiDataSources(store: store, sources: document.data, fetcher: fetcher)
        self.store = store
        self.fetcher = fetcher
        self.sources = sources
        runner = SduiActionRunner(
            store: store, actions: document.actions, fetcher: fetcher,
            reload: { await sources.reload($0) }, loadMore: { await sources.loadMore($0) }
        )
    }

    /// 進められる仕事を進める。
    private func settle() async {
        for _ in 0 ..< 40 { await Task.yield() }
    }

    /// 条件が成り立つまで待つ（時間切れなら偽）。
    private func eventually(_ condition: () -> Bool) async -> Bool {
        let deadline = ContinuousClock.now + .seconds(2)
        while !condition() {
            if ContinuousClock.now > deadline { return false }
            try? await Task.sleep(nanoseconds: 1_000_000)
        }
        return true
    }

    private func setting(_ key: Character, _ name: String) -> String? { table["taps"]?[String(key)]?[name]?.stringValue }

    private func flag(_ key: Character) -> Bool {
        setting(key, "flag").map { store.value(at: JsonPath(["state", $0])) == .bool(true) } ?? false
    }

    private func data(_ name: String, _ field: String) -> JsonValue { store.value(at: JsonPath(["data", name, field])) }

    /// 同じボタンの列が走っている間は捨てる（仕様 10 節の `drop`）。
    private func tap(_ key: Character) async {
        guard let name = setting(key, "action"), let action = document.actions[name], running.insert(key).inserted else { return }
        Task {
            _ = await runner.run(action, at: "tap.\(key)")
            running.remove(key)
        }
        await settle()
    }

    private func show(_ value: Bool) async {
        shown = value
        if value { sources.start() } else { sources.stop() }
        await settle()
    }

    private func answer(_ request: WalkFetcher.Request, _ key: Character) async {
        let result: Result<JsonValue, any Error> = switch key {
        case "x": .failure(SduiError("offline"))
        case "u": .failure(SduiError("unauthorized", data: ["status": 401]))
        default: .success(["from": .number(Double(request.id)), "items": [.number(Double(request.id))], "more": true])
        }
        if "xu".contains(key), !request.endpoint.hasPrefix("add") { dataFailed = true }
        fetcher.answer(request.id, result)
        await settle()
    }

    /// 待っている返事を、無くなって列が止まるまで全部返す。
    private func answerAll() async {
        for _ in 0 ..< 100 {
            guard let request = fetcher.waiting.first else { return }
            await answer(request, "o")
        }
    }

    /// 起きられない手なら `false`。
    private func step(_ key: Character, _ problems: inout [String]) async -> Bool {
        switch key {
        case "h":
            guard shown else { return false }
            await show(false)
        case "v":
            guard !shown else { return false }
            await show(true)
        case "o", "x", "u":
            guard let request = fetcher.waiting.first else { return false }
            await answer(request, key)
        case "O":
            guard fetcher.waiting.count > 1, let request = fetcher.waiting.last else { return false }
            await answer(request, key)
        default:
            guard shown, !flag(key) else { return false }
            if key == "S" { searched = true }
            await tap(key)
            if let endpoint = setting(key, "endpoint") {
                let one = await eventually { self.fetcher.waiting.count { $0.endpoint == endpoint } == 1 }
                if !one { problems.append("\(endpoint) の送信が 1 つでない") }
            }
        }
        return true
    }

    /// 見つけた食い違い。たどれない道順なら `nil`。
    func walk(_ walk: String) async -> [String]? {
        var problems: [String] = []
        await show(true)
        var isWalkable = true
        for key in walk {
            isWalkable = await step(key, &problems)
            if !isWalkable { break }
        }
        if isWalkable { await check(&problems) }
        // 残った返事を片付ける（続きを待ったままの列を残さない）。
        sources.close()
        for request in fetcher.waiting { fetcher.answer(request.id, .failure(CancellationError())) }
        await settle()
        return isWalkable ? problems : nil
    }

    private func check(_ problems: inout [String]) async {
        await answerAll()
        for key in dataFailed ? "A" : "ABM" {
            let cleared = await eventually { !self.flag(key) }
            if !cleared { problems.append("\(key) の印が残る") }
        }
        if !shown { await show(true) }
        await answerAll()
        for name in ["items", "hits"] {
            let status = data(name, "status")
            if status == "loading" { problems.append("\(name) が loading のまま") }
            if status == "idle", name == "items" || searched { problems.append("\(name) を読まない") }
        }
        if data("items", "loadingMore") == .bool(true) { problems.append("loadingMore のまま") }
        let last = fetcher.endpoints.lastIndex(of: "items").map { JsonValue.number(Double($0)) }
        if data("items", "status") == "success", !dataFailed, data("items", "value")["from"] != last {
            problems.append("items が最後の取得の返事でない")
        }
        if !flag("A") {
            await tap("A")
            let sent = await eventually { self.fetcher.waiting.contains { $0.endpoint == "add" } }
            if !sent { problems.append("もう一度押しても送信しない") }
        }
    }
}
