import Foundation
import XCTest
@_spi(Renderer) @testable import SduiNativeCore

/// 取得ごとの返事を手で返す Fetcher。
private final class HeldFetcher: SduiDataFetcher, @unchecked Sendable {
    private let lock = NSLock()
    private var received: [JsonValue] = []
    private var replies: [Int: JsonValue] = [:]
    var requests: [JsonValue] { lock.withLock { received } }

    func reply(_ index: Int, _ value: JsonValue) { lock.withLock { replies[index] = value } }

    func fetch(_ request: JsonValue) async throws -> JsonValue {
        let index = lock.withLock { () -> Int in
            received.append(request)
            return received.count - 1
        }
        while true {
            if let value = lock.withLock({ replies[index] }) { return value }
            try await Task.sleep(nanoseconds: 1_000_000)
        }
    }
}

/// `SduiDataSources.write`（`setData`。仕様 11.5 節）の配管。状態の移り変わりそのものは `schema/samples/data/state.json`・`paging.json`。
/// Kotlin 側（`DataSourceWriteTest`）と同じ流れを確かめる。
final class DataSourceWriteTests: XCTestCase {
    @MainActor
    private func sources(_ fetcher: any SduiDataFetcher, store: SduiStore, _ source: JsonValue) -> SduiDataSources {
        var issues: [SduiIssue] = []
        let table = SduiDataSource.parseTable(source, location: "data", issues: &issues)
        XCTAssertEqual(issues, [])
        return SduiDataSources(store: store, sources: table, fetcher: fetcher)
    }

    @MainActor
    private func entry(_ store: SduiStore, _ key: String) -> JsonValue {
        store.value(at: JsonPath(["data", "s", key]))
    }

    /// 値を替えて成功にする。知らない名前は書かない。閉じた後は失敗。
    @MainActor
    func testWriteReplacesTheValue() async {
        let store = SduiStore()
        let data = sources(HeldFetcher(), store: store, ["s": ["request": 1, "load": "manual"]])
        let value: JsonValue = ["name": "か\u{3099}❤️"]
        XCTAssertEqual(data.write(value, to: "s"), .handled(value))
        XCTAssertEqual(entry(store, "value"), value)
        XCTAssertEqual(entry(store, "status"), "success")
        XCTAssertEqual(data.write(value, to: "missing"), .notHandled)
        XCTAssertEqual(store.value(at: JsonPath(["data", "missing"])), .null)
        data.close()
        XCTAssertEqual(data.write(.null, to: "s"), .failed(SduiError("stopped")))
        XCTAssertEqual(entry(store, "value"), value)
    }

    /// 取得中に書くと取り直す。取り直しの `request` は書いた値を読み、待っている `reload` は取り直した結果で返る。
    @MainActor
    func testWriteWhileLoadingFetchesAgainWithTheWrittenValue() async {
        let store = SduiStore()
        let fetcher = HeldFetcher()
        let data = sources(fetcher, store: store, ["s": ["request": ["seen": "${data.s.value}"], "load": "manual", "initial": 0]])
        let reload = Task { @MainActor in await data.reload("s") }
        await waitUntil("the first fetch") { fetcher.requests.count == 1 }
        _ = data.write(5, to: "s")
        XCTAssertEqual(entry(store, "value"), 5)
        await waitUntil("the second fetch") { fetcher.requests.count == 2 }
        XCTAssertEqual(fetcher.requests, [["seen": 0], ["seen": 5]])
        XCTAssertEqual(data.waitingCount, 1)
        fetcher.reply(1, 6)
        let result = await withTimeout { await reload.value }
        XCTAssertEqual(result, .handled(6))
        XCTAssertEqual(entry(store, "value"), 6)
        data.stop()
    }

    /// 続きのページを取得中に書いても取得は続き、届いたら書いた値の後ろに足す。待っている `loadMore` は足した値で返る。
    @MainActor
    func testWriteWhileLoadingMoreKeepsThePage() async {
        let store = SduiStore()
        let fetcher = HeldFetcher()
        let data = sources(
            fetcher, store: store,
            ["s": ["request": ["after": "${page.cursor}"], "paging": ["items": "items", "cursor": "next"]]]
        )
        data.start()
        await waitUntil("the first fetch") { fetcher.requests.count == 1 }
        fetcher.reply(0, ["items": [1], "next": "c2"])
        await waitUntil("the first page") { self.entry(store, "status") == "success" }
        let more = Task { @MainActor in await data.loadMore("s") }
        await waitUntil("the next page") { fetcher.requests.count == 2 }
        let written: JsonValue = ["items": [7], "next": "c9"]
        _ = data.write(written, to: "s")
        XCTAssertEqual(entry(store, "value"), written)
        XCTAssertEqual(data.waitingCount, 1)
        fetcher.reply(1, ["items": [2], "next": .null])
        let merged: JsonValue = ["items": [7, 2], "next": .null]
        let result = await withTimeout { await more.value }
        XCTAssertEqual(result, .handled(merged))
        XCTAssertEqual(entry(store, "value"), merged)
        XCTAssertEqual(data.waitingCount, 0)
        data.stop()
    }
}
