import SduiNative
import SwiftUI
import UIKit
import XCTest

/// 並べ方を決める指定（折り返し・高さ・並べ替え）を式で替えても、子を作り直さない（中の `onAppear` は 1 回だけ走る。入力中の欄の
/// フォーカス・中のスクロールの位置が残る）。両 OS 共通の表 `schema/samples/state-kept/rearranges.json`（Android は `SduiRearrangeTest`）。
@MainActor
final class RearrangeTests: XCTestCase {
    func testRearrangingDoesNotRecreateTheChildren() throws {
        try turnOnAccessibility()
        let scene = try Self.windowScene()
        let cases = try XCTUnwrap(SampleScreens.table("state-kept/rearranges.json")["cases"]?.arrayValue)
        XCTAssertFalse(cases.isEmpty)
        for row in cases {
            let name = row["name"]?.stringValue ?? ""
            let value = try XCTUnwrap(row["value"]).canonicalJSON
            for (from, to) in [("null", value), (value, "null")] {
                let json = try """
                {"version": 1, "state": \(XCTUnwrap(row["state"]).canonicalJSON), "body": {"type": "column", "props": {"padding": 60}, "children": [
                  \(XCTUnwrap(row["node"]).canonicalJSON), {"type": "text", "props": {"text": "on=${state.on} count=${state.count}"}}
                ]}}
                """
                .replacingOccurrences(of: "\"FROM\"", with: from).replacingOccurrences(of: "\"TO\"", with: to)
                let document = try SduiDocument.parse(json)
                XCTAssertEqual(document.issues, [], name)
                let window = UIWindow(windowScene: scene)
                window.rootViewController = UIHostingController(rootView: SduiView(document: document))
                window.isHidden = false
                defer {
                    window.isHidden = true
                    window.rootViewController = nil
                }
                let shown = DeviceFlowTests.waitFor(seconds: 5) { Self.count(in: window) }
                XCTAssertNotNil(shown, "\(name)：\(from) → \(to) で値が替わらない")
                // 作り直していれば、替わった後の描画でもう一度数える。
                RunLoop.main.run(until: Date().addingTimeInterval(0.3))
                XCTAssertEqual(Self.count(in: window), "on=true count=1", "\(name)：\(from) → \(to) で子を作り直した")
            }
        }
    }

    private static func count(in window: UIWindow) -> String? {
        AccessibilityTree.first(in: window) { $0.accessibilityLabel?.hasPrefix("on=true") == true }?.accessibilityLabel
    }
}
