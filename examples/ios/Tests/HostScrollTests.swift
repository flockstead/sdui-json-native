import SduiNative
import SduiNativeCore
import SwiftUI
import UIKit
import XCTest

/// アプリの縦に流れる画面の中に置いた画面（docs/guide/coexistence.md「アプリの画面の一部に埋める」）。`column` の中の `list`・`scroll` が
/// 高さ 0 につぶれず、中身の高さを取る（Android は SduiHostScrollTest）。
@MainActor
final class HostScrollTests: XCTestCase {
    func testAListAndAScrollKeepTheirHeightInAScrollView() throws {
        try turnOnAccessibility()
        let list = #"{"type": "list", "props": {"items": "${state.rows}"}, "template": {"type": "text", "props": {"text": "${item}", "width": 50, "height": 40}}}"#
        let scroll = #"{"type": "scroll", "children": [{"type": "text", "props": {"text": "あ", "width": 50, "height": 40}}, {"type": "text", "props": {"text": "い", "width": 50, "height": 40}}]}"#
        for (name, inner) in [("list", list), ("scroll", scroll)] {
            let source = """
            {"state": {"rows": ["あ", "い"]}, "body": {"type": "column", "children": [
              {"type": "text", "props": {"text": "見出し"}}, \(inner), {"type": "text", "props": {"text": "終わり", "height": 40}}]}}
            """
            let document = try SduiDocument.parse(Data(source.utf8))
            try render(view: ScrollView { VStack { SduiView(document: document) } }) { window in
                @MainActor func middle(_ label: String) -> CGFloat? {
                    AccessibilityTree.element(labeled: label, in: window)?.accessibilityFrame.midY
                }
                // `scroll` は子を 1 つずつ組み足すので、並びが落ち着くまで待つ。
                @MainActor func height() -> CGFloat? {
                    guard let first = middle("あ"), let last = middle("終わり") else { return nil }
                    return last - first
                }
                Self.waitUntil(seconds: 5) { height().map { abs($0 - 80) <= 1 } ?? false }
                XCTAssertEqual(try XCTUnwrap(height(), name), 80, accuracy: 1, name)
            }
        }
    }
}
