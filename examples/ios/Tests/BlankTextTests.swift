@_spi(Renderer) import SduiNative
import SduiNativeCore
import SwiftUI
import XCTest

/// 空の文字も、その文字の大きさの 1 行分の高さを取る（仕様 13 節の `text`。SwiftUI の空の `Text` は大きさによらず 14）。
/// Compose の同じ確かめは `SduiBlankTextTest`。
@MainActor
final class BlankTextTests: XCTestCase {
    func testBlankTextIsAsTallAsOneLine() throws {
        try turnOnAccessibility()
        let props = [#""fontSize": 11"#, #""fontSize": 30, "fontWeight": "bold""#, #""fontSize": 20, "maxLines": 1"#, #""fontSize": 24, "fontFamily": "serif", "letterSpacing": 4"#]
        let kinds: [(String, (String) -> String)] = [
            ("text", { #""text": "\#($0)""# }),
            ("text", { #""spans": [{"text": "\#($0)"}, {"text": ""}]"# }),
            ("button", { #""title": "\#($0)""# }),
        ]
        var pairs: [String] = []
        for prop in props {
            for (type, text) in kinds {
                let nodes = [("blank", ""), ("line", "A")].map { #"{"type": "\#(type)", "id": "\#($0.0)\#(pairs.count)", "props": {\#(text($0.1)), \#(prop)}}"# }
                pairs.append(nodes.joined(separator: ","))
            }
        }
        let document = try SduiDocument.parse("""
        {"body": {"type": "column", "children": [
          \(pairs.joined(separator: ",")),
          {"type": "column", "onTap": {"type": "back"}, "children": [
            {"type": "text", "props": {"text": ""}}, {"type": "text", "props": {"text": "カード"}}
          ]},
          {"type": "table", "props": {"columns": [""], "header": false, "rows": [[""], ["A"]]}}
        ]}}
        """)
        let recorder = SduiLayoutRecorder()
        try render(view: SduiView(document: document).sduiLayoutRecording(recorder)) { window in
            let card = try waitForElement("カード", in: window)
            let heights = Dictionary(recorder.frames.compactMap { frame in frame.id.map { ($0, frame.bounds.height) } }, uniquingKeysWith: { $1 })
            for index in pairs.indices {
                let line = try XCTUnwrap(heights["line\(index)"])
                XCTAssertEqual(try XCTUnwrap(heights["blank\(index)"]), line, accuracy: 0.5, pairs[index])
            }
            // 空の文字は読み上げない。
            XCTAssertEqual(card.accessibilityLabel, "カード")
            let labels = AccessibilityTree.elements(in: window).filter { !$0.accessibilityTraits.contains(.button) }.map(\.accessibilityLabel)
            XCTAssertEqual(labels, [String?](repeating: "A", count: props.count * 2 + 1))
        }
    }
}
