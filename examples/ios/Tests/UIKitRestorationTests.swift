import SduiNative
import SwiftUI
import UIKit
import XCTest

/// UIKit のアプリが `UIHostingController` で載せた画面の `state` を、アプリのシーンの保存（`NSUserActivity`）に入れて戻す。
/// プロセスの作り直しの代わりに、保存した文字列だけを次の画面に渡す（ほかは全部作り直す）。
@MainActor
final class UIKitRestorationTests: XCTestCase {
    override func setUp() async throws {
        try await super.setUp()
        // JSON のボタンを読み上げの操作で押すため、支援の機能が動いていることにする（終わったら戻す）。
        try turnOnAccessibility()
    }

    func testStateComesBackThroughTheScenesActivity() throws {
        let first = SduiSavedState()
        try show(try Self.screen(), saved: first) { window in
            XCTAssertTrue(Self.waitUntil(seconds: 5) { Self.find("0 回", in: window) != nil }, "初めの値で出ない")
            for count in 1 ... 2 {
                try XCTUnwrap(Self.find("足す", in: window)).accessibilityActivate()
                XCTAssertTrue(Self.waitUntil(seconds: 5) { Self.find("\(count) 回", in: window) != nil }, "\(count) 回にならない")
            }
            // シーンの保存は画面が出ている間に呼ばれる。
            XCTAssertEqual(first.text?.contains(#""n":2"#), true, "出ている間の値が入らない: \(first.text ?? "nil")")
        }
        // UIWindowSceneDelegate の stateRestorationActivity(for:) に入れる形。
        let activity = NSUserActivity(activityType: "example.restore")
        activity.addUserInfoEntries(from: ["screen": try XCTUnwrap(first.text, "保存する文字列が無い")])

        let second = SduiSavedState(activity.userInfo?["screen"] as? String)
        try show(try Self.screen(), saved: second) { window in
            XCTAssertTrue(Self.waitUntil(seconds: 5) { Self.find("2 回", in: window) != nil }, "保存した値が戻らない")
        }
        // 同じ入れ物で開き直した画面は、初めの値から始まる。
        try show(try Self.screen(), saved: second) { window in
            XCTAssertTrue(Self.waitUntil(seconds: 5) { Self.find("0 回", in: window) != nil }, "開き直した画面に前の値が残る")
        }
        // サーバが初めの state を変えていれば、戻さない。
        try show(try Self.screen(initial: 5), saved: SduiSavedState(first.text)) { window in
            XCTAssertTrue(Self.waitUntil(seconds: 5) { Self.find("5 回", in: window) != nil }, "変わった画面に前の値が戻る")
        }
    }

    private static func screen(initial: Int = 0) throws -> SduiDocument {
        try SduiDocument.parse(Data("""
        {"version": 1, "state": {"n": \(initial)}, "body": {"type": "column", "children": [
          {"type": "text", "props": {"text": "${state.n} 回"}},
          {"type": "button", "props": {"title": "足す"}, "onTap": [{"type": "setState", "path": "n", "value": "${state.n + 1}"}]}
        ]}}
        """.utf8))
    }

    private static func find(_ label: String, in window: UIWindow) -> NSObject? {
        AccessibilityTree.element(labeled: label, in: window)
    }

    private func show(_ document: SduiDocument, saved: SduiSavedState, _ body: (UIWindow) throws -> Void) throws {
        let scene = try Self.windowScene()
        let window = UIWindow(windowScene: scene)
        window.rootViewController = UIHostingController(rootView: SduiView(document: document, savedState: saved))
        window.makeKeyAndVisible()
        defer {
            window.isHidden = true
            window.rootViewController = nil
        }
        try body(window)
    }
}
