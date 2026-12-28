import XCTest
@_spi(Renderer) @testable import SduiNativeCore

/// `schema/samples/leave/walks.json`。Kotlin 側（`LeaveGuardTest`）と同じ表・同じ判定。画面の配管が本当にこの判定を通すかは、
/// 画面のテスト（`SduiNavigationHostTests`、Kotlin は `SduiLeaveWalkTest`）が同じ表で確かめる。
final class LeaveGuardTests: XCTestCase {
    private var stack = SduiNavigationStack(root: "home")
    private var leaveGuard = SduiLeaveGuard()

    func testWalks() throws {
        let cases = try Samples.files("leave").flatMap { try Samples.rows($0) }
        XCTAssertGreaterThan(cases.count, 10, "leave tables are missing")
        for c in cases {
            let name = try XCTUnwrap(c["name"]?.stringValue)
            stack = SduiNavigationStack(root: "home")
            leaveGuard = SduiLeaveGuard()
            for step in try XCTUnwrap(c["steps"]?.arrayValue, name) {
                let operation = try XCTUnwrap(step["do"]?.arrayValue, name)
                try run(operation)
                leaveGuard.keep(Set(stack.entries.map(\.id)))
                let at = "\(name): \(operation.map(\.canonicalJSON))"
                XCTAssertEqual(step["stack"]?.arrayValue?.map(\.stringValue), stack.entries.map { Optional($0.route) }, at)
                XCTAssertEqual(step["asks"]?.stringValue, leaveGuard.asking?.confirm.title, at)
            }
        }
    }

    /// 最初の画面は閉じられないので確かめない。履歴から消えた画面の確認は捨てる。
    func testTheFirstScreenAndClosedScreens() {
        let confirm = SduiNavigationBar.ConfirmLeave(title: "題", leave: "破棄", stay: "続ける")
        stack.push("a")
        leaveGuard.set(0, confirm)
        leaveGuard.set(1, confirm)
        XCTAssertFalse(leaveGuard.askToClose(0, stack))
        leaveGuard.keep([0])
        XCTAssertEqual(leaveGuard.confirm(0), confirm)
        XCTAssertNil(leaveGuard.confirm(1))
    }

    private func run(_ operation: [JsonValue]) throws {
        let route = operation.dropFirst().first?.stringValue ?? ""
        let top = try XCTUnwrap(stack.entries.last).id
        switch operation.first?.stringValue {
        case "open":
            XCTAssertTrue(try stack.navigate(route, presentation: presentation(operation[2].stringValue)))
        case "confirm":
            let entry = try XCTUnwrap(stack.entries.last { $0.route == route })
            leaveGuard.set(entry.id, operation[2].boolValue == true ? .init(title: route, leave: "破棄", stay: "続ける") : nil)
        case "button":
            close(top)
        case "sheetDown":
            close(try XCTUnwrap(stack.layers.last?.first).id)
        case "systemBack":
            let sheets = stack.sheetLayers
            close(sheets.count > 1 ? try XCTUnwrap(sheets.last?.first).id : top)
        case "history":
            close(stack.entries[Int(try XCTUnwrap(operation[1].numberValue)) + 1].id)
        case "reselect":
            if !leaveGuard.askToReturn(stack) { stack.pop(to: stack.entries[0].id) }
        case "back":
            XCTAssertTrue(stack.back())
        case "stay":
            leaveGuard.answer()
        case "leave":
            XCTAssertTrue(stack.close(try XCTUnwrap(leaveGuard.asking, "nothing is asked").id))
            leaveGuard.answer()
        default:
            XCTFail("unknown operation: \(operation.map(\.canonicalJSON))")
        }
    }

    /// 利用者の操作。確認が要れば出し、要らなければ閉じる。
    private func close(_ id: Int) {
        if !leaveGuard.askToClose(id, stack) { stack.close(id) }
    }

    private func presentation(_ name: String?) throws -> SduiPresentation {
        switch name {
        case "push": .push()
        case "modal": .modal()
        case "sheet": .sheet()
        case "root": .root
        default: throw UnknownPresentation(name: name)
        }
    }

    private struct UnknownPresentation: Error { let name: String? }
}
