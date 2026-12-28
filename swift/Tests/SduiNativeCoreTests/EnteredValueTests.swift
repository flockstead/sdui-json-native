import XCTest
@_spi(Renderer) @testable import SduiNativeCore

/// `value` で値を映す入力（仕様 13.1 節「サーバの値を映す」）が見せる値。Kotlin と同じ表 `schema/samples/entered-value/basic.json` で確かめる。
final class EnteredValueTests: XCTestCase {
    func testEntersAsInTheTable() throws {
        let file = try XCTUnwrap(try Samples.files("entered-value").first)
        let cases = try Samples.rows(file)
        for c in cases {
            var entered = SduiEnteredValue()
            for (i, step) in (c["steps"]?.arrayValue ?? []).enumerated() {
                let fields = try XCTUnwrap(step.objectValue)
                let value = fields["value"] ?? .null
                switch step["op"]?.stringValue {
                case "moved": entered = entered.moved(value)
                case "released": entered = entered.released()
                case "entered": entered = entered.entered(value, accepted: step["accepted"] == .bool(true))
                case "settled": entered = entered.settled()
                default: XCTFail("unknown op: \(step)")
                }
                // `nil`（式の値を見せる）と `.null`（null を入れた）を分けて比べる。
                let expected: JsonValue? = fields["shown"]
                XCTAssertEqual(entered.shown == nil, expected == nil, "\(c["name"]?.stringValue ?? "?"): step \(i)")
                XCTAssertEqual(entered.shown, expected, "\(c["name"]?.stringValue ?? "?"): step \(i)")
            }
        }
    }
}
