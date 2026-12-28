@testable import SduiExample
import SwiftUI
import UIKit
import XCTest

/// 利用ガイドの「2 画面の小さなアプリ」（`docs/guide/small-app.md`）のコードが、そのまま動くこと。Android は `GuideBeansAppTest`。
@MainActor
final class GuideBeansAppTests: XCTestCase {
    override func setUp() async throws {
        try await super.setUp()
        // JSON のボタンを読み上げの操作で押すため、支援の機能が動いていることにする（終わったら戻す）。
        try turnOnAccessibility()
    }

    func testOpensTheDetailAndComesBack() throws {
        let scene = try Self.windowScene()
        let window = UIWindow(windowScene: scene)
        let root = UIHostingController(rootView: GuideBeansApp())
        window.rootViewController = root
        window.makeKeyAndVisible()
        defer {
            window.isHidden = true
            window.rootViewController = nil
        }
        let shows = { (label: String) in AccessibilityTree.element(labeled: label, in: window) }
        // 行は、名前と値段をまとめて 1 つの要素になる。
        let row = { AccessibilityTree.first(in: window) { $0.accessibilityLabel?.hasPrefix("浅煎りエチオピア") == true } }
        XCTAssertTrue(DeviceFlowTests.waitUntil(seconds: 20) { row() != nil }, "一覧が出ない")
        try XCTUnwrap(row()).accessibilityActivate()
        // 詳細の値と、アプリの部品。
        for label in ["花のような香りです。", "評価 5 点中 4 点"] {
            XCTAssertTrue(DeviceFlowTests.waitUntil(seconds: 20) { shows(label) != nil }, "「\(label)」が出ない")
        }
        try XCTUnwrap(shows("一覧に戻る")).accessibilityActivate()
        XCTAssertTrue(DeviceFlowTests.waitUntil(seconds: 20) { shows("花のような香りです。") == nil }, "一覧に戻らない")
    }
}
