import SduiNative
import SduiNativeCore
import SwiftUI
import UIKit
import XCTest

/// 控えの画面に指が触れたら、裏で届いた新しい版に替えず、次に表示されたときに替える（docs/spec/screen-loading.md の `fingerDown`）。
/// Compose の同じ確かめは `SduiScreenViewTest`。決まりは共有の表 `screen/load.json` が持つので、ここは指を見つける所だけを確かめる。
@MainActor
final class ScreenUnderFingerTests: XCTestCase {
    func testAScreenUnderAFingerWaitsForTheNextTime() throws {
        let stage = try Stage()
        defer { stage.close() }
        try stage.waitForCached(self)
        XCTAssertTrue(stage.touch(at: CGPoint(x: 100, y: 200), on: stage.screen.view))
        stage.reply()
        Self.wait(seconds: 0.5)
        XCTAssertNotNil(AccessibilityTree.element(labeled: "控え", in: stage.window), "指が触れた画面を替えた")

        stage.tabs.selectedIndex = 1
        Self.wait(seconds: 0.5)
        stage.tabs.selectedIndex = 0
        _ = try waitForElement("新しい版", in: stage.window)
    }

    /// 画面の外と、上に出たほかの画面への指は数えない。
    func testFingersElsewhereDoNotCount() throws {
        for (name, point, view) in [("画面の外", CGPoint(x: 100, y: -50), nil), ("ほかの画面", CGPoint(x: 100, y: 200), UIView())] {
            let stage = try Stage()
            defer { stage.close() }
            try stage.waitForCached(self)
            XCTAssertTrue(stage.touch(at: point, on: view ?? stage.screen.view), name)
            stage.reply()
            _ = try waitForElement("新しい版", in: stage.window)
        }
    }

    /// 控えのある画面と、空の画面のタブ。
    @MainActor
    private struct Stage {
        let window: UIWindow
        let tabs = UITabBarController()
        let screen: UIViewController
        private let fetcher = HeldFetcher()

        init() throws {
            let request = JsonValue.object(["screen": "home"])
            let cache = SduiMemoryScreenCache()
            let written = XCTestExpectation(description: "控えを書く")
            Task {
                await cache.write(request, document: Self.document("控え"))
                written.fulfill()
            }
            XCTAssertEqual(XCTWaiter.wait(for: [written], timeout: 5), .completed)
            screen = UIHostingController(rootView: SduiScreenView(request: request, cache: cache).sduiDataFetcher(fetcher))
            tabs.viewControllers = [screen, UIViewController()]
            window = UIWindow(windowScene: try XCTestCase.windowScene())
            window.rootViewController = tabs
            window.makeKeyAndVisible()
        }

        func waitForCached(_ test: XCTestCase) throws {
            try test.turnOnAccessibility()
            _ = try test.waitForElement("控え", in: window)
        }

        /// 窓に付いた、指を見るだけの認識に、[view] への指を渡す。認識が無ければ偽。
        func touch(at point: CGPoint, on view: UIView) -> Bool {
            let watchers = (window.gestureRecognizers ?? []).filter { $0.delegate.map { String(describing: type(of: $0)) == "Probe" } == true }
            for watcher in watchers { _ = watcher.delegate?.gestureRecognizer?(watcher, shouldReceive: Finger(point: point, on: view)) }
            return !watchers.isEmpty
        }

        /// 待たせている取得に答える。
        func reply() { fetcher.isOpen = true }

        func close() {
            window.isHidden = true
            window.rootViewController = nil
        }

        nonisolated static func document(_ text: String) -> JsonValue {
            .object(["version": 1, "body": .object(["type": "text", "props": .object(["text": .string(text), "width": "fill", "height": "fill"])])])
        }
    }

    /// `isOpen` になるまで待たせる取得。
    private final class HeldFetcher: SduiDataFetcher, @unchecked Sendable {
        private let lock = NSLock()
        private var open = false
        var isOpen: Bool {
            get { lock.withLock { open } }
            set { lock.withLock { open = newValue } }
        }

        func fetch(_ request: JsonValue) async throws -> JsonValue {
            while !isOpen { try await Task.sleep(nanoseconds: 20_000_000) }
            return Stage.document("新しい版")
        }
    }

    private final class Finger: UITouch {
        private let point: CGPoint
        private let touched: UIView

        init(point: CGPoint, on view: UIView) {
            self.point = point
            touched = view
            super.init()
        }

        override var view: UIView? { touched }
        /// 窓の中の場所。
        override func location(in view: UIView?) -> CGPoint { view?.convert(point, from: nil) ?? point }
    }
}
