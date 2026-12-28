#if canImport(SwiftUI)
@testable import SduiNative
import XCTest

/// SwiftUI の `onAppear`・`onDisappear` と、画面が見える所にあるかから、出入りを決める（``SduiShownLife``）。
@MainActor
final class SduiShownLifeTests: XCTestCase {
    private var log: [String] = []

    private func makeLife() -> SduiShownLife {
        let life = SduiShownLife()
        life.latest = ({ self.log.append("in") }, { self.log.append("out") })
        return life
    }

    private let shown = SduiShownLife.Gate(visible: true, covered: false)
    private let covered = SduiShownLife.Gate(visible: true, covered: true)
    private let hidden = SduiShownLife.Gate(visible: false, covered: false)

    func testAHiddenTabDoesNotAppearUntilItIsSelected() {
        let life = makeLife()
        life.drawn = true
        life.update(hidden)
        XCTAssertEqual(log, [])
        life.update(shown)
        life.update(hidden)
        life.update(shown)
        XCTAssertEqual(log, ["in", "out", "in"])
    }

    func testACoveredScreenDoesNotStartButKeepsRunningUntilItIsGone() {
        let life = makeLife()
        life.drawn = true
        life.update(covered)
        XCTAssertEqual(log, [])
        life.update(shown)
        life.update(covered)
        XCTAssertEqual(log, ["in"], "積む動きの間は出ている")
        life.drawn = false
        life.update(covered)
        XCTAssertEqual(log, ["in", "out"])
    }

    func testComingBackInTheSameTurnIsNotAnExit() {
        let life = makeLife()
        life.drawn = true
        life.update(shown)
        // onDisappear のすぐ後に onAppear が来た（消えたことを見るのは、その後）。
        life.drawn = false
        life.drawn = true
        life.update(shown)
        life.update(life.gate)
        XCTAssertEqual(log, ["in"])
    }
}
#endif
