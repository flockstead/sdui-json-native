import SduiNative
import SduiNativeCore
import SwiftUI
import UIKit
import XCTest

/// バーを隠した画面でも、画面の端から払って戻れる（仕様 1.4 節）。指の動きは作れないので、端から払う認識の `delegate` を
/// ライブラリが受け持っているか・離れたら OS に戻すかを見る。OS の `delegate` に「始めてよいか」を聞いても、OS が止めている画面で
/// 「よい」と答える（バーを隠した画面・戻るを隠した画面で、実際の指では払えないのに）ので、OS の側の答えは使わない。
@MainActor
final class SwipeBackTests: XCTestCase {
    func testAScreenWithoutABarCanBeSwipedBack() throws {
        XCTAssertTrue(try ownsTheSwipe(host(#"{"bar": "hidden"}"#)), "バーを隠した画面で払いを受け持っていない")
        XCTAssertFalse(try ownsTheSwipe(host(#"{"title": "二枚目"}"#)), "バーのある画面で OS の払いを替えている")
    }

    /// 戻るを隠した画面と、離れる前の確認が要る画面では、OS に任せたまま（OS が払わせない）。
    func testScreensThatMustNotBeSwipedStayWithTheSystem() throws {
        XCTAssertFalse(try ownsTheSwipe(host(#"{"bar": "hidden", "back": "hidden"}"#)), "戻るを隠した画面で払える")
        let confirm = #"{"when": true, "title": "破棄しますか？", "leave": "破棄", "stay": "戻る"}"#
        XCTAssertFalse(try ownsTheSwipe(host(#"{"bar": "hidden", "confirmLeave": \#(confirm)}"#)), "確認の要る画面で払える")
    }

    /// 積む・戻るを繰り返しても、バーを隠した画面でだけ払いを受け持ち、離れたら OS の `delegate` に戻す。
    func testTheSystemDelegateComesBack() throws {
        let hidden = try SduiDocument.parse(Data(#"{"version": 1, "navigation": {"bar": "hidden"}, "body": {"type": "text", "props": {"text": "a"}}}"#.utf8))
        let shown = try SduiDocument.parse(Data(#"{"version": 1, "navigation": {"title": "b"}, "body": {"type": "text", "props": {"text": "b"}}}"#.utf8))
        var navigator: SduiNavigator?
        let view = SduiNavigationHost(root: "bar") { entry, current in
            let _ = navigator = current
            SduiView(document: entry.route == "hidden" ? hidden : shown)
        }
        try withWindow(view) { window in
            let navigation = try XCTUnwrap(DeviceFlowTests.waitFor(seconds: 10) { Self.navigation(in: window.rootViewController) })
            Self.settle(navigation)
            let swipe = try XCTUnwrap(navigation.interactivePopGestureRecognizer)
            let system = try XCTUnwrap(swipe.delegate)
            for (step, route) in ["hidden", "hidden", "bar", nil, nil, nil].enumerated() {
                let count = navigation.viewControllers.count + (route == nil ? -1 : 1)
                if let route { navigator?.navigate(route) } else { navigator?.back() }
                XCTAssertTrue(DeviceFlowTests.waitUntil(seconds: 10) { navigation.viewControllers.count == count }, "手順 \(step)：画面が移らない")
                Self.settle(navigation)
                let hides = navigation.isNavigationBarHidden
                XCTAssertEqual(hides, [true, true, false, true, true, false][step], "手順 \(step)：バーの出方が違う")
                if hides {
                    XCTAssertEqual(swipe.delegate?.gestureRecognizerShouldBegin?(swipe), true, "手順 \(step)：払えない")
                } else {
                    XCTAssertTrue(swipe.delegate === system, "手順 \(step)：OS の delegate に戻っていない")
                }
            }
        }
    }

    /// 最初の画面の上に、`navigation` を書いた画面を 1 枚積む。
    private func host(_ navigation: String) throws -> some View {
        let home = try SduiDocument.parse(Data("""
        {"version": 1, "body": {"type": "text", "props": {"text": "最初"}, "onAppear": {"type": "navigate", "route": "next"}}}
        """.utf8))
        let next = try SduiDocument.parse(Data("""
        {"version": 1, "navigation": \(navigation), "body": {"type": "text", "props": {"text": "二枚目"}}}
        """.utf8))
        return SduiNavigationHost(root: "home") { entry, _ in SduiView(document: entry.route == "next" ? next : home) }
    }

    /// 2 枚目が出終わったところで、端から払う認識をライブラリが受け持ち、始めてよいと答えるか。
    private func ownsTheSwipe(_ content: some View) throws -> Bool {
        var answer = false
        try withWindow(content) { window in
            let navigation = try XCTUnwrap(DeviceFlowTests.waitFor(seconds: 10) {
                Self.navigation(in: window.rootViewController).flatMap { $0.viewControllers.count == 2 ? $0 : nil }
            }, "2 枚目が積まれない")
            Self.settle(navigation)
            let swipe = try XCTUnwrap(navigation.interactivePopGestureRecognizer)
            let delegate = try XCTUnwrap(swipe.delegate, "端から払う認識に delegate が無い")
            guard String(describing: type(of: delegate)).contains("SduiSwipeBackRelay") else { return }
            answer = swipe.isEnabled && delegate.gestureRecognizerShouldBegin?(swipe) == true
        }
        return answer
    }

    private func withWindow(_ content: some View, _ check: (UIWindow) throws -> Void) throws {
        let scene = try Self.windowScene()
        let window = UIWindow(windowScene: scene)
        window.rootViewController = UIHostingController(rootView: content)
        window.makeKeyAndVisible()
        defer {
            window.isHidden = true
            window.rootViewController = nil
        }
        try check(window)
    }

    /// 移る動きが終わるまで待つ。
    private static func settle(_ navigation: UINavigationController) {
        DeviceFlowTests.waitUntil(seconds: 5) { navigation.transitionCoordinator == nil }
        DeviceFlowTests.wait(seconds: 0.5)
    }

    private static func navigation(in controller: UIViewController?) -> UINavigationController? {
        guard let controller else { return nil }
        return (controller as? UINavigationController) ?? controller.children.lazy.compactMap { navigation(in: $0) }.first
    }
}
