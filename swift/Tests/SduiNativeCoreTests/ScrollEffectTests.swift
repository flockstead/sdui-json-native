import XCTest
@_spi(Renderer) @testable import SduiNativeCore

/// 共有の表 `schema/samples/scroll-effect/transform.json`（`scrollEffect` の見た目の変化）。Kotlin の `ScrollEffectTest` と同じ。
final class ScrollEffectTests: XCTestCase {
    func testTransformTable() throws {
        let rows = try Samples.rows("scroll-effect/transform.json", "rows")
        for row in rows {
            let e = try XCTUnwrap(row["effect"])
            let effect = SduiScrollEffect(
                stretch: e["stretch"]?.boolValue ?? false, parallax: try e["parallax"].map { try number($0) } ?? 0, fade: e["fade"]?.boolValue ?? false
            )
            let actual = effect.transform(
                scrolled: try number(row["scrolled"]), pulled: try number(row["pulled"]), height: try number(row["height"]),
                reduceMotion: try XCTUnwrap(row["reduceMotion"]?.boolValue)
            )
            XCTAssertEqual(actual.scale, try number(row["scale"]), accuracy: 1e-9, "\(row)")
            XCTAssertEqual(actual.translateY, try number(row["translateY"]), accuracy: 1e-9, "\(row)")
            XCTAssertEqual(actual.opacity, try number(row["opacity"]), accuracy: 1e-9, "\(row)")
        }
    }

    /// 共有の表 `schema/samples/scroll-effect/stretch.json`（引き伸ばす子の決め方）。
    func testStretchIndexTable() throws {
        let rows = try Samples.rows("scroll-effect/stretch.json", "rows")
        for row in rows {
            let document = try SduiDocument.parse(try XCTUnwrap(row["document"]))
            let shown = try XCTUnwrap(row["shown"]?.arrayValue).map { $0.boolValue ?? false }
            let refreshes = SduiRefreshRule.of(events: document.body.events, axis: .vertical) == .enabled
            let actual = SduiScrollEffect.stretchIndex(children: document.body.children, shown: { shown[$0] }, refreshes: refreshes)
            let expected: Int? = row["stretchIndex"]?.numberValue.map { Int($0) }
            XCTAssertEqual(actual, expected, "\(row["name"]?.stringValue ?? "")")
        }
    }
}
