#if canImport(SwiftUI)
@_spi(Renderer) import SduiNativeCore
import Foundation
import SwiftUI
import XCTest
@_spi(Renderer) @testable import SduiNative

/// `restorationID` で保存した state を戻す（仕様 2.1 節）。SceneStorage はテストで作り直せないので、判定と戻す処理を見る。
@MainActor
final class SduiRestorationTests: XCTestCase {
    private typealias Host = SduiRestorationHost<EmptyView>

    /// 別のプロセスで保存したものだけを戻す。印の無いもの・空のものは戻さない。JSON の中の改行は、最初の改行より後ろに残す。
    func testRestorableOnlyFromAnotherProcess() {
        XCTAssertNil(Host.restorable("", token: "B"))
        XCTAssertNil(Host.restorable("{\"initial\":{}}", token: "B"))
        XCTAssertNil(Host.restorable("B\n{}", token: "B"))
        XCTAssertNil(Host.restorable("B\n", token: "B"))
        XCTAssertEqual(Host.restorable("A\n{}", token: "B"), "{}")
        XCTAssertEqual(Host.restorable("A\n", token: "B"), "")
        XCTAssertEqual(Host.restorable("A\n{\"s\":\"x\ny\"}", token: "B"), "{\"s\":\"x\ny\"}")
        // 印の一部が同じでも別のプロセス。
        XCTAssertEqual(Host.restorable("AB\n{}", token: "A"), "{}")
    }

