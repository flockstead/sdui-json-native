@_spi(Renderer) import SduiNativeCore
import XCTest
@_spi(Renderer) @testable import SduiNative

/// 枠全体を押せるノードの、読み上げでの形（中に操作を持つ部品があるかで分ける）。SwiftUI に依存しないので Linux でも回る。
final class SduiPressReadingTests: XCTestCase {
    private func node(_ json: String) throws -> SduiNode {
        try SduiDocument.parse(Data(#"{"version": 1, "body": \#(json)}"#.utf8)).body
    }

    private func reading(_ json: String, labeled: Bool = false, combined: Bool = false) throws -> SduiPressReading {
        SduiPressReading.of(try node(json), labels: labeled, insideCombined: combined)
    }

    private func card(_ children: String) -> String { #"{"type": "column", "onTap": {"type": "back"}, "children": [\#(children)]}"# }
    private let text = #"{"type": "text", "props": {"text": "か\u3099❤️"}}"#

    func testCardOfTextsIsOneButton() throws {
        XCTAssertEqual(try reading(card(text)), .combined)
        XCTAssertEqual(try reading(card("")), .combined)
        XCTAssertEqual(try reading(card(#"{"type": "row", "children": [\#(text), {"type": "icon", "props": {"name": "star"}}, {"type": "spacer"}]}"#)), .combined)
        // 空の列は、押せないのと同じ。
        XCTAssertEqual(try reading(card(#"{"type": "text", "props": {"text": "a"}, "onTap": []}"#)), .combined)
    }

    func testCardWithAnOperationInsideIsReadInPieces() throws {
        for inner in [
            #"{"type": "button", "props": {"title": "減らす"}}"#,
            #"{"type": "toggle", "props": {"bind": "v"}}"#,
            #"{"type": "text", "props": {"text": "a"}, "onTap": {"type": "back"}}"#,
            #"{"type": "text", "props": {"text": "a"}, "onLongPress": {"type": "back"}}"#,
            #"{"type": "icon", "props": {"name": "star"}, "menu": [{"label": "a"}]}"#,
            #"{"type": "list", "props": {"items": []}, "template": {"type": "text", "props": {"text": "a"}}}"#,
            #"{"type": "appOwned"}"#,
        ] {
            XCTAssertEqual(try reading(card("\(text), \(inner)")), .pieces, inner)
            XCTAssertEqual(try reading(card(#"{"type": "row", "children": [\#(inner)]}"#)), .pieces, inner)
        }
    }

    /// ラベルを書いた枠は、ラベルを読むのでつながない。
    func testLabeledCardIsNotJoined() throws {
        XCTAssertEqual(try reading(card(text), labeled: true), .frame)
    }

    /// 並びの `template` の中も見る。
    func testTemplateIsSearched() throws {
        let row = #"{"type": "row", "props": {"items": [1]}, "onTap": {"type": "back"}, "template": {"type": "button", "props": {"title": "a"}}}"#
        XCTAssertEqual(try reading(row), .pieces)
    }

    /// 払える行のように外側が 1 つの要素にまとめる枠は、中に操作を持つ部品があっても文字をつなぐ（枠の操作が中の操作に置き換わらない）。
    func testCardInsideACombinedRowJoinsItsTexts() throws {
        let button = #"{"type": "button", "props": {"title": "減らす"}}"#
        XCTAssertEqual(try reading(card("\(text), \(text)"), combined: true), .combined)
        XCTAssertEqual(try reading(card("\(text), \(button)"), combined: true), .combined)
        XCTAssertEqual(try reading(card(button), labeled: true, combined: true), .frame)
    }

    func testFrameKeepsItsRole() throws {
        let button = card(#"{"type": "button", "props": {"title": "減らす"}}"#)
        XCTAssertEqual(try reading(#"{"type": "text", "props": {"text": "a"}, "onTap": {"type": "back"}}"#), .frame)
        XCTAssertEqual(try reading(button, labeled: true), .frame)
    }

    func testPieces() throws {
        XCTAssertTrue(SduiPressReading.isPiece(try node(text)))
        XCTAssertFalse(SduiPressReading.isPiece(try node(#"{"type": "text", "props": {"text": "a"}, "onTap": {"type": "back"}}"#)))
        XCTAssertFalse(SduiPressReading.isPiece(try node(#"{"type": "button", "props": {"title": "a"}}"#)))
        XCTAssertFalse(SduiPressReading.isPiece(try node(card(text))))
        XCTAssertFalse(SduiPressReading.isPiece(try node(#"{"type": "appOwned"}"#)))
        // 読み上げの指定を書いた枠は、中と合わせて 1 つ。中に操作があれば、ならない。
        func labeled(_ children: String) throws -> SduiNode {
            try node(#"{"type": "row", "props": {"accessibilityLabel": "評価 4.5"}, "children": [\#(children)]}"#)
        }
        XCTAssertTrue(SduiPressReading.isPiece(try labeled(text)))
        XCTAssertFalse(SduiPressReading.isPiece(try labeled(#"{"type": "button", "props": {"title": "a"}}"#)))
    }
}
