import SduiNative
import SduiNativeCore
import SwiftUI
import UIKit
import XCTest

/// 画面を閉じる前の確認（`navigation.confirmLeave`。仕様 1.4 節）を、本物のバー・シート・確認の窓で確かめる。
/// Android は `SduiLeaveGuardTest` が同じ流れで見る。
@MainActor
final class LeaveGuardTests: XCTestCase {
    override func setUp() async throws {
        try await super.setUp()
        // バーのボタンを読み上げの木から探すため、支援の機能が動いていることにする（終わったら戻す）。
        try turnOnAccessibility()
    }

    /// 積んだ画面: 書く前は OS の戻るボタンのまま。書いた後は確かめ、残れば入力が残り、離れれば戻る。
    func testBackAsksOnlyAfterTyping() throws {
        try open("push") { stage in
            XCTAssertTrue(stage.wait { stage.bar?.topItem?.hidesBackButton == false }, "書く前に OS の戻るボタンが隠れている")
            stage.tap("書く")
            XCTAssertTrue(stage.wait { stage.bar?.topItem?.hidesBackButton == true }, "書いた後も OS の戻るボタンで、確かめずに戻れる")
            try stage.answer("編集に戻る") { stage.leftmostBarButton?.accessibilityActivate() }
            XCTAssertNotNil(stage.element("draft=a"), "残ったのに、画面か入力が消えた")
            try stage.answer("破棄する") { stage.leftmostBarButton?.accessibilityActivate() }
            XCTAssertTrue(stage.wait { stage.bar?.backItem == nil && stage.element("一覧の画面") != nil }, "離れたのに戻らない")
        }
    }

    /// シート: × と、払って閉じる操作（OS が断ったことを受け取る所）のどちらも確かめる。書く前は払って閉じられる。
    func testSheetAsksForTheCloseButtonAndTheSwipe() throws {
        try open("sheet") { stage in
            XCTAssertEqual(stage.presented?.isModalInPresentation, false, "書く前に払って閉じられない")
            stage.tap("書く")
            XCTAssertTrue(stage.wait { stage.presented?.isModalInPresentation == true }, "書いた後も、払うと確かめずに閉じる")
            try stage.answer("編集に戻る") { stage.leftmostBarButton?.accessibilityActivate() }
            XCTAssertNotNil(stage.element("draft=a"), "残ったのに、画面か入力が消えた")
            try stage.answer("破棄する") {
                guard let sheet = stage.presented?.presentationController else { return }
                sheet.delegate?.presentationControllerDidAttemptToDismiss?(sheet)
            }
            XCTAssertTrue(stage.wait { stage.presented == nil }, "離れたのにシートが閉じない")
        }
    }

    /// JSON の `back` は確かめない（保存した後に閉じる）。
    func testBackActionDoesNotAsk() throws {
        try open("push") { stage in
            stage.tap("書く")
            XCTAssertTrue(stage.wait { stage.element("draft=a") != nil })
            stage.tap("保存")
            XCTAssertTrue(stage.wait { stage.bar?.backItem == nil && stage.element("一覧の画面") != nil }, "back で戻らない")
            XCTAssertNil(stage.alert)
        }
    }

    private func open(_ presentation: String, check: (Stage) throws -> Void) throws {
        // 戻ったときの onAppear では、もう開かない。
        let home = try SduiDocument.parse(Data("""
        {"version": 1, "state": {"opened": false}, "navigation": {"title": "一覧"},
         "body": {"type": "column", "children": [{"type": "text", "props": {"text": "一覧の画面"}}],
           "onAppear": {"type": "if", "condition": "${!state.opened}", "then": [
             {"type": "setState", "path": "opened", "value": true},
             {"type": "navigate", "route": "write", "presentation": "\(presentation)"}]}}}
        """.utf8))
        let write = try SduiDocument.parse(Data("""
        {"version": 1, "state": {"draft": ""},
         "navigation": {"title": "レビュー", "confirmLeave": {"when": "${state.draft != ''}", "title": "破棄しますか？", "message": "消えます", "leave": "破棄する", "stay": "編集に戻る"}},
         "body": {"type": "column", "children": [
           {"type": "text", "props": {"text": "draft=${state.draft}"}},
           {"type": "button", "props": {"title": "書く"}, "onTap": {"type": "setState", "path": "draft", "value": "a"}},
           {"type": "button", "props": {"title": "保存"}, "onTap": {"type": "back"}}]}}
        """.utf8))
        let scene = try Self.windowScene()
        let window = UIWindow(windowScene: scene)
        window.rootViewController = UIHostingController(rootView: SduiNavigationHost(root: "home") { entry, _ in
            SduiView(document: entry.route == "write" ? write : home)
        })
        window.makeKeyAndVisible()
        defer {
            window.isHidden = true
            window.rootViewController = nil
        }
        let stage = Stage(window: window)
        XCTAssertTrue(stage.wait { stage.element("draft=") != nil && stage.leftmostBarButton != nil }, "画面が開かない（\(presentation)）")
        stage.settle()
        try check(stage)
    }

    /// 窓の中のものを探す・押す。
    @MainActor
    private struct Stage {
        let window: UIWindow

        /// 開いた画面（確認の窓は含めない）。
        var presented: UIViewController? {
            var top = window.rootViewController?.presentedViewController
            while let next = top?.presentedViewController, !(next is UIAlertController) { top = next }
            return top is UIAlertController ? nil : top
        }

        var alert: UIAlertController? {
            var top = window.rootViewController
            while let next = top?.presentedViewController { top = next }
            return top as? UIAlertController
        }

        var bar: UINavigationBar? { (presented ?? window.rootViewController).flatMap { NavigationBarPartsTests.bar(in: $0.view) } }
        var leftmostBarButton: NSObject? { bar.flatMap { NavigationBarPartsTests.leftmostButton(in: $0) } }

        func element(_ label: String) -> NSObject? {
            guard let root = (presented ?? window.rootViewController)?.view else { return nil }
            return AccessibilityTree.element(labeled: label, in: root)
        }

        func tap(_ label: String) { XCTAssertEqual(element(label)?.accessibilityActivate(), true, "\(label) を押せない") }

        /// 閉じる操作をして、出た確認に答える。
        func answer(_ button: String, after leave: () -> Void) throws {
            settle()
            leave()
            XCTAssertTrue(wait { alert != nil && alert?.isBeingPresented == false }, "確認が出ない")
            let shown = try XCTUnwrap(alert)
            XCTAssertEqual(shown.title, "破棄しますか？")
            XCTAssertEqual(shown.message, "消えます")
            XCTAssertEqual(Set(shown.actions.compactMap(\.title)), ["破棄する", "編集に戻る"])
            XCTAssertEqual(shown.actions.first { $0.title == "破棄する" }?.style, .destructive)
            XCTAssertEqual(AccessibilityTree.element(labeled: button, in: shown.view)?.accessibilityActivate(), true, "\(button) を押せない")
            XCTAssertTrue(wait { alert == nil }, "確認が閉じない")
        }

        func wait(seconds: TimeInterval = 5, _ condition: () -> Bool) -> Bool {
            let deadline = Date().addingTimeInterval(seconds)
            while !condition() {
                guard Date() < deadline else { return false }
                RunLoop.main.run(until: Date().addingTimeInterval(0.05))
            }
            return true
        }

        /// 開く・閉じる動きが終わるまで待つ。
        func settle() {
            _ = wait { presented?.transitionCoordinator == nil && window.rootViewController?.transitionCoordinator == nil }
            RunLoop.main.run(until: Date().addingTimeInterval(0.4))
        }
    }
}
