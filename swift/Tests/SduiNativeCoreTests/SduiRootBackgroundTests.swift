import XCTest
@testable import SduiNativeCore

/// 画面のいちばん外の背景の色の表 `schema/samples/root-background`。Kotlin の `SduiRootBackgroundTest` と同じ。
final class SduiRootBackgroundTests: XCTestCase {
    func testRootBackgroundTable() throws {
        let cases = try Samples.rows("root-background/cases.json")
        for c in cases {
            let name = c["name"]?.stringValue ?? ""
            let theme = c["theme"].map { SduiTheme.parse($0) { XCTFail("\(name): \($0)") } }
            let document = try SduiDocument.parse(XCTUnwrap(c["document"], name))
            for scheme in [SduiColorScheme.light, .dark] {
                let expected = try XCTUnwrap(c[scheme.rawValue], name).stringValue.map { SduiColor.parse($0) }
                XCTAssertEqual(document.rootBackground(theme: theme, scheme: scheme), expected ?? nil, "\(name) (\(scheme))")
            }
        }
    }
}
