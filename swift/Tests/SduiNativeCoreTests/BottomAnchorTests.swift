import Foundation
import XCTest
@_spi(Renderer) @testable import SduiNativeCore

/// `schema/samples/lists/bottom-anchor.json`。Kotlin 側（`BottomAnchorTest`）と同じ表・同じ判定。
final class BottomAnchorTests: XCTestCase {
    func testBottomAnchorTable() throws {
        let table = try Samples.table("lists/bottom-anchor.json")
        let rows = try XCTUnwrap(table["atBottom"]?.arrayValue)
        XCTAssertFalse(rows.isEmpty)
        for row in rows {
            let name = row["name"]?.stringValue ?? "?"
            let expected = try XCTUnwrap(row["expected"], "\(name): expected is missing")
            let actual = SduiBottomAnchor.isAtBottom(
                offset: try number(row["offset"], name),
                content: try number(row["content"], name),
                viewport: try number(row["viewport"], name)
            )
            XCTAssertEqual(actual, expected.boolValue, name)
        }
        let cases = try XCTUnwrap(table["cases"]?.arrayValue)
        XCTAssertFalse(cases.isEmpty)
        for c in cases {
            let name = c["name"]?.stringValue ?? "?"
            var anchor = SduiBottomAnchor()
            let steps = c["steps"]?.arrayValue ?? []
            XCTAssertFalse(steps.isEmpty, "\(name): no steps")
            for (i, step) in steps.enumerated() {
                let label = "\(name) step \(i)"
                if let layout = step["layout"] {
                    let count = try XCTUnwrap(layout["count"]?.numberValue, label)
                    let action = anchor.layout(
                        last: layout["last"]?.stringValue,
                        count: Int(count),
                        offset: try number(layout["offset"], label),
                        content: try number(layout["content"], label),
                        viewport: try number(layout["viewport"], label)
                    )
                    XCTAssertEqual(action.rawValue, step["action"]?.stringValue, label)
                } else if let scrolled = step["scrolled"] {
                    anchor.scrolled(
                        offset: try number(scrolled["offset"], label),
                        content: try number(scrolled["content"], label),
                        viewport: try number(scrolled["viewport"], label)
                    )
                } else if let active = step["dragging"]?.boolValue {
                    anchor.dragging(active)
                } else {
                    XCTFail("\(label): unknown step")
                }
                XCTAssertEqual(anchor.atBottom, step["atBottom"]?.boolValue, label)
            }
        }
    }
}
