import SduiNative
import SduiNativeCore
import SwiftUI
import UIKit
import XCTest

/// パネル（メニュー）の中から、モーダルを開く。パネルを開いたままでも、閉じてからでも、閉じるのが後でも、モーダルが出て、
/// 閉じるとパネルは `bind` の値のとおりになる（仕様 13 節）。押す操作の代わりに、中身の `onAppear` の列が応答を待ってから動かす。
@MainActor
final class PanelModalTests: XCTestCase {
    private static let close = #"{"type": "setState", "path": "open", "value": false}"#
    private static let open = #"{"type": "navigate", "route": "other", "presentation": "modal"}"#

    func testAModalOpensOverAnOpenPanel() throws {
        try check(Self.open, panelStays: true)
    }

    func testAModalOpensAfterThePanelCloses() throws {
        try check("\(Self.close), \(Self.open)", panelStays: false)
    }

    func testAPanelClosedUnderTheModalIsGoneAfterwards() throws {
        try check(#"\#(Self.open), {"type": "request", "request": {"path": "wait"}}, \#(Self.close)"#, panelStays: false)
    }

    /// モーダルの下で、パネルが置き場所ごと消えても、モーダルは閉じない（中の画面は作り直してよい）。
    func testAModalStaysWhenItsPanelIsRemoved() throws {
        try check(
            #"\#(Self.open), {"type": "request", "request": {"path": "wait"}}, {"type": "setState", "path": "show", "value": false}"#,
            panelStays: false, reopens: true
        )
    }

    /// 積んだ画面の上に、下の画面のパネルを残さない。戻ると開き直す。
    func testAPanelDoesNotStayOverAPushedScreen() throws {
        let cells = try showBoth(#"{"type": "navigate", "route": "other"}"#)
        defer { cells.forEach { close($0.window) } }
        for (edge, window, log) in cells {
            XCTAssertTrue(Self.waitUntil(seconds: 10) { log.names.contains("other") }, "画面が開かない（\(edge)）")
            XCTAssertTrue(Self.waitUntil(seconds: 10) { Self.presented(window.rootViewController) == nil }, "パネルが新しい画面の上に残った（\(edge)）")
        }
        RunLoop.main.run(until: Date().addingTimeInterval(1))
        for (edge, window, log) in cells {
            // 開き直した中身の onAppear がまた画面を開くので、出たことだけを見る。
            log.names = []
            XCTAssertEqual(log.navigator?.back(), true, edge)
            XCTAssertTrue(Self.waitUntil(seconds: 10) { Self.presented(window.rootViewController) != nil }, "戻ってもパネルが開き直さない（\(edge)）")
            XCTAssertFalse(log.names.contains("dismiss"), "利用者が閉じていないのに onDismiss が走った（\(edge)）")
        }
    }

    /// 下から出るパネルと横から出るパネルを、2 つの窓で同時に確かめる。
    private func check(_ actions: String, panelStays: Bool, reopens: Bool = false) throws {
        let cells = try showBoth(actions)
        defer { cells.forEach { close($0.window) } }
        for (edge, _, log) in cells {
            XCTAssertTrue(Self.waitUntil(seconds: 10) { log.names.contains("other") }, "モーダルが開かない（\(edge)、\(actions)）")
        }
        // 後から閉じるパネルと一緒に消えない。
        RunLoop.main.run(until: Date().addingTimeInterval(2))
        for (edge, _, log) in cells {
            let name = "\(edge)、\(actions)"
            // 出し直すと、次の中身が出た後に前の中身が消えるので、順番でなく数で見る。
            XCTAssertEqual(log.shownOthers, 1, "モーダルがひとりでに閉じた（\(name)）：\(log.names)")
            if !reopens { XCTAssertEqual(log.names.filter { $0 == "other" }.count, 1, "モーダルが開き直した（\(name)）") }
            XCTAssertEqual(log.navigator?.stack.entries.count, 2, name)
            XCTAssertEqual(log.navigator?.back(), true, name)
        }
        for (edge, _, log) in cells {
            XCTAssertTrue(Self.waitUntil(seconds: 10) { log.shownOthers == 0 }, "モーダルが閉じない（\(edge)、\(actions)）")
        }
        RunLoop.main.run(until: Date().addingTimeInterval(1.5))
        for (edge, window, log) in cells {
            let name = "\(edge)、\(actions)"
            XCTAssertEqual(log.names.contains("panelLeft"), !panelStays, "パネルの開け閉めが bind の値と違う（\(name)）")
            XCTAssertEqual(Self.presented(window.rootViewController) != nil, panelStays, "重ねたものの残り方が違う（\(name)）")
            XCTAssertFalse(log.names.contains("dismiss"), "利用者が閉じていないのに onDismiss が走った（\(name)）")
        }
    }

    private func showBoth(_ actions: String) throws -> [(edge: String, window: UIWindow, log: PanelModalLog)] {
        try ["bottom", "start"].map { edge in
            let (window, log) = try show(edge, actions)
            return (edge, window, log)
        }
    }

    private func show(_ edge: String, _ actions: String) throws -> (UIWindow, PanelModalLog) {
        let document = try SduiDocument.parse(Data("""
        {"version": 1, "state": {"open": true, "show": true}, "body": {"type": "column", "children": [
          {"type": "panel", "visible": "${state.show}", "props": {"bind": "open", "edge": "\(edge)"}, "onDismiss": {"type": "track", "name": "dismiss"}, "children": [
            {"type": "text", "props": {"text": "メニュー"}, "onDisappear": {"type": "track", "name": "panelLeft"},
             "onAppear": [{"type": "request", "request": {"path": "wait"}}, \(actions)]}
          ]}
        ]}}
        """.utf8))
        let other = try SduiDocument.parse(Data("""
        {"version": 1, "body": {"type": "text", "props": {"text": "別の画面"},
         "onAppear": {"type": "track", "name": "other"}, "onDisappear": {"type": "track", "name": "otherLeft"}}}
        """.utf8))
        let scene = try Self.windowScene()
        let log = PanelModalLog()
        let window = UIWindow(windowScene: scene)
        window.rootViewController = UIHostingController(rootView: SduiNavigationHost(root: "home") { entry, navigator in
            let _ = log.navigator = navigator
            SduiView(document: entry.route == "home" ? document : other)
        }.sduiActionHandler(log).sduiDataFetcher(PanelModalFetcher()))
        window.makeKeyAndVisible()
        return (window, log)
    }

    private func close(_ window: UIWindow) {
        window.rootViewController?.dismiss(animated: false)
        window.isHidden = true
        window.rootViewController = nil
    }
}

@MainActor
private final class PanelModalLog: SduiActionHandler {
    var names: [String] = []
    var navigator: SduiNavigator?
    /// 出ている別の画面の数。
    var shownOthers: Int { names.filter { $0 == "other" }.count - names.filter { $0 == "otherLeft" }.count }

    func handle(_ action: SduiAction) async -> SduiActionResult {
        guard case let .track(name, _) = action, let text = name.stringValue else { return .notHandled }
        names.append(text)
        return .handled()
    }
}

/// 開く動きが終わるまで待ってから返す。
private struct PanelModalFetcher: SduiDataFetcher {
    func fetch(_ request: JsonValue) async throws -> JsonValue {
        try await Task.sleep(for: .seconds(1))
        return "ok"
    }
}
