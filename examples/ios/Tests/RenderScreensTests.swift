import SduiNative
import SwiftUI
import UIKit
import XCTest

/// 乱数の画面を描いて見つけた、落ちる画面を縮めたもの（両 OS 共通の `schema/samples/render/screens.json`。Android は `SduiRenderScreensTest`）を
/// 描き、書いてあるボタンを順に押しても落ちないことを確かめる。落ちたときはテストのプロセスごと止まるので、描く前に名前を書き出す。
@MainActor
final class RenderScreensTests: XCTestCase {
    func testScreensThatOnceCrashedAreDrawn() throws {
        try turnOnAccessibility()
        let scene = try Self.windowScene()
        let screens = try XCTUnwrap(SampleScreens.table("render/screens.json")["screens"]?.arrayValue)
        XCTAssertFalse(screens.isEmpty)
        for screen in screens {
            let name = screen["name"]?.stringValue ?? ""
            print("描く画面：\(name)")
            let document = try SduiDocument.parse(Data(XCTUnwrap(screen["screen"]).canonicalJSON.utf8))
            let window = UIWindow(windowScene: scene)
            window.rootViewController = UIHostingController(rootView: SduiView(document: document))
            window.isHidden = false
            defer {
                window.isHidden = true
                window.rootViewController = nil
            }
            draw(window)
            for tap in screen["taps"]?.arrayValue ?? [] {
                let label = try XCTUnwrap(tap.stringValue)
                let button = DeviceFlowTests.waitFor(seconds: 3) { AccessibilityTree.element(labeled: label, in: window) }
                XCTAssertEqual(button?.accessibilityActivate(), true, "\(name)：「\(label)」を押せない")
                draw(window)
            }
        }
    }

    /// 並べ終わるのを待って、窓を描く。
    private func draw(_ window: UIWindow) {
        DeviceFlowTests.wait(seconds: 0.2)
        window.layoutIfNeeded()
        _ = UIGraphicsImageRenderer(bounds: window.bounds).image { _ in
            window.drawHierarchy(in: window.bounds, afterScreenUpdates: true)
        }
    }
}
