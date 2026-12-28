#if canImport(SwiftUI)
import Foundation
import SwiftUI
import XCTest
@_spi(Renderer) @testable import SduiNative
@_spi(Renderer) @testable import SduiNativeCore

/// `state` が変わったときは、変わったキーを読むノードだけを描き直す（仕様 2.2 節。Compose の `SduiStateRedrawTest` と同じ項目）。
/// 画面のモデルの `revision`（画面全体を描き直す合図）は進めず、`stateTickers`（そのキーを読むノードだけが購読する）だけを進める。
@MainActor
final class SduiStateRedrawTests: XCTestCase {
    private func reads(_ json: String) throws -> SduiStateReads {
        try SduiDocument.parse(#"{"body":"# + json + "}").body.stateReads
    }

    func testStateMovesOnlyTheReadersTicker() async throws {
        let document = try SduiDocument.parse(#"{"state":{"a":"か","b":1},"body":{"type":"text","props":{"text":"${state.a}"}}}"#)
        let model = SduiScreenModel(document: document, env: .object([:]))
        model.start()
        defer { model.stop() }
        // 購読が回り出して、出たときの 1 回の描き直しが済むのを待つ。
        try await Task.sleep(for: .milliseconds(50))
        let revision = model.revision
        let a = model.stateTickers.ticker(for: try reads(#"{"type":"text","props":{"text":"${state.a}"}}"#))
        let b = model.stateTickers.ticker(for: try reads(#"{"type":"text","props":{"text":"${state['b']}"}}"#))
        let all = model.anyStateTicker
        let (ta, tb, tall) = (a.tick, b.tick, all.tick)

        try model.store.set("か\u{3099}❤️", at: JsonPath(["state", "a"]))
        try await waitUntil { a.tick == ta + 1 }
        XCTAssertEqual(b.tick, tb)
        XCTAssertEqual(all.tick, tall + 1)
        // 同じ値を書いても進めない。
        try model.store.set(.number(1), at: JsonPath(["state", "b"]))
        try await Task.sleep(for: .milliseconds(100))
        XCTAssertEqual(b.tick, tb)
        XCTAssertEqual(model.revision, revision)

        // 文脈の state は Store の今の値になる（state を読むノードがそれで評価する）。
        let stale = SduiScope(values: ["state": ["a": "か"]])
        let fresh = SduiRenderContext(
            model: model, runner: SduiActionRunner(store: model.store), scope: stale, theme: nil, report: nil,
            imageProvider: nil, asyncPlaceholder: nil, components: SduiComponents(), dataScope: SduiDataScope(),
            makeScope: { _ in stale }, makeRunner: { _ in SduiActionRunner(store: model.store) }
        ).refreshing(env: false, state: true)
        XCTAssertTrue(fresh.scope.values["state"]?["a"]?.strictlyEquals("か\u{3099}❤️") == true)

        // state を値で置き換えた: 画面ごと描き直す。
        try model.store.set(.number(5), at: JsonPath(["state"]))
        try await waitUntil { model.revision == revision + 1 }
    }

    /// 絞り込みのように 1 つのキーを書くと、そのキーを読む部品は新しい値で描き直し、読まない部品は描き直さない。入力の `bind` も読む。
    func testSetStateRedrawsOnlyReaders() async throws {
        #if os(macOS)
        let document = try SduiDocument.parse(#"""
        {"state":{"cat":"all","name":"そら"},"body":{"type":"column","children":[
          {"type":"probe","props":{"label":"${state.cat}"}},
          {"type":"counter"},
          {"type":"probe","props":{"label":"名前: ${state.name}"}},
          {"type":"trigger","onTap":[{"type":"setState","path":"cat","value":"が❤️"}],
           "onLongPress":[{"type":"setState","path":"name","value":"ほし🌟"}]}
        ]}}
        """#)
        let log = DrawLog()
        let window = openWindow(NSHostingView(rootView: SduiView(document: document).sduiComponents(log.components)))
        defer { window.close() }
        try await waitUntil { log.trigger != nil && log.seen.contains("all") }
        // 出たときの描き直しが済むのを待つ。
        try await Task.sleep(for: .milliseconds(200))
        let before = log.draws

        log.trigger?.fire("onTap")
        try await waitUntil { log.seen.contains { $0.unicodeScalars.elementsEqual("か\u{3099}❤️".unicodeScalars) } }
        log.trigger?.fire("onLongPress")
        try await waitUntil { log.seen.contains("名前: ほし🌟") }
        try await Task.sleep(for: .milliseconds(100))
        XCTAssertEqual(log.draws, before)
        #endif
    }

    /// 親が子の `visible` で読むキーが変わって親が描き直しても、そのキーを読まない子孫は描き直さない（スクロールのたびに `lp` を書く
    /// 見出しの画面で、画面の中身ごと描き直さない）。読む子（部品の `args`・一覧のテンプレート）は新しい値で描く。
    func testParentRedrawLeavesNonReadersAlone() async throws {
        #if os(macOS)
        let document = try SduiDocument.parse(#"""
        {"state":{"lp":"all"},
         "components":{"badge":{"args":{"n":""},"body":{"type":"probe","props":{"label":"部品: ${args.n}"}}}},
         "body":{"type":"column","children":[
          {"type":"text","visible":"${state.lp != 'hide'}","props":{"text":"見出し"}},
          {"type":"row","children":[{"type":"column","children":[{"type":"counter"}]}]},
          {"type":"@component/badge","args":{"n":"${state.lp}"}},
          {"type":"list","props":{"items":[1]},"template":{"type":"probe","props":{"label":"項目${item}・${state.lp}"}}},
          {"type":"trigger","onTap":[{"type":"setState","path":"lp","value":"が❤️"}]}
        ]}}
        """#)
        let log = DrawLog()
        let window = openWindow(NSHostingView(rootView: SduiView(document: document).sduiComponents(log.components)))
        defer { window.close() }
        try await waitUntil { log.trigger != nil && log.seen.contains("部品: all") && log.seen.contains("項目1・all") }
        // 出たときの描き直しが済むのを待つ。
        try await Task.sleep(for: .milliseconds(200))
        let before = log.draws

        log.trigger?.fire("onTap")
        let heart = "が❤️"
        try await waitUntil {
            log.seen.contains { $0.unicodeScalars.elementsEqual(("部品: " + heart).unicodeScalars) }
                && log.seen.contains { $0.unicodeScalars.elementsEqual(("項目1・" + heart).unicodeScalars) }
        }
        try await Task.sleep(for: .milliseconds(100))
        XCTAssertEqual(log.draws, before)
        #endif
    }

    /// 縦の `scroll` の中で外側の高さが後から決まると、式を読む `column` にも「高さに上限がある」ことが届き、`spacer` が残りを取る。
    func testHeightSetLaterReachesReaders() async throws {
        #if os(macOS)
        let document = try SduiDocument.parse(#"""
        {"state":{"outer":null,"inner":null},"body":{"type":"scroll","children":[
          {"type":"stack","props":{"height":"${state.outer}"},"children":[
            {"type":"column","id":"inner","props":{"height":"${state.inner}"},"children":[
              {"type":"spacer"},{"type":"stack","id":"mark","props":{"width":20,"height":40}},{"type":"spacer"}]}]},
          {"type":"trigger","onTap":[{"type":"setState","path":"outer","value":"${240}"},{"type":"setState","path":"inner","value":"fill"}]}
        ]}}
        """#)
        let log = DrawLog()
        let recorder = SduiFrameRecorder()
        let window = openWindow(NSHostingView(
            rootView: SduiView(document: document).sduiComponents(log.components).environment(\.sduiFrameRecorder, recorder)
        ))
        defer { window.close() }
        try await waitUntil { log.trigger != nil && recorder.frames["inner"]?.height == 40 }

        log.trigger?.fire("onTap")
        try await waitUntil {
            guard let inner = recorder.frames["inner"], let mark = recorder.frames["mark"] else { return false }
            return inner.height == 240 && abs(mark.midY - inner.midY) <= 1
        }
        #endif
    }
}
#endif
