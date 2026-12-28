#if canImport(SwiftUI)
import Foundation
import SwiftUI
import XCTest
@_spi(Renderer) @testable import SduiNative
@_spi(Renderer) @testable import SduiNativeCore

/// 画面の `data` が変わったときは、変わったデータソースの名前を読むノードだけを描き直す（仕様 2.2 節。Compose の
/// `SduiDataRevisionTest`・`SduiDataRedrawTest` と同じ項目）。画面のモデルの `revision`（画面全体を描き直す合図）は進めず、`dataTickers`（その名前を読む
/// ノードだけが購読する）だけを進める。ノードの `data`（nodeData）が変わったときも、変わったデータソースの名前を読むノードだけを描き直す。
@MainActor
final class SduiDataRedrawTests: XCTestCase {
    private func reads(_ json: String) throws -> SduiStateReads {
        try SduiDocument.parse(#"{"body":"# + json + "}").body.dataReads
    }

    func testDataMovesOnlyTheReadersTicker() async throws {
        let model = SduiScreenModel(document: try SduiDocument.parse(#"{"body":{"type":"text"}}"#), env: .object([:]))
        model.store.setData(["value": "か"], for: "feed")
        model.store.setData(.number(1), for: "other")
        model.start()
        defer { model.stop() }
        // 購読が回り出して、出たときの 1 回の描き直しが済むのを待つ。
        try await Task.sleep(for: .milliseconds(50))
        let revision = model.revision
        let feed = model.dataTickers.ticker(for: try reads(#"{"type":"text","props":{"text":"${data.feed.value}"}}"#))
        let other = model.dataTickers.ticker(for: try reads(#"{"type":"text","props":{"text":"${data['other']}"}}"#))
        let all = model.anyDataTicker
        let (tf, to, tall) = (feed.tick, other.tick, all.tick)

        model.store.setData(["value": "か\u{3099}❤️"], for: "feed")
        try await waitUntil { feed.tick == tf + 1 }
        XCTAssertEqual(other.tick, to)
        XCTAssertEqual(all.tick, tall + 1)
        // 同じ値を書いても進めない（1 と 1.0 は同じ）。
        model.store.setData(.number(1.0), for: "other")
        try await Task.sleep(for: .milliseconds(100))
        XCTAssertEqual(other.tick, to)
        XCTAssertEqual(model.revision, revision)

        // 文脈の data は Store の今の値になる（data を読むノードがそれで評価する）。
        let store = model.store
        let stale = SduiScope(values: ["data": ["feed": ["value": "か"]]])
        let context = SduiRenderContext(
            model: model, runner: SduiActionRunner(store: store), scope: stale, theme: nil, report: nil,
            imageProvider: nil, asyncPlaceholder: nil, components: SduiComponents(), dataScope: SduiDataScope(),
            makeScope: { store.scope(data: $0) }, makeRunner: { _ in SduiActionRunner(store: store) }
        )
        let fresh = context.refreshing(env: false, state: false, data: true)
        XCTAssertTrue(fresh.scope.values["data"]?["feed"]?["value"]?.strictlyEquals("か\u{3099}❤️") == true)
        // ノードの data の中では、その段を重ねたまま今の値にする（画面の feed は今の値、ノードの detail は残る。同じ名前はノードが勝つ）。
        store.setData(["value": "詳細🌟"], for: "detail", owner: "o")
        store.setData(["value": "ノードの feed"], for: "feed", owner: "p")
        let inner = context.entering(owner: "o", names: ["detail"]).refreshing(env: false, state: false, data: true)
        XCTAssertTrue(inner.scope.values["data"]?["detail"]?["value"]?.strictlyEquals("詳細🌟") == true)
        XCTAssertTrue(inner.scope.values["data"]?["feed"]?["value"]?.strictlyEquals("か\u{3099}❤️") == true)
        let shadowed = context.entering(owner: "p", names: ["feed"]).refreshing(env: false, state: false, data: true)
        XCTAssertTrue(shadowed.scope.values["data"]?["feed"]?["value"]?.strictlyEquals("ノードの feed") == true)

        // ノードの data が変わった: その名前を読む合図だけが進み、画面ごとには描き直さない（上で書いた detail・feed の分も進む）。
        let detail = model.dataTickers.ticker(for: try reads(#"{"type":"text","props":{"text":"${data.detail.value}"}}"#))
        try await waitUntil { feed.tick > tf + 1 }
        let (td, tf2, to2) = (detail.tick, feed.tick, other.tick)
        model.store.setData(["value": "詳細2🌟"], for: "detail", owner: "o")
        try await waitUntil { detail.tick == td + 1 }
        try await Task.sleep(for: .milliseconds(100))
        XCTAssertEqual(feed.tick, tf2)
        XCTAssertEqual(other.tick, to2)
        XCTAssertEqual(model.revision, revision)
    }

    /// 1 つのデータソースを読み直すと、それを読む部品と、その名前を `source` に書いた `async` だけが描き直し、ほかのデータソースを
    /// 読む部品・何も読まない部品は描き直さない。ノードの `data` の中で画面の `data` を読む部品は、ノードの値を残したまま新しい値で描く。
    func testReloadRedrawsOnlyReaders() async throws {
        #if os(macOS)
        let document = try SduiDocument.parse(#"""
        {"data":{"feed":{"request":{"path":"feed"}},"other":{"request":{"path":"other"}}},
         "body":{"type":"column","children":[
          {"type":"probe","props":{"label":"feed: ${data.feed.value}"}},
          {"type":"counter"},
          {"type":"probe","props":{"label":"other: ${data.other.value}"}},
          {"type":"async","source":"feed","loading":{"type":"probe","props":{"label":"読み込み中"}},
           "content":{"type":"probe","props":{"label":"中身"}}},
          {"type":"column","data":{"detail":{"request":{"path":"detail"}}},"children":[
           {"type":"probe","props":{"label":"中: ${data.feed.value} / ${data.detail.value}"}}]},
          {"type":"trigger","onTap":[{"type":"reload","source":"feed"}]}
        ]}}
        """#)
        let log = DrawLog()
        let view = SduiView(document: document).sduiComponents(log.components).sduiDataFetcher(CountingFetcher())
        let window = openWindow(NSHostingView(rootView: view))
        defer { window.close() }
        try await waitUntil {
            log.trigger != nil && log.seen.contains("feed: feed 1❤️") && log.seen.contains("other: other 1❤️") && log.seen.contains("中身")
                && log.seen.contains("中: feed 1❤️ / detail 1❤️")
        }
        // 出たときの描き直しが済むのを待つ。
        try await Task.sleep(for: .milliseconds(200))
        let before = log.draws
        let othersBefore = log.count("other: ")

        log.trigger?.fire("onTap")
        // ノードの data の中の部品も、画面の feed を今の値で、ノードの detail はそのまま読む。
        try await waitUntil { log.seen.contains("feed: feed 2❤️") && log.seen.contains("中: feed 2❤️ / detail 1❤️") }
        try await Task.sleep(for: .milliseconds(100))
        XCTAssertEqual(log.draws, before)
        XCTAssertEqual(log.count("other: "), othersBefore)
        #endif
    }

    /// ノードの `data` を読み直すと、その名前を読む部品だけが描き直し、同じノードの中の何も読まない部品・画面の `data` を読む部品・
    /// 外の部品は描き直さない（前は画面ごと描き直していた）。
    func testNodeDataReloadRedrawsOnlyReaders() async throws {
        #if os(macOS)
        let document = try SduiDocument.parse(#"""
        {"data":{"feed":{"request":{"path":"feed"}}},
         "body":{"type":"column","children":[
          {"type":"probe","props":{"label":"feed: ${data.feed.value}"}},
          {"type":"counter"},
          {"type":"column","data":{"detail":{"request":{"path":"detail"}},"メモ":{"request":{"path":"memo"}}},"children":[
           {"type":"probe","props":{"label":"中: ${data.detail.value}"}},
           {"type":"probe","props":{"label":"メモ: ${data['メモ'].value}"}},
           {"type":"async","source":"detail","loading":{"type":"probe","props":{"label":"読み込み中"}},
            "content":{"type":"probe","props":{"label":"中身"}}},
           {"type":"counter"},
           {"type":"trigger","onTap":[{"type":"reload","source":"detail"}]}]}
        ]}}
        """#)
        let log = DrawLog()
        let view = SduiView(document: document).sduiComponents(log.components).sduiDataFetcher(CountingFetcher())
        let window = openWindow(NSHostingView(rootView: view))
        defer { window.close() }
        try await waitUntil {
            log.trigger != nil && log.seen.contains("feed: feed 1❤️") && log.seen.contains("中: detail 1❤️")
                && log.seen.contains("メモ: memo 1❤️") && log.seen.contains("中身")
        }
        // 出たときの描き直しが済むのを待つ。
        try await Task.sleep(for: .milliseconds(200))
        let before = log.draws
        let feedsBefore = log.count("feed: ")
        let memosBefore = log.count("メモ: ")

        log.trigger?.fire("onTap")
        try await waitUntil { log.seen.contains("中: detail 2❤️") }
        try await Task.sleep(for: .milliseconds(100))
        XCTAssertEqual(log.draws, before)
        XCTAssertEqual(log.count("feed: "), feedsBefore)
        XCTAssertEqual(log.count("メモ: "), memosBefore)
        #endif
    }

    /// 購読の後に初めて出るノード（`visible` で後から出す）の `data` も、取得前の値で描き、取得した値に描き直す
    /// （画面ごとの描き直しに頼らない）。
    func testNodeDataShownLaterIsDrawn() async throws {
        #if os(macOS)
        let document = try SduiDocument.parse(#"""
        {"state":{"shown":false},
         "body":{"type":"column","children":[
          {"type":"column","visible":"${state.shown}","data":{"detail":{"request":{"path":"detail"},"initial":"待ち"}},"children":[
           {"type":"probe","props":{"label":"中: ${data.detail.value ?? data.detail}"}}]},
          {"type":"trigger","onTap":[{"type":"setState","path":"shown","value":true}]}
        ]}}
        """#)
        let log = DrawLog()
        let view = SduiView(document: document).sduiComponents(log.components).sduiDataFetcher(CountingFetcher())
        let window = openWindow(NSHostingView(rootView: view))
        defer { window.close() }
        try await waitUntil { log.trigger != nil }
        try await Task.sleep(for: .milliseconds(200))
        XCTAssertFalse(log.seen.contains { $0.hasPrefix("中: ") })
        log.trigger?.fire("onTap")
        try await waitUntil({ log.seen.contains("中: detail 1❤️") }, "seen=\(log.seen)")
        #endif
    }

    /// 子孫のイベントの式からも、ノードの data が見える（仕様 11.1 節）。
    func testDescendantEventsReadTheNodeData() async throws {
        #if os(macOS)
        let document = try SduiDocument.parse(#"""
        {"body":{"type":"column","data":{"detail":{"request":{"path":"detail"}}},"children":[
          {"type":"trigger","props":{"label":"${data.detail.value}"},
           "onTap":[{"type":"setState","path":"seen","value":"${data.detail.value}"}]},
          {"type":"probe","props":{"label":"${state.seen}"}}]}}
        """#)
        let log = DrawLog()
        let view = SduiView(document: document).sduiComponents(log.components).sduiDataFetcher(CountingFetcher())
        let window = openWindow(NSHostingView(rootView: view))
        defer { window.close() }
        try await waitUntil { log.trigger?.props.string("label") == "detail 1❤️" }
        log.trigger?.fire("onTap")
        try await waitUntil({ log.seen.contains("detail 1❤️") }, "seen=\(log.seen)")
        #endif
    }
}
#endif
