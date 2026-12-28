import XCTest
@testable import SduiNativeCore

/// `schema/samples/lists/shown.json`。Kotlin 側（`ShownItemsTest`）と同じ表・同じ判定。
final class ShownItemsTests: XCTestCase {
    func testShownTable() throws {
        let cases = try Samples.rows("lists/shown.json")
        for c in cases {
            let name = c["name"]?.stringValue ?? "?"
            let count = Int(try XCTUnwrap(c["count"]?.numberValue, name))
            func numbers(_ key: String) throws -> [Int?] {
                try XCTUnwrap(c[key]?.arrayValue, name).map { $0.numberValue.map { Int($0) } }
            }
            let shown = SduiShownItems(count: count, hidden: Set(try numbers("hidden").compactMap { $0 }))
            XCTAssertEqual(shown.count, count, name)
            XCTAssertEqual(shown.indices, try numbers("indices").compactMap { $0 }, name)
            XCTAssertEqual((0 ..< count).map { shown.endIndex($0) }, try numbers("end"), name)
            XCTAssertEqual((0 ..< count).map { shown.startIndex($0) }, try numbers("start"), name)
            XCTAssertEqual((0 ..< count).filter { shown.isShown($0) }, shown.indices, name)
            for outside in [-1, count] {
                XCTAssertNil(shown.endIndex(outside), name)
                XCTAssertNil(shown.startIndex(outside), name)
            }
        }
    }
}
