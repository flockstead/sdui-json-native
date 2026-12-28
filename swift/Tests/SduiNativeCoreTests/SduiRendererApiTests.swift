import Foundation
import XCTest
@testable import SduiNativeCore

/// レンダラのための API の印（`@_spi(Renderer)`）が、共有の表 `schema/samples/renderer-api` と同じ型に付いているか。
/// Kotlin の `SduiRendererApiTest` と同じ表を読むので、片方の OS だけ印を付け忘れると赤になる。
final class SduiRendererApiTests: XCTestCase {
    func testMarkedTypesMatchTheSharedTable() throws {
        let table = try Samples.table("renderer-api/marked.json")
        func names(_ key: String) throws -> [String] {
            try XCTUnwrap(table[key]?.arrayValue, key).compactMap(\.stringValue)
        }
        let type = #"(?:@\w+ )*public (?:\w+ )*?(?:struct|enum|class|protocol|actor|typealias) (\w+)"#
        XCTAssertEqual(try declared("^@_spi\\(Renderer\\) " + type), try (names("types") + names("swiftOnly")).sorted())
        XCTAssertEqual(try declared("^" + type), try (names("stable") + names("swiftOnlyStable")).sorted())
        XCTAssertEqual(try declared(#"^ {4}@_spi\(Renderer\) (?:@\w+ )*public (?:\w+ )*?struct (\w+)"#), try names("components").sorted())
        let functions = Set(try declared(#"^ +@_spi\(Renderer\) public (?:static )?(?:func|var) (\w+)"#))
        XCTAssertEqual(Set(try names("functions")).subtracting(functions), [])
    }

    /// コアのソースのうち、`pattern` に当たる宣言の名前。
    private func declared(_ pattern: String) throws -> [String] {
        let sources = Samples.root
            .deletingLastPathComponent() // schema
            .deletingLastPathComponent() // repo root
            .appendingPathComponent("swift/Sources/SduiNativeCore")
        let regex = try NSRegularExpression(pattern: pattern, options: .anchorsMatchLines)
        let files = try XCTUnwrap(FileManager.default.enumerator(at: sources, includingPropertiesForKeys: nil))
        var names: [String] = []
        for case let file as URL in files where file.pathExtension == "swift" {
            let text = try String(contentsOf: file, encoding: .utf8)
            for match in regex.matches(in: text, range: NSRange(text.startIndex..., in: text)) {
                if let range = Range(match.range(at: 1), in: text) { names.append(String(text[range])) }
            }
        }
        return names.sorted()
    }
}
