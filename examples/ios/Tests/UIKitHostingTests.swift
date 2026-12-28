@testable import SduiExample
import SduiNative
import SwiftUI
import UIKit
import XCTest

/// 既存の UIKit のアプリに sdui-json-native の画面を 1 つ入れる見本（`CampaignHostViewController`）を、本物の
/// `UINavigationController` で確かめる。Android は `EmbeddedCampaignFragmentTest` が同じ JSON（`embedded-campaign.json`）で見る。
@MainActor
final class UIKitHostingTests: XCTestCase {
    override func setUp() async throws {
        try await super.setUp()
        // JSON のボタンを読み上げの操作で押すため、支援の機能が動いていることにする（終わったら戻す）。
        try turnOnAccessibility()
    }

    /// 積んだ JSON の画面の `navigation` のタイトルとボタンが UIKit のバーに出て、バーのボタンを押すと JSON の `onTap` が走る。
    /// 画面の中のボタンの `back`（`result` 付き）で、UIKit の履歴が 1 つ戻り、開いた画面に結果が届く。
    func testJsonScreenInUIKitNavigationShowsItsBarAndReturnsTheResult() throws {
        let scene = try Self.windowScene()
        let window = UIWindow(windowScene: scene)
        let host = CampaignHostViewController()
        let navigation = UINavigationController(rootViewController: host)
        window.rootViewController = navigation
        window.makeKeyAndVisible()
        defer {
            window.isHidden = true
            window.rootViewController = nil
        }
        host.loadViewIfNeeded()
        XCTAssertEqual(host.resultLabel.text, "まだ応募していません")

        host.openCampaign()
        XCTAssertTrue(Self.waitUntil(seconds: 5) { navigation.viewControllers.count == 2 && navigation.topViewController?.navigationItem.title == "キャンペーン" },
                      "JSON のタイトルがバーに出ない: \(String(describing: navigation.topViewController?.navigationItem.title))")
        // バーのボタン（共有）を押すと、JSON の onTap（setState）が走って本文が変わる。
        XCTAssertTrue(Self.waitUntil(seconds: 5) { AccessibilityTree.element(labeled: "共有", in: navigation.navigationBar) != nil }, "バーに「共有」が無い")
        AccessibilityTree.element(labeled: "共有", in: navigation.navigationBar)?.accessibilityActivate()
        XCTAssertTrue(Self.waitUntil(seconds: 5) { AccessibilityTree.element(labeled: "共有しました", in: window) != nil }, "バーのボタンの onTap が走らない")

        // 画面の中の「応募する」の back（result 付き）で、UIKit の履歴が戻り、結果が開いた画面に届く。
        let apply = try XCTUnwrap(AccessibilityTree.element(labeled: "応募する", in: window), "「応募する」が無い")
        apply.accessibilityActivate()
        XCTAssertTrue(Self.waitUntil(seconds: 5) { navigation.viewControllers.count == 1 && host.resultLabel.text == "応募しました（winter）" },
                      "back で戻らない・結果が届かない: \(navigation.viewControllers.count) \(String(describing: host.resultLabel.text))")
    }
}