    /// 戻すのは画面ごとに 1 回だけ。読めない値は報告して初めの値のまま。文書が変わっていれば報告せずに初めの値。
    func testRestoreOnce() throws {
        let document = try SduiDocument.parse(#"{"state":{"n":0},"body":{"type":"text"}}"#)
        let state = JsonPath(["state", "n"])

        let model = SduiScreenModel(document: document, env: .object([:]))
        XCTAssertFalse(model.restoreChecked)
        model.restore(from: #"{"initial":{"n":0},"state":{"n":2}}"#, report: nil)
        XCTAssertTrue(model.restoreChecked)
        XCTAssertEqual(model.store.value(at: state), .number(2))
        model.restore(from: #"{"initial":{"n":0},"state":{"n":5}}"#, report: nil)
        XCTAssertEqual(model.store.value(at: state), .number(2))

        let issues = CollectedIssues()
        let broken = SduiScreenModel(document: document, env: .object([:]))
        broken.restore(from: "{", report: { issues.append($0) })
        XCTAssertEqual(broken.store.value(at: state), .number(0))
        XCTAssertEqual(issues.keys, ["invalidState@state"])

        let changed = SduiScreenModel(document: document, env: .object([:]))
        changed.restore(from: #"{"initial":{"n":1},"state":{"n":2}}"#, report: { issues.append($0) })
        XCTAssertEqual(changed.store.value(at: state), .number(0))
        XCTAssertEqual(issues.keys, ["invalidState@state"])

        let nothing = SduiScreenModel(document: document, env: .object([:]))
        nothing.restore(from: nil, report: nil)
        XCTAssertTrue(nothing.restoreChecked)
        XCTAssertEqual(nothing.store.value(at: state), .number(0))
    }

    /// 送信の返事を待っている間に保存した `state` は、送信中の印を書く前に戻す（列は続かないので、印を消す人がいない）。
    /// 列が終わったら `chainTicker` が進み、`SceneStorage` へ最後の値を保存し直す。
    func testTheSendingMarkIsNotSavedWhileTheChainRuns() async throws {
        let document = try SduiDocument.parse(#"""
        {"state":{"busy":false,"step":1},"body":{"type":"button","onTap":{
          "do":[{"type":"setState","path":"step","value":2},{"type":"setState","path":"busy","value":true},{"type":"request","request":"send"}],
          "finally":[{"type":"setState","path":"busy","value":false}]}}}
        """#)
        struct Fetcher: SduiDataFetcher {
            let release: AsyncStream<Void>
            func fetch(_ request: JsonValue) async throws -> JsonValue {
                for await _ in release { break }
                return .null
            }
        }
        func waitUntil(_ what: String, _ condition: () -> Bool) async throws {
            for _ in 0..<500 where !condition() { try await Task.sleep(for: .milliseconds(10)) }
            XCTAssertTrue(condition(), what)
        }
        let (release, reply) = AsyncStream<Void>.makeStream()
        let model = SduiScreenModel(document: document, env: .object([:]))
        let runner = SduiActionRunner(store: model.store, fetcher: Fetcher(release: release))
        let busy = JsonPath(["state", "busy"])
        model.events.trigger(
            try XCTUnwrap(document.body.events["onTap"]), at: "body.onTap", gateKey: "body#onTap", locals: [:], runner: runner
        )
        try await waitUntil("sending") { model.store.value(at: busy) == .bool(true) }
        XCTAssertEqual(model.settledState, ["busy": false, "step": 2])
        let ticks = model.events.chainTicker.tick
        reply.yield()
        try await waitUntil("the end of the chain") { model.events.chainTicker.tick > ticks }
        XCTAssertEqual(model.settledState, ["busy": false, "step": 2])
        XCTAssertEqual(model.store.value(at: busy), .bool(false))
    }

    /// アプリが保存する入れ物：渡した文字列は最初の画面に 1 回だけ戻し、`text` は読んだときの state から作る。
    func testSavedStateFollowsTheScreenThatUsesIt() throws {
        XCTAssertNil(SduiSavedState().text)
        XCTAssertNil(SduiSavedState("").text)

        let document = try SduiDocument.parse(#"{"state":{"n":0},"body":{"type":"text"}}"#)
        let n = JsonPath(["state", "n"])
        let given = #"{"initial":{"n":0},"state":{"n":2}}"#
        let saved = SduiSavedState(given)
        // 画面を出す前に裏で終わらされても、前の値を失わない。
        XCTAssertEqual(saved.text, given)

        var first: SduiScreenModel? = SduiScreenModel(document: document, env: .object([:]))
        try saved.attach(XCTUnwrap(first), report: nil)
        XCTAssertEqual(first?.store.value(at: n), .number(2))
        // 隠れている間（keep の後）に変わった値も入る。
        try saved.keep(XCTUnwrap(first))
        try first?.store.set(.number(3), at: n)
        XCTAssertEqual(saved.text, #"{"initial":{"n":0},"state":{"n":3}}"#)

        // 開き直した画面は初めの値から。前の画面が後から隠れても上書きしない。
        var second: SduiScreenModel? = SduiScreenModel(document: document, env: .object([:]))
        try saved.attach(XCTUnwrap(second), report: nil)
        XCTAssertEqual(second?.store.value(at: n), .number(0))
        try second?.store.set(.number(7), at: n)
        try saved.keep(XCTUnwrap(second))
        try saved.keep(XCTUnwrap(first))
        first = nil
        XCTAssertEqual(saved.text, #"{"initial":{"n":0},"state":{"n":7}}"#)
        // モデルが捨てられた後は、最後に残した文字列。
        second = nil
        XCTAssertEqual(saved.text, #"{"initial":{"n":0},"state":{"n":7}}"#)
    }

    /// 大きすぎる state は保存せず、報告する。
    func testTooLargeStateIsNotSaved() throws {
        let document = try SduiDocument.parse(#"{"state":{"s":""},"body":{"type":"text"}}"#)
        let issues = CollectedIssues()
        let model = SduiScreenModel(document: document, env: .object([:]))
        let saved = SduiSavedState()
        saved.attach(model, report: { issues.append($0) })
        XCTAssertNotNil(saved.text)
        try model.store.set(.string(String(repeating: "a", count: SduiStateSnapshot.maxBytes)), at: JsonPath(["state", "s"]))
        XCTAssertNil(saved.text)
        XCTAssertEqual(issues.keys, ["invalidState@state"])
    }

    /// 保存先が同じか（同じなら画面を描き直さない）。
    func testRestorationEquality() {
        let saved = SduiSavedState()
        XCTAssertEqual(SduiRestoration.app(saved), .app(saved))
        XCTAssertNotEqual(SduiRestoration.app(saved), .app(SduiSavedState()))
        XCTAssertEqual(SduiRestoration.scene("a"), .scene("a"))
        XCTAssertNotEqual(SduiRestoration.scene("a"), .scene("b"))
        XCTAssertNotEqual(SduiRestoration.scene("a"), .app(saved))
    }
}
#endif
