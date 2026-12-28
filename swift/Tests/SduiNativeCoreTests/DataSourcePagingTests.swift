import Foundation
import XCTest
@_spi(Renderer) @testable import SduiNativeCore

/// 続きのページの応答を決める Fetcher。受け取ったリクエストを順に覚える。
final class PagingFetcher: SduiDataFetcher, @unchecked Sendable {
    private let lock = NSLock()
    private var received: [JsonValue] = []
    private let respond: @Sendable (JsonValue) async throws -> JsonValue
    var requests: [JsonValue] { lock.withLock { received } }

    init(_ respond: @escaping @Sendable (JsonValue) async throws -> JsonValue) {
        self.respond = respond
    }

    func fetch(_ request: JsonValue) async throws -> JsonValue {
        lock.withLock { received.append(request) }
        return try await respond(request)
    }
}

/// `SduiDataSources` のページ送り（仕様 11.2 節）の配管。状態の移り変わりそのものは `schema/samples/data/paging.json`。
/// Kotlin 側（`DataSourcePagingTest`）と同じ流れを確かめる。
final class DataSourcePagingTests: XCTestCase {
    private static let source: JsonValue = [
        "s": [
            "request": ["after": "${page.cursor}", "index": "${page.index}"],
            "paging": ["items": "items", "cursor": "next", "hasMore": "more"],
        ],
    ]

    private static let first: JsonValue = ["items": ["りんご🍎"], "next": "c2", "more": true]

    @MainActor
    private func sources(_ fetcher: any SduiDataFetcher, store: SduiStore, report: SduiIssueReporter? = nil) -> SduiDataSources {
        var issues: [SduiIssue] = []
        let table = SduiDataSource.parseTable(Self.source, location: "data", issues: &issues)
        XCTAssertEqual(issues, [])
        return SduiDataSources(store: store, sources: table, fetcher: fetcher, report: report)
    }

    @MainActor
    private func status(_ store: SduiStore) -> JsonValue? {
        store.value(at: JsonPath(["data", "s", "status"]))
    }

    /// `request` の中の `page` は、1 ページ目で `{0, null}`、続きで `{読んだページの数, カーソル}`。続きを待ってから値が足される。
    @MainActor
    func testLoadMorePassesThePageAndWaitsForTheResult() async {
        let store = SduiStore()
        let fetcher = PagingFetcher { request in
            request["after"] == .null ? Self.first : ["items": ["か\u{3099}"], "next": .null, "more": false]
        }
        let data = sources(fetcher, store: store)
        data.start()
        await waitUntil("the first page") { self.status(store) == "success" }
        let result = await withTimeout { await data.loadMore("s") }
        let merged: JsonValue = ["items": ["りんご🍎", "か\u{3099}"], "next": .null, "more": false]
        XCTAssertEqual(result, .handled(merged))
        XCTAssertEqual(store.value(at: JsonPath(["data", "s", "value"])), merged)
        XCTAssertEqual(fetcher.requests, [["after": .null, "index": 0], ["after": "c2", "index": 1]])
        // 続きが無いので読まずに続ける。知らない名前は notHandled。
        let again = await withTimeout { await data.loadMore("s") }
        XCTAssertEqual(again, .handled(merged))
        XCTAssertEqual(fetcher.requests.count, 2)
        let unknown = await withTimeout { await data.loadMore("missing") }
        XCTAssertEqual(unknown, .notHandled)
        XCTAssertEqual(data.waitingCount, 0)
        data.stop()
    }

    /// 続きの取得中にもう一度来たら、新しく読まずに同じ結果を待つ。
    @MainActor
    func testLoadMoreWhileLoadingMoreWaitsForTheSameFetch() async {
        let store = SduiStore()
        let fetcher = PagingFetcher { request in
            guard request["after"] != .null else { return Self.first }
            try await Task.sleep(nanoseconds: 50_000_000)
            return ["items": ["❤️"], "next": .null, "more": false]
        }
        let data = sources(fetcher, store: store)
        data.start()
        await waitUntil("the first page") { self.status(store) == "success" }
        let a = Task { await data.loadMore("s") }
        await waitUntil("a waiting loadMore") { data.waitingCount == 1 }
        let b = Task { await data.loadMore("s") }
        await waitUntil("two waiting loadMore") { data.waitingCount == 2 }
        let ra = await withTimeout { await a.value }
        let rb = await withTimeout { await b.value }
        let merged: JsonValue = ["items": ["りんご🍎", "❤️"], "next": .null, "more": false]
        XCTAssertEqual(ra, .handled(merged))
        XCTAssertEqual(rb, .handled(merged))
        XCTAssertEqual(fetcher.requests.count, 2)
        data.stop()
    }

    /// 項目が配列でないページは `paging.items` に報告して失敗で返す。アプリが同じ文言の失敗を投げても報告しない。
    @MainActor
    func testInvalidPageIsReportedButAnAppErrorWithTheSameMessageIsNot() async {
        for (pageIsInvalid, expected) in [(true, ["dataSourceFailed@data.s.paging.items"]), (false, [])] {
            let store = SduiStore()
            let collector = IssueCollector()
            let fetcher = PagingFetcher { request in
                guard request["after"] != .null else { return Self.first }
                if pageIsInvalid { return ["items": "oops"] }
                throw SduiError("invalid page")
            }
            let data = sources(fetcher, store: store, report: collector.report)
            data.start()
            await waitUntil("the first page") { self.status(store) == "success" }
            let result = await withTimeout { await data.loadMore("s") }
            XCTAssertEqual(result, .failed(SduiError("invalid page")))
            XCTAssertEqual(collector.issues.map(\.key), expected, "page is invalid: \(pageIsInvalid)")
            XCTAssertEqual(store.value(at: JsonPath(["data", "s", "value"])), Self.first)
            data.stop()
        }
    }

