import Foundation
import XCTest
@_spi(Renderer) @testable import SduiNativeCore

/// 消えている間（`stop` から次の `start` まで）に `reloadOn` のパスが変わったときの扱い（仕様 11 節）。
final class DataSourceStoppedChangeTests: XCTestCase {
    /// 消えている間に `reloadOn` のパスが変わっていたら、出直したときに取得し直す
    /// （`request` と食い違う前の値を、次の変化か `reload` まで出し続けない）。
    @MainActor
    func testChangeWhileStoppedIsFetchedOnTheNextStart() async throws {
        let store = SduiStore(state: ["q": "りんご"])
        var issues: [SduiIssue] = []
        let table = SduiDataSource.parseTable(
            ["s": ["request": "${state.q}", "reloadOn": ["state.q"]]], location: "data", issues: &issues
        )
        XCTAssertEqual(issues, [])
        let fetcher = CountingFetcher()
        let data = SduiDataSources(store: store, sources: table, fetcher: fetcher)
        let value = JsonPath(["data", "s", "value"])
        data.start()
        let first = await waitUntil { store.value(at: value) == ["echo": "りんご"] }
        XCTAssertTrue(first, "the first load")

        // 上に画面を積んだ・タブを替えた。隠れている間に、続いていたアクション列（navigate の onResult など）が書き換える。
        data.stop()
        try store.set("みかん🍊", at: JsonPath(["state", "q"]))
        data.start()
        defer { data.stop() }

        _ = await waitUntil { store.value(at: value) == ["echo": "みかん🍊"] }
        XCTAssertEqual(store.value(at: value), ["echo": "みかん🍊"], "request is now \(store.value(at: JsonPath(["state", "q"])))")
        XCTAssertEqual(fetcher.count, 2)
    }
}
