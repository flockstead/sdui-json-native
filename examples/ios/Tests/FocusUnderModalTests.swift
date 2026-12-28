import SduiNative
import SduiNativeCore
import SwiftUI
import UIKit
import XCTest

/// 上にモーダル・シートを開いている間に届いた `focus` は、下の画面の見えない欄に移さない。閉じた画面の結果を受け取った `focus` は移す
/// （仕様 9 節。表 `schema/samples/hidden/table.json` は移らないことだけを見る）。
@MainActor
final class FocusUnderModalTests: XCTestCase {
    func testFocusWaitsForTheScreenToComeBack() throws {
        try turnOnAccessibility()
        let scene = try Self.windowScene()
        for presentation in ["modal", "sheet"] { try check(presentation, scene) }
    }

    private func check(_ presentation: String, _ scene: UIWindowScene) throws {
        let home = try SduiDocument.parse(Data("""
        {"version": 1, "body": {"type": "column", "children": [
          {"type": "button", "props": {"title": "開く"}, "onTap": [
            {"type": "navigate", "route": "other", "presentation": "\(presentation)", "onResult": {"type": "focus", "target": "f"}},
            {"type": "request", "request": {"path": "wait"}}, {"type": "focus", "target": "f"}
          ]},
          {"type": "textField", "id": "f", "props": {"bind": "q"}}
        ]}}
        """.utf8))
        let other = try SduiDocument.parse(Data("""
        {"version": 1, "body": {"type": "button", "props": {"title": "決める"}, "onTap": {"type": "back", "result": 1}}}
        """.utf8))
        let window = UIWindow(windowScene: scene)
        window.rootViewController = UIHostingController(rootView: SduiNavigationHost(root: "home") { entry, _ in
            SduiView(document: entry.route == "home" ? home : other)
        }.sduiDataFetcher(SlowFetcher()))
        window.makeKeyAndVisible()
        defer {
            window.endEditing(true)
            window.rootViewController?.dismiss(animated: false)
            window.isHidden = true
            window.rootViewController = nil
        }
        try press("開く", presentation, window)
        let decide = DeviceFlowTests.waitFor(seconds: 10) { AccessibilityTree.element(labeled: "決める", in: window) }
        XCTAssertNotNil(decide, "\(presentation)：画面が開かない")
        // 開いた後に返事が届き、待ち直しも終わる長さ。
        DeviceFlowTests.wait(seconds: 2.5)
        XCTAssertFalse(Self.isEditing(window), "\(presentation)：見えない欄に入力を始めた")
        try press("決める", presentation, window)
        XCTAssertTrue(DeviceFlowTests.waitUntil(seconds: 10) { Self.isEditing(window) }, "\(presentation)：戻った後の focus が効かない")
    }

    private func press(_ label: String, _ name: String, _ window: UIWindow) throws {
        let button = DeviceFlowTests.waitFor(seconds: 10) { AccessibilityTree.element(labeled: label, in: window) }
        XCTAssertTrue(try XCTUnwrap(button, "\(name)：「\(label)」が無い").accessibilityActivate(), "\(name)：「\(label)」を押せない")
    }

    private static func isEditing(_ view: UIView) -> Bool {
        view is UITextField && view.isFirstResponder || view.subviews.contains { isEditing($0) }
    }
}

private struct SlowFetcher: SduiDataFetcher {
    func fetch(_: JsonValue) async throws -> JsonValue {
        try await Task.sleep(nanoseconds: 1_500_000_000)
        return .null
    }
}