    /// 続きを待っている間に読み直すと、読み直した後の続きを読んで返る（末尾が見えたままの一覧が、最初のページで止まらない）。画面が消えても取得を続け、届いた結果で返る（待つ列が途中で切れない）。
    /// もう使わない（`close`）なら失敗で返る。どれも待ちは残らない。
    @MainActor
    func testReloadStopAndCloseSettleAWaitingLoadMore() async {
        for event in ["reload", "stop", "close"] {
            let store = SduiStore()
            let (replies, reply) = AsyncStream.makeStream(of: JsonValue.self)
            let second: JsonValue = ["items": ["が"], "next": nil, "more": false]
            let mores = PagingFetcher { _ in .null }
            let fetcher = PagingFetcher { request in
                guard request["after"] != .null else { return Self.first }
                _ = try await mores.fetch(request)
                // 読み直した後の、2 回目の続き。
                if mores.requests.count > 1 { return second }
                for await value in replies { return value }
                throw SduiError("cancelled")
            }
            let data = sources(fetcher, store: store)
            data.start()
            await waitUntil("the first page") { self.status(store) == "success" }
            let pending = Task { await data.loadMore("s") }
            await waitUntil("a waiting loadMore") { data.waitingCount == 1 }
            await waitUntil("the next page request") { mores.requests.count == 1 }
            let expected: SduiActionResult
            switch event {
            case "reload":
                _ = await withTimeout { await data.reload("s") }
                expected = .handled(["items": ["りんご🍎", "が"], "next": nil, "more": false])
            case "stop":
                data.stop()
                reply.yield(second)
                expected = .handled(["items": ["りんご🍎", "が"], "next": nil, "more": false])
            default:
                data.close()
                expected = .failed(SduiError("stopped"))
            }
            let result = await withTimeout { await pending.value }
            XCTAssertEqual(result, expected, event)
            XCTAssertEqual(data.waitingCount, 0, event)
            data.close()
            // 閉じた後は、待たずに失敗で返る。
            let more = await withTimeout { await data.loadMore("s") }
            let reload = await withTimeout { await data.reload("s") }
            XCTAssertEqual([more, reload], [.failed(SduiError("stopped")), .failed(SduiError("stopped"))], event)
        }
    }

    /// 続きを待っている間の読み直しが失敗したら、続きを読まずに失敗で返る。
    @MainActor
    func testLoadMoreFailsWhenTheReloadFails() async {
        let store = SduiStore()
        let firsts = PagingFetcher { _ in .null }
        let fetcher = PagingFetcher { request in
            guard request["after"] == .null else {
                try await Task.sleep(nanoseconds: 60_000_000_000)
                return .null
            }
            _ = try await firsts.fetch(request)
            if firsts.requests.count > 1 { throw SduiError("圏外です📡") }
            return Self.first
        }
        let data = sources(fetcher, store: store)
        data.start()
        await waitUntil("the first page") { self.status(store) == "success" }
        let pending = Task { await data.loadMore("s") }
        await waitUntil("the next page request") { fetcher.requests.count == 2 }
        _ = await withTimeout { await data.reload("s") }
        let result = await withTimeout { await pending.value }
        XCTAssertEqual(result, .failed(SduiError("圏外です📡")))
        XCTAssertEqual(fetcher.requests.count, 3)
        data.close()
    }

    /// 1 ページ目からの読み直しに移った待ちも、待つ側の取り消しで外れる。
    @MainActor
    func testCancellingALoadMoreThatMovedToTheReload() async {
        let store = SduiStore()
        let data = sources(BlockingAfterFirstFetcher(first: Self.first), store: store)
        data.start()
        await waitUntil("the first page") { self.status(store) == "success" }
        let pending = Task { await data.loadMore("s") }
        await waitUntil("a waiting loadMore") { data.waitingCount == 1 }
        let reload = Task { await data.reload("s") }
        await waitUntil("a waiting reload") { data.waitingCount == 2 }
        pending.cancel()
        let result = await withTimeout { await pending.value }
        XCTAssertEqual(result, .failed(SduiError("cancelled")))
        XCTAssertEqual(data.waitingCount, 1)
        data.close()
        let reloaded = await withTimeout { await reload.value }
        XCTAssertEqual(reloaded, .failed(SduiError("stopped")))
    }

    /// 待つ側を取り消すと、待ちだけを外し、続きの取得は続ける。
    @MainActor
    func testCancellingAWaitingLoadMoreKeepsTheFetch() async {
        let store = SduiStore()
        let fetcher = PagingFetcher { request in
            guard request["after"] != .null else { return Self.first }
            try await Task.sleep(nanoseconds: 5_000_000_000)
            return .null
        }
        let data = sources(fetcher, store: store)
        data.start()
        await waitUntil("the first page") { self.status(store) == "success" }
        let pending = Task { await data.loadMore("s") }
        await waitUntil("a waiting loadMore") { data.waitingCount == 1 }
        pending.cancel()
        _ = await withTimeout { await pending.value }
        await waitUntil("the waiter to be removed") { data.waitingCount == 0 }
        XCTAssertEqual(store.value(at: JsonPath(["data", "s", "loadingMore"])), true)
        data.close()
    }
}

/// 最初の 1 回だけ返し、後は取り消されるまで待つ Fetcher。
private actor BlockingAfterFirstFetcher: SduiDataFetcher {
    private let first: JsonValue
    private var calls = 0

    init(first: JsonValue) {
        self.first = first
    }

    func fetch(_: JsonValue) async throws -> JsonValue {
        calls += 1
        if calls == 1 { return first }
        try await Task.sleep(nanoseconds: 30_000_000_000)
        return .null
    }
}
