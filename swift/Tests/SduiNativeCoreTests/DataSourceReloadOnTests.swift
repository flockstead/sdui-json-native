import Foundation
import XCTest
@_spi(Renderer) @testable import SduiNativeCore

/// `schema/samples/reload-on/table.json`：1 つのアクション列の中の途中の値で `reloadOn` が取得し直さない（仕様 11 節）。
/// Kotlin 側（`DataSourceReloadOnTest`）と同じ表。
final class DataSourceReloadOnTests: XCTestCase {
    @MainActor
    func testReloadOnTable() async throws {
        let cases = try Samples.rows("reload-on/table.json")
        for c in cases { try await run(c) }
    }

    @MainActor
    private func run(_ c: JsonValue) async throws {
        let name = c["name"]?.stringValue ?? "?"
        var issues: [SduiIssue] = []
        let table = SduiDataSource.parseTable(["s": try XCTUnwrap(c["source"], name)], location: "data", issues: &issues)
        XCTAssertEqual(issues, [], name)
        let store = SduiStore(state: try XCTUnwrap(c["state"], name))
        let fetcher = RequestLogFetcher()
        let data = SduiDataSources(store: store, sources: table, fetcher: fetcher)
        defer { data.stop() }
        data.start()
        var expected = try XCTUnwrap(c["requests"]?.arrayValue, name)
        await expect(expected, fetcher, store, "\(name): start")
        for (i, step) in (c["steps"]?.arrayValue ?? []).enumerated() {
            fetcher.failing = step["fail"] == true
            for write in try XCTUnwrap(step["set"]?.arrayValue, name) {
                let path = try XCTUnwrap(write.arrayValue?.first?.stringValue.flatMap { JsonPath(parsing: $0) }, name)
                try store.set(XCTUnwrap(write.arrayValue?.last, name), at: path)
            }
            switch step["then"]?.stringValue {
            case "stop": data.stop()
            case "start": data.start()
            case "reload": _ = await data.reload("s")
            case "write": _ = data.write("written", to: "s")
            default: break
            }
            expected += try XCTUnwrap(step["requests"]?.arrayValue, name)
            await expect(expected, fetcher, store, "\(name): step \(i)")
        }
    }

    /// 取得が `expected` の数だけ始まって終わるのを（時間切れ付きで）待ち、少し置いて余計な取得が無いことを見る。
    @MainActor
    private func expect(_ expected: [JsonValue], _ fetcher: RequestLogFetcher, _ store: SduiStore, _ label: String) async {
        let status = JsonPath(["data", "s", "status"])
        for _ in 0 ..< 2_000 where fetcher.requests.count < expected.count || store.value(at: status) != (fetcher.failing ? "error" : "success") {
            try? await Task.sleep(nanoseconds: 1_000_000)
        }
        try? await Task.sleep(nanoseconds: 30_000_000)
        XCTAssertEqual(fetcher.requests, expected, label)
    }
}

/// 受け取った `request` を順に覚え、そのまま返す Fetcher。
private final class RequestLogFetcher: SduiDataFetcher, @unchecked Sendable {
    private let lock = NSLock()
    private var received: [JsonValue] = []
    private var fails = false
    var requests: [JsonValue] { lock.withLock { received } }
    var failing: Bool {
        get { lock.withLock { fails } }
        set { lock.withLock { fails = newValue } }
    }

    func fetch(_ request: JsonValue) async throws -> JsonValue {
        lock.withLock { received.append(request) }
        if failing { throw SduiError("offline") }
        return request
    }
}
