#if canImport(SwiftUI)
import SwiftUI
import XCTest
@_spi(Renderer) @testable import SduiNative
@_spi(Renderer) @testable import SduiNativeCore

/// `lineHeightMode`（仕様 12 節）：`box` なら 1 行だけの文字も `lineHeight` の高さにする。Compose の `SduiLineHeightModeTest` と同じ項目。
@MainActor
final class SduiLineHeightModeTests: XCTestCase {
    /// `text`（か `type`）を置いた枠の高さ。
    private func height(_ text: String, _ props: String, type: String = "text") throws -> CGFloat {
        let key = type == "button" ? "title" : "text"
        return try height(node: #"{"type":"\#(type)","id":"t","props":{"\#(key)":"\#(text)","fontSize":13,"padding":0\#(props)}}"#)
    }

    /// `id` が `t` のノードを置いた枠の高さ。
    private func height(node: String) throws -> CGFloat {
        let document = try SduiDocument.parse("""
        {"body":{"type":"column","props":{"width":300,"height":300},"children":[\(node)]}}
        """)
        XCTAssertEqual(document.issues, [])
        let recorder = SduiFrameRecorder()
        let renderer = ImageRenderer(content: SduiView(document: document).environment(\.sduiFrameRecorder, recorder).frame(width: 300, height: 300))
        renderer.scale = 1
        _ = try XCTUnwrap(renderer.cgImage)
        return try XCTUnwrap(recorder.frames["t"]).height
    }

    /// かな・漢字の行は代わりの書体で描かれ、余りを決める書体（SF）の行より 1pt 未満だけ高い（仕様 12 節）。行ごとに 1pt まで許す。
    func testASingleLineIsAsTallAsTheLineHeight() throws {
        let box = #","lineHeight":24,"lineHeightMode":"box""#
        for text in ["BASIC", "フリー", "か\u{3099}❤️"] {
            XCTAssertEqual(try height(text, box), 24, accuracy: 1, text)
        }
        XCTAssertEqual(try height("押す", box, type: "button"), 24, accuracy: 1)
        XCTAssertEqual(try height(#"一\n二"#, box), 48, accuracy: 2)
        // 書体の本来の高さより小さい値は、本来の高さで止める。
        XCTAssertEqual(try height("小さい", #","lineHeight":5,"lineHeightMode":"box""#), try height("小さい", ""), accuracy: 1)
    }

    /// 書かない・`between` は、行と行の間だけを広げる（1 行の文字の高さは変わらない）。`lineHeight` の無い `box` は何もしない。
    func testWithoutTheModeASingleLineKeepsItsHeight() throws {
        let plain = try height("フリー", "")
        for props in [#","lineHeight":40"#, #","lineHeight":40,"lineHeightMode":"between""#, #","lineHeightMode":"box""#] {
            XCTAssertEqual(try height("フリー", props), plain, accuracy: 1, props)
        }
        // 2 行なら、行の間に 1 回だけ足す（上下にも足すと 80 になる）。
        XCTAssertEqual(try height(#"一\n二"#, #","lineHeight":40"#), 40 + plain, accuracy: 2)
    }

    /// 大きい部分のある `spans`・縮めた文字も、1 行なら `lineHeight` の高さ。
    func testSpansAndShrunkTextKeepTheLineHeight() throws {
        let spans = #"{"type":"text","id":"t","props":{"fontSize":13,"lineHeight":40,"lineHeightMode":"box","spans":[{"text":"税込"},{"text":"980","fontSize":26}]}}"#
        XCTAssertEqual(try height(node: spans), 40, accuracy: 1)
        let shrunk = #"{"type":"text","id":"t","props":{"text":"とても長い見出しの文字","fontSize":40,"lineHeight":60,"lineHeightMode":"box","maxLines":1,"minimumScaleFactor":0.3,"width":120}}"#
        XCTAssertEqual(try height(node: shrunk), 60, accuracy: 1)
    }
}
#endif
