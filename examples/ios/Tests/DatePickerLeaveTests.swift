import SduiNative
import SduiNativeCore
import SwiftUI
import UIKit
import XCTest

/// 日付の暦を開いている間に、遅れて届いた `navigate` で画面が移ったら、暦は閉じて新しい画面が手前に出る（仕様 13.1 節）。
/// Android は `SduiPopupVisibilityTest`（一覧・メニューも見る。iOS のメニューは OS のもので、テストから開けない）。
@MainActor
final class DatePickerLeaveTests: XCTestCase {
    func testTheCalendarClosesWhenTheScreenIsLeft() throws {
        try turnOnAccessibility()
        let scene = try Self.windowScene()
        for (name, route, presentation) in [
            ("別のタブ", "b", SduiPresentation.root), ("積んだ画面", "m", .push()), ("モーダル", "m", .modal()), ("シート", "m", .sheet()),
        ] {
            try check(name, route, presentation, scene)
        }
    }

    private func check(_ name: String, _ route: String, _ presentation: SduiPresentation, _ scene: UIWindowScene) throws {
        let app = try SduiAppDocument.parse(Data("""
        {"version": 1, "tabs": [
          {"id": "a", "label": "A", "icon": "house", "route": "a"}, {"id": "b", "label": "B", "icon": "house", "route": "b"}
        ]}
        """.utf8))
        let screen = try SduiDocument.parse(Data("""
        {"version": 1, "body": {"type": "datePicker", "props": {"bind": "d", "placeholder": "日付"}}}
        """.utf8))
        let other = try SduiDocument.parse(Data(#"{"version": 1, "body": {"type": "text", "props": {"text": "別の画面"}}}"#.utf8))
        var navigator: SduiNavigator?
        let window = UIWindow(windowScene: scene)
        window.rootViewController = UIHostingController(rootView: SduiTabHost(app: app) { entry, current in
            let _ = navigator = current
            SduiView(document: entry.route == "a" ? screen : other)
        })
        window.makeKeyAndVisible()
        defer {
            window.rootViewController?.dismiss(animated: false)
            window.isHidden = true
            window.rootViewController = nil
        }
        let button = DeviceFlowTests.waitFor(seconds: 10) { AccessibilityTree.element(labeled: "日付", in: window) }
        XCTAssertEqual(button?.accessibilityActivate(), true, "\(name)：日付を押せない")
        XCTAssertTrue(DeviceFlowTests.waitUntil(seconds: 10) { Self.presented(window.rootViewController) != nil }, "\(name)：暦が出ない")
        let calendar = Self.presented(window.rootViewController)
        DeviceFlowTests.wait(seconds: 0.8)

        XCTAssertEqual(navigator?.navigate(route, presentation: presentation), true, name)
        XCTAssertTrue(DeviceFlowTests.waitUntil(seconds: 10) { calendar?.presentingViewController == nil }, "\(name)：暦が閉じない")
        XCTAssertTrue(
            DeviceFlowTests.waitUntil(seconds: 10) { AccessibilityTree.element(labeled: "別の画面", in: window) != nil }, "\(name)：新しい画面が出ない"
        )
    }
}
