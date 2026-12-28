#if canImport(SwiftUI)
import Foundation
import SwiftUI
import XCTest
@_spi(Renderer) @testable import SduiNative
@_spi(Renderer) @testable import SduiNativeCore

/// `value` で値を映す入力（仕様 13.1 節「サーバの値を映す」）。見せる値の移り変わりはコアの表（`entered-value/basic.json`）で確かめるので、
/// ここではレンダラが列の終わりまで入れた値を見せ、終わったら式の値に戻すことを見る（Compose の `SduiShownValueTest` と同じ項目）。
@MainActor
final class SduiShownInputTests: XCTestCase {
    /// `onChange` が無い（空の）とき、値を映す入力だけを押せない部品にする。`bind` の入力はそのまま。
    func testItIsLockedWithoutOnChange() throws {
        let shows = SduiComponent.toggle(.init(bind: nil, showsValue: true))
        let binds = SduiComponent.toggle(.init(bind: JsonPath(["state", "on"])))
        let list = try XCTUnwrap(try SduiDocument.parse(
            #"{"body":{"type":"toggle","onChange":[{"type":"back"}]}}"#
        ).body.events["onChange"])
        func isDisabled(_ component: SduiComponent) -> Bool? {
            guard case let .toggle(toggle) = component else { return nil }
            return toggle.disabled
        }
        XCTAssertEqual(isDisabled(shows.lockedWhenOnlyShowing(onChange: nil)), true)
        XCTAssertEqual(isDisabled(shows.lockedWhenOnlyShowing(onChange: list)), false)
        XCTAssertEqual(isDisabled(binds.lockedWhenOnlyShowing(onChange: nil)), false)
        XCTAssertFalse(shows.dimsWhenDisabled)
    }

    #if os(macOS)
    /// 列が走っている間は入れた値を見せ、終わったら式の値に戻る。捨てられた値は見せない。
    func testTheEnteredValueIsShownUntilTheListFinishes() async throws {
        let last = Box<SduiInputValue?>(nil)
        let busy = Box(false)
        let accepts = Box(true)
        let runs = Box<[JsonValue]>([])
        let view = SduiShownInput(given: .bool(false), at: "body.props.value", run: { value in
            runs.value.append(value)
            guard accepts.value else { return nil }
            busy.value = true
            return { while busy.value { try? await Task.sleep(for: .milliseconds(5)) } }
        }, content: { input in
            let _ = { last.value = input }()
            Color.clear.frame(width: 1, height: 1)
        })
        let window = openWindow(NSHostingView(rootView: view))
        defer { window.close() }
        try await waitUntil { last.value != nil }
        XCTAssertEqual(last.value?.current, false)

        last.value?.commit(true)
        // 描き直しを待たずに読める。
        XCTAssertEqual(last.value?.latest(), true)
        try await waitUntil { last.value?.current == true }
        accepts.value = false
        last.value?.commit(false)
        XCTAssertEqual(last.value?.latest(), true)
        busy.value = false
        try await waitUntil { last.value?.current == false }
        XCTAssertEqual(runs.value, [true, false])
    }
    #endif

    private func waitUntil(_ condition: @MainActor () -> Bool) async throws {
        for _ in 0..<400 {
            if condition() { return }
            try await Task.sleep(for: .milliseconds(10))
        }
        XCTFail("timed out")
    }
}
#endif
