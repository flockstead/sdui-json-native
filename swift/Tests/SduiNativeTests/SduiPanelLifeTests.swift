import XCTest
@testable import SduiNative

/// パネルの `onAppear`・`onDisappear` を、中身の描画の出入りから決める。SwiftUI に依存しないので Linux でも回る。
final class SduiPanelLifeTests: XCTestCase {
    private let none = SduiPanelLife.Events()
    private let shows = SduiPanelLife.Events(shows: true)
    private let hides = SduiPanelLife.Events(hides: true)
    private let a = UUID()
    private let b = UUID()

    func testOpensAndCloses() {
        var life = SduiPanelLife()
        for id in [a, b] {
            XCTAssertEqual(life.appeared(id), shows)
            XCTAssertTrue(life.disappeared(id))
            XCTAssertEqual(life.settled(), hides)
            XCTAssertEqual(life.settled(), none, "2 回は走らせない")
        }
    }

    /// 開いてすぐ中身が作り直されても、開いたまま。
    func testRemadeContentIsNotAnotherOpening() {
        var life = SduiPanelLife()
        life.nextOpening()
        XCTAssertEqual(life.appeared(a), shows)
        XCTAssertTrue(life.disappeared(a))
        XCTAssertEqual(life.appeared(b), none)
        XCTAssertEqual(life.settled(), none, "待つ間に出直した")
        // 前の中身が消える前に、次の中身が出る順でも同じ。
        XCTAssertEqual(life.appeared(a), none)
        XCTAssertFalse(life.disappeared(b))
        XCTAssertTrue(life.disappeared(a))
        XCTAssertEqual(life.settled(), hides)
    }

    /// 出ていない中身が消えたと知らされても（出ている中身の前でも後でも）、何もしない。
    func testContentThatNeverAppearedDoesNotClose() {
        var life = SduiPanelLife()
        XCTAssertFalse(life.disappeared(b))
        XCTAssertEqual(life.settled(), none)
        XCTAssertEqual(life.appeared(a), shows)
        XCTAssertFalse(life.disappeared(b))
        XCTAssertEqual(life.settled(), none)
        XCTAssertTrue(life.disappeared(a))
        XCTAssertEqual(life.settled(), hides)
    }

    /// 閉じる動きの途中で開き直したら、閉じて、もう一度開いたとする。
    func testReopeningWhileClosingIsAnotherOpening() {
        var life = SduiPanelLife()
        XCTAssertEqual(life.appeared(a), shows)
        life.nextOpening()
        XCTAssertEqual(life.appeared(b), SduiPanelLife.Events(hides: true, shows: true))
        XCTAssertFalse(life.disappeared(a))
        XCTAssertTrue(life.disappeared(b))
        XCTAssertEqual(life.settled(), hides)
    }

    /// 閉じ終えてすぐ（消えたのを待つ間に）開き直しても、もう一度開いたとする。
    func testReopeningRightAfterClosingIsAnotherOpening() {
        var life = SduiPanelLife()
        XCTAssertEqual(life.appeared(a), shows)
        life.nextOpening()
        XCTAssertTrue(life.disappeared(a))
        XCTAssertEqual(life.appeared(b), SduiPanelLife.Events(hides: true, shows: true))
        XCTAssertEqual(life.settled(), none)
    }
}
