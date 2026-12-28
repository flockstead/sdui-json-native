import XCTest
@_spi(Renderer) @testable import SduiNativeCore

/// `schema/samples/scopes/let.json`（並べた名前どうしの読み方）。Kotlin 側（`LetTableTest`）と同じ表・同じ判定。
final class LetTableTests: XCTestCase {
    /// `let` を書いた画面の、いちばん外のノードの中から見える `let` と報告。
    @MainActor private func names(_ value: JsonValue, outer: JsonValue?, state: JsonValue?, reports: [String] = []) throws -> (JsonValue?, [String]) {
        let document = try SduiDocument.parse(.object(["body": .object(["type": .string("text"), "let": value])]))
        XCTAssertEqual(document.issues.map(\.key), reports)
        let issues = IssueBox()
        let base = SduiStore(state: state ?? .object([:])).scope()
        let locals: [String: JsonValue] = outer.map { ["let": $0] } ?? [:]
        let found = document.body.innerLocals(base: base, locals: locals, report: { issues.append($0) })["let"]
        return (found, issues.items.map(\.key))
    }

    @MainActor func testTable() async throws {
        let cases = try Samples.rows("scopes/let.json")
        XCTAssertGreaterThan(cases.count, 20)
        for c in cases {
            let name = c["name"]?.stringValue ?? "?"
            let (found, issues) = try names(XCTUnwrap(c["let"], name), outer: c["outer"], state: c["state"], reports: c["reports"]?.arrayValue?.compactMap(\.stringValue) ?? [])
            XCTAssertEqual(found?.canonicalJSON, c["expect"]?.canonicalJSON, name)
            XCTAssertEqual(issues, c["issues"]?.arrayValue?.compactMap(\.stringValue), name)
        }
    }

    /// 名前が長くつながっても、つながった数だけの手間で決まる。
    @MainActor func testLongChain() async throws {
        let count = 20_000
        var value: [String: JsonValue] = ["n0": .number(0)]
        for i in 1..<count { value["n\(i)"] = .string("${let.n\(i - 1) + 1}") }
        let (found, issues) = try names(.object(value), outer: nil, state: nil)
        XCTAssertEqual(issues, [])
        XCTAssertEqual(found?["n\(count - 1)"], .number(Double(count - 1)))
    }

    private func list(_ count: Int) -> JsonValue { .array(Array(repeating: .null, count: count)) }

    /// 並べた名前を読む値は、値の数の上限（100,000）を超えたら null にして報告する。読まない値（state をそのまま読むもの）は数えない。
    @MainActor func testValueLimit() async throws {
        let wrap: JsonValue = ["a": "${state.v}", "b": ["${let.a}"]]
        // 包む配列と中の配列で 2 つ。
        for (count, over) in [(99_997, false), (99_998, false), (99_999, true)] {
            let (found, issues) = try names(wrap, outer: nil, state: ["v": list(count)])
            XCTAssertEqual(issues, over ? ["evaluationStepLimit@body.let.b"] : [], "\(count)")
            XCTAssertEqual(found?["b"] == .null, over, "\(count)")
        }
    }

    /// 並べた名前で 1 段ずつ包むと、深さの上限（512）を超えた名前から null にして報告する。
    @MainActor func testDepthLimit() async throws {
        var deep: JsonValue = 1
        for _ in 0..<511 { deep = .array([deep]) }
        let value: JsonValue = ["base": "${state.v}", "ok": ["${let.base}"], "over": ["${let.ok}"], "after": ["${let.over}"]]
        let (found, issues) = try names(value, outer: nil, state: ["v": deep])
        XCTAssertEqual(issues, ["evaluationStepLimit@body.let.over"])
        XCTAssertEqual(found?["ok"], .array([deep]))
        XCTAssertEqual(found?["over"], .null)
        XCTAssertEqual(found?["after"], [.null])
    }

    /// 1 つずつは収まっても、同じ `let` の合計（値の数・文字列の長さ）で止める。
    @MainActor func testTotalLimit() async throws {
        let both: JsonValue = ["a": "${state.v}", "b": "${let.a}", "c": "${let.a}"]
        for (count, over) in [(49_998, false), (49_999, false), (50_000, true)] {
            let (found, issues) = try names(both, outer: nil, state: ["v": list(count)])
            XCTAssertEqual(issues, over ? ["evaluationStepLimit@body.let.c"] : [], "\(count)")
            XCTAssertEqual(found?["c"] == .null, over, "\(count)")
        }
        for (length, over) in [(499_999, false), (500_000, false), (500_001, true)] {
            let (_, issues) = try names(both, outer: nil, state: ["v": .string(String(repeating: "が", count: length))])
            XCTAssertEqual(issues, over ? ["evaluationStepLimit@body.let.c"] : [], "\(length)")
        }
    }

    /// 倍々に増える値・何段も包む値を書いても、上限で止まって落ちない。
    @MainActor func testGrowingChainsStop() async throws {
        func chain(_ count: Int, _ step: (JsonValue) -> JsonValue) -> JsonValue {
            var value: [String: JsonValue] = ["n0": .number(0)]
            for i in 1..<count { value["n\(i)"] = step(.string("${let.n\(i - 1)}")) }
            return .object(value)
        }
        for value in [chain(200) { .array([$0, $0]) }, chain(20_000) { .array([$0]) }] {
            let (_, issues) = try names(value, outer: nil, state: nil)
            XCTAssertFalse(issues.isEmpty)
            XCTAssertTrue(issues.allSatisfy { $0.hasPrefix("evaluationStepLimit@body.let.n") }, issues.first ?? "")
        }
    }

    /// 外側の同じ名前を包み直す `let` を入れ子にしても、上限で止まる（倍々に増える値・深くなる値）。
    @MainActor func testNestedWrappingStops() async throws {
        var deep: JsonValue = "${let.v}"
        for _ in 0..<300 { deep = .array([deep]) }
        for value in [["${let.v}", "${let.v}"] as JsonValue, deep] {
            var outer: JsonValue?
            var stopped = 0
            for _ in 0..<40 {
                let (found, issues) = try names(["v": value], outer: outer, state: nil)
                XCTAssertTrue(issues.allSatisfy { $0 == "evaluationStepLimit@body.let.v" })
                stopped += issues.count
                outer = found
            }
            XCTAssertGreaterThan(stopped, 0)
        }
    }
}
