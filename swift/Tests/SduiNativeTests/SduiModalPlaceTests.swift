import XCTest
@testable import SduiNative

/// 次のモーダルを、並びと、開いているパネルのどちらから出すか。SwiftUI に依存しないので Linux でも回る。
@MainActor
final class SduiModalPlaceTests: XCTestCase {
    private let a = UUID()
    private let b = UUID()

    func testWithoutPanelsTheModalComesFromTheLayer() async {
        var place = SduiModalPlace()
        XCTAssertNil(place.panel(for: 1))
    }

    func testTheModalComesFromTheLastOpenPanel() async {
        var place = SduiModalPlace()
        place.appeared(a) { true }
        XCTAssertEqual(place.panel(for: 1), a)
        place.appeared(b) { true }
        XCTAssertEqual(place.panel(for: 1), a, "出ているモーダルの場所は変えない")
        XCTAssertEqual(place.panel(for: 2), b)
    }

    /// 閉じる `setState` のすぐ後の `navigate` は、まだ消えていないパネルに載せない。
    func testAClosingPanelDoesNotCarryTheModal() async {
        var place = SduiModalPlace()
        place.appeared(a) { true }
        place.appeared(b) { false }
        XCTAssertEqual(place.panel(for: 1), a)
        XCTAssertFalse(place.disappeared(b))
        place = SduiModalPlace()
        place.appeared(a) { false }
        XCTAssertNil(place.panel(for: 1))
    }

    /// モーダルを載せたまま閉じる値になっても、載せたパネルのまま（閉じるのを待つ）。
    func testAPanelThatClosesUnderTheModalStaysItsPlace() async {
        var place = SduiModalPlace()
        var open = true
        place.appeared(a) { open }
        XCTAssertEqual(place.panel(for: 1), a)
        open = false
        XCTAssertEqual(place.panel(for: 1), a)
        XCTAssertNil(place.panel(for: 2))
    }

    /// パネルが画面ごと消えたら、並びから出し直す。
    func testAPanelThatIsGoneGivesTheModalBack() async {
        var place = SduiModalPlace()
        place.appeared(a) { true }
        XCTAssertEqual(place.panel(for: 1), a)
        XCTAssertTrue(place.disappeared(a))
        XCTAssertNil(place.panel(for: 1))
        XCTAssertFalse(place.disappeared(a))
    }

    /// 閉じる途中で開き直した引き出しは、次の中身が出た後に前の中身が消える。
    func testAReopenedPanelIsStillThere() async {
        var place = SduiModalPlace()
        place.appeared(a) { true }
        place.appeared(a) { true }
        XCTAssertFalse(place.disappeared(a))
        XCTAssertEqual(place.panel(for: 1), a)
        XCTAssertTrue(place.disappeared(a))
    }

    /// モーダルを出したときに開いていたパネルは、ほかのパネルがモーダルを出していても残す。後から開いたパネルは待つ。
    func testOnlyPanelsOpenBeforeTheModalStayUnderIt() async {
        var place = SduiModalPlace()
        place.appeared(a) { true }
        place.appeared(b) { true }
        XCTAssertEqual(place.panel(for: 1), b)
        XCTAssertTrue(place.keeps(a, under: 1))
        XCTAssertTrue(place.keeps(b, under: 1))
        XCTAssertFalse(place.keeps(UUID(), under: 1))
        XCTAssertFalse(place.disappeared(a))
        XCTAssertFalse(place.keeps(a, under: 1), "閉じ終えたパネルは、開き直しても待つ")
    }

    /// 閉じる動きの途中でモーダルを出し、その後に開き直したパネルは、モーダルが閉じるまで待つ。
    func testAPanelReopenedWhileClosingWaitsForTheModal() async {
        var place = SduiModalPlace()
        var open = false
        place.appeared(a) { open }
        XCTAssertNil(place.panel(for: 1))
        open = true
        XCTAssertFalse(place.keeps(a, under: 1))
        XCTAssertTrue(place.keeps(a, under: 2))
    }
}
