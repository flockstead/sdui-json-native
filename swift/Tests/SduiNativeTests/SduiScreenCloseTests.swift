#if canImport(SwiftUI)
@testable import SduiNative
@_spi(Renderer) import SduiNativeCore
import XCTest

/// 履歴から消えた画面を、モデルが破棄されなくても止めること（SwiftUI は、閉じたモーダルの画面を持ち続けることがある）。
/// 画面を通した確かめは、見本のアプリの `NavigationBurstTests`。
@MainActor
final class SduiScreenCloseTests: XCTestCase {
    func testAScreenIsClosedWhenItOrTheScreenAroundItLeavesTheHistory() {
        let outer = SduiNavigationModel(stack: SduiNavigationStack(root: "home"))
        let inner = SduiNavigationModel(stack: SduiNavigationStack(root: "a"))
        XCTAssertFalse(SduiScreenHistory().isClosed, "ホストの外の画面は閉じない")
        outer.change { $0.navigate("sheet", presentation: .modal()) }
        inner.change { $0.navigate("b") }
        let home = SduiScreenHistory().adding(outer, entry: outer.stack.entries[0].id)
        let sheet = SduiScreenHistory().adding(outer, entry: outer.stack.entries[1].id)
        let first = sheet.adding(inner, entry: inner.stack.entries[0].id)
        let second = sheet.adding(inner, entry: inner.stack.entries[1].id)
        XCTAssertEqual([home, sheet, first, second].map(\.isClosed), [false, false, false, false])
        inner.change { $0.back() }
        XCTAssertEqual([home, sheet, first, second].map(\.isClosed), [false, false, false, true])
        outer.change { $0.back() }
        XCTAssertEqual([home, sheet, first, second].map(\.isClosed), [false, true, true, true])
    }

    func testClosingCancelsTheRunningChainButKeepsOnDisappear() async throws {
        let document = try SduiDocument.parse(#"""
        {"state":{"tapped":false,"left":false},"body":{"type":"button",
          "onTap":[{"type":"custom","name":"wait"},{"type":"setState","path":"tapped","value":true}],
          "onDisappear":[{"type":"custom","name":"wait"},{"type":"setState","path":"left","value":true}]}}
        """#)
        let handler = WaitingHandler()
        let model = SduiScreenModel(document: document, env: .object([:]))
        let runner = SduiActionRunner(store: model.store, handler: handler)
        for event in ["onTap", "onDisappear"] {
            let list = try XCTUnwrap(document.body.events[event])
            model.events.trigger(list, at: "body.\(event)", gateKey: "body#\(event)", locals: [:], runner: runner)
        }
        try await waitUntil { handler.waiting.count == 2 }
        model.stop()
        model.close()
        handler.answer()
        try await waitUntil { model.store.value(at: JsonPath(["state", "left"])) == .bool(true) }
        try await Task.sleep(for: .milliseconds(100))
        XCTAssertEqual(model.store.value(at: JsonPath(["state", "tapped"])), .bool(false))
    }

    /// 上に積まれて隠れた画面は、出入りが来ないまま履歴から消える。
    func testAHiddenScreenStopsWhenItLeavesTheHistory() async throws {
        let document = try SduiDocument.parse(#"""
        {"state":{"n":0},"body":{"type":"button","onTap":[{"type":"custom","name":"wait"},{"type":"setState","path":"n","value":1}]}}
        """#)
        let nav = SduiNavigationModel(stack: SduiNavigationStack(root: "home"))
        nav.change { $0.navigate("sheet", presentation: .modal()) }
        nav.change { $0.navigate("next") }
        let handler = WaitingHandler()
        let model = SduiScreenModel(document: document, env: .object([:]))
        let runner = SduiActionRunner(store: model.store, handler: handler)
        model.events.trigger(try XCTUnwrap(document.body.events["onTap"]), at: "body.onTap", gateKey: "body#onTap", locals: [:], runner: runner)
        try await waitUntil { handler.waiting.count == 1 }
        SduiScreenHistory().adding(nav, entry: nav.stack.entries[1].id).hidden(model)
        nav.change { $0.back() }
        try await Task.sleep(for: .milliseconds(150))
        XCTAssertTrue(model.events.isBusy(gateKey: "body#onTap"), "まだ履歴にある")
        nav.change { $0.dismiss() }
        try await waitUntil { !model.events.isBusy(gateKey: "body#onTap") }
        handler.answer()
        try await Task.sleep(for: .milliseconds(100))
        XCTAssertEqual(model.store.value(at: JsonPath(["state", "n"])), .number(0))
    }

    /// 閉じた後に来た `onDisappear` は走らせるが、`debounceMs` の待ちは始めない（仕様 1.1 節）。
    func testNothingButOnDisappearStartsAfterClosing() async throws {
        let document = try SduiDocument.parse(#"""
        {"state":{"now":0,"late":0},"body":{"type":"column",
          "onDisappear":{"type":"setState","path":"now","value":1},
          "children":[{"type":"text","onDisappear":{"debounceMs":20,"do":{"type":"setState","path":"late","value":1}}}]}}
        """#)
        let model = SduiScreenModel(document: document, env: .object([:]))
        let runner = SduiActionRunner(store: model.store)
        model.close()
        for (index, node) in [document.body, try XCTUnwrap(document.body.children.first)].enumerated() {
            let list = try XCTUnwrap(node.events["onDisappear"])
            model.events.trigger(list, at: "body.\(index).onDisappear", gateKey: "\(index)#onDisappear", locals: [:], runner: runner)
        }
        try await waitUntil { model.store.value(at: JsonPath(["state", "now"])) == .number(1) }
        try await Task.sleep(for: .milliseconds(150))
        XCTAssertEqual(model.store.value(at: JsonPath(["state", "late"])), .number(0))
    }

    private func waitUntil(_ condition: () -> Bool) async throws {
        for _ in 0 ..< 500 where !condition() { try await Task.sleep(for: .milliseconds(10)) }
        XCTAssertTrue(condition(), "時間切れ")
    }
}

/// `answer` まで返事をしないハンドラ（取り消しにも応えない）。
@MainActor
private final class WaitingHandler: SduiActionHandler {
    private(set) var waiting: [CheckedContinuation<Void, Never>] = []

    func answer() {
        let ready = waiting
        waiting = []
        ready.forEach { $0.resume() }
    }

    func handle(_: SduiAction) async -> SduiActionResult {
        await withCheckedContinuation { waiting.append($0) }
        return .handled()
    }
}
#endif
