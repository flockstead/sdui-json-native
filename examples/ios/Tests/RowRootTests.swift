@_spi(Renderer) import SduiNative
import SduiNativeCore
import SwiftUI
import XCTest

/// 作り直しの印（`.id`）を中に持つ部品を、見えている分だけ作る並びの行に置いても、全部の行が描かれるか。
/// 印が行まで漏れると、どの行も同じ印になり、`LazyVStack` が 1 行しか描かない。
@MainActor
final class RowRootTests: XCTestCase {
    /// `async` は、取得の口を渡さないので `error` を描く。
    private static let rows = [
        "pager": #"{"type": "pager", "props": {"items": [1, 2], "height": 40}, "template": {"type": "text", "props": {"text": "a"}}}"#,
        "picker": #"{"type": "picker", "props": {"bind": "p", "options": ["a", "b"]}}"#,
        "slider": #"{"type": "slider", "props": {"bind": "s"}}"#,
        "async": #"{"type": "async", "source": "d", "error": {"type": "text", "props": {"text": "a"}}, "content": {"type": "text", "props": {"text": "a"}}}"#,
        "大きさを決めた async": #"{"type": "async", "source": "d", "props": {"height": 40}, "error": {"type": "text", "props": {"text": "a"}}, "content": {"type": "text", "props": {"text": "a"}}}"#,
    ]

    func testEveryRowIsDrawnWhateverItsRootIs() throws {
        for (name, row) in Self.rows {
            for (type, columns) in [("list", ""), ("grid", #", "columns": 2"#)] {
                let document = try SduiDocument.parse("""
                {"state": {"p": null, "s": 0.5}, "data": {"d": {"request": {}}},
                 "body": {"type": "\(type)", "props": {"items": [1, 2, 3, 4], "height": 400\(columns)}, "template": \(row)}}
                """)
                let recorder = SduiLayoutRecorder()
                try render(view: SduiView(document: document).sduiLayoutRecording(recorder)) { _ in
                    // 行の中身まで見る。async の行の枠だけは、状態が替わるときに古い枠の後始末が新しい枠の記録を消すことがある。
                    let drawn = { Set(recorder.frames.filter { $0.location.hasPrefix("body.template") }.compactMap(\.itemKeys.first)).count }
                    XCTAssertTrue(Self.waitUntil(seconds: 5) { drawn() == 4 }, "\(type) の \(name) の行が 4 行のうち \(drawn()) 行しか描かれない")
                }
            }
        }
    }
}
