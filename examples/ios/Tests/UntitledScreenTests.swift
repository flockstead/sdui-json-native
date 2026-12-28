@_spi(Renderer) import SduiNative
@_spi(Renderer) import SduiNativeCore
import SwiftUI
import UIKit
import XCTest

/// `navigation` の無い画面（題の無い画面）が、標準のナビゲーションの中でバーの場所をいつも同じだけ空けること（仕様 1.4 節）。
/// 空けたり詰めたりが途中で変わると、別の画面から戻った後に中身が下へずれる。画面に置いた文字の位置を数で見る。
/// Android は、ホストがいつもバーを描くので変わらない（状態の表のテスト `SduiStateKeptTest` が、戻った後の位置を見る）。
@MainActor
final class UntitledScreenTests: XCTestCase {
    /// 開いた直後の位置が、題のある画面と同じ。別の画面・モーダルから戻っても動かない。
    func testCenteredContentStaysWhereTheTitledScreenPutsIt() throws {
        try checkSameAsTitled(body: Self.centered)
    }

    /// 縦の `scroll` の先頭も同じ（大きなタイトルの分の場所も空かない）。
    func testScrolledContentStaysWhereTheTitledScreenPutsIt() throws {
        try checkSameAsTitled(body: Self.scrolled)
    }

    private func checkSameAsTitled(body: String) throws {
        let titled = try positions(Self.title, body: body)
        let untitled = try positions("", body: body)
        XCTAssertEqual(Set(titled.values).count, 1, "題のある画面が動いた：\(titled)")
        XCTAssertEqual(untitled, titled, "題の無い画面の中身の位置が、題のある画面と違う")
    }

    /// アプリが `SduiView` の外でバーを隠した画面では、隠したまま（場所を空けない）。
    func testBarHiddenByTheAppStaysHidden() throws {
        let hidden = try positions("", body: Self.centered, hidesBar: true)
        let titled = try positions(Self.title, body: Self.centered)
        let opened = try XCTUnwrap(hidden["開いた直後"])
        let shown = try XCTUnwrap(titled["開いた直後"])
        XCTAssertLessThan(opened, shown - 10, "アプリが隠したバーの場所が空いた")
        XCTAssertEqual(Set(hidden.values).count, 1, "戻った後に動いた：\(hidden)")
    }

    private static let title = #""navigation": {"title": "題"},"#
    private static let centered = """
    {"type": "stack", "props": {"width": "fill", "height": "fill", "alignment": "center"}, "children": [{"type": "text", "props": {"text": "目印"}}]}
    """
    private static let scrolled = """
    {"type": "scroll", "props": {"width": "fill", "height": "fill"}, "children": [
      {"type": "text", "props": {"text": "目印"}}, {"type": "column", "props": {"width": "fill", "height": 3000}}]}
    """

    /// 目印の文字の縦の位置（開いた直後・積んだ画面から戻った後・モーダルから戻った後）。
    private func positions(_ navigation: String, body: String, hidesBar: Bool = false) throws -> [String: CGFloat] {
        let home = try SduiDocument.parse(Data("""
        {"version": 1, \(navigation) "body": \(body)}
        """.utf8))
        XCTAssertTrue(home.issues.isEmpty, "\(home.issues)")
        let other = try SduiDocument.parse(Data(#"{"version": 1, "body": {"type": "text", "props": {"text": "別の画面"}}}"#.utf8))
        let scene = try Self.windowScene()
        try turnOnAccessibility()
        let kept = Kept()
        let window = UIWindow(windowScene: scene)
        window.rootViewController = UIHostingController(rootView: SduiNavigationHost(root: "home") { entry, navigator in
            let _ = kept.keep(navigator)
            if entry.route == "home" {
                if hidesBar {
                    SduiView(document: home).toolbar(.hidden, for: .navigationBar)
                } else {
                    SduiView(document: home)
                }
            } else {
                SduiView(document: other)
            }
        })
        window.makeKeyAndVisible()
        defer {
            window.isHidden = true
            window.rootViewController = nil
        }

        var found: [String: CGFloat] = [:]
        found["開いた直後"] = try settledPosition(in: window)
        let navigator = try XCTUnwrap(kept.navigator)
        for (name, presentation) in [("積んだ画面から", SduiPresentation.push()), ("モーダルから", .modal())] {
            XCTAssertTrue(navigator.navigate("other", presentation: presentation))
            XCTAssertTrue(
                DeviceFlowTests.waitUntil(seconds: 10) { AccessibilityTree.element(labeled: "別の画面", in: window) != nil }, "\(name)：開かない"
            )
            DeviceFlowTests.wait(seconds: 0.8)
            XCTAssertTrue(navigator.back())
            XCTAssertTrue(
                DeviceFlowTests.waitUntil(seconds: 10) { AccessibilityTree.element(labeled: "別の画面", in: window) == nil }, "\(name)：戻らない"
            )
            found[name] = try settledPosition(in: window)
        }
        return found
    }

    /// 開け閉めの動きが終わって、0.5 秒動かなくなった位置。
    private func settledPosition(in window: UIWindow) throws -> CGFloat {
        let position = { AccessibilityTree.element(labeled: "目印", in: window)?.accessibilityFrame.midY }
        var last = DeviceFlowTests.waitFor(seconds: 10, position)
        var still = 0
        for _ in 0 ..< 50 where still < 5 {
            DeviceFlowTests.wait(seconds: 0.1)
            let now = position()
            still = now != nil && now == last ? still + 1 : 0
            last = now
        }
        return try XCTUnwrap(last, "目印の文字が無い").rounded()
    }

    /// 画面が受け取った、移るための口。
    @MainActor
    private final class Kept {
        private(set) var navigator: SduiNavigator?

        func keep(_ navigator: SduiNavigator) { self.navigator = navigator }
    }
}
