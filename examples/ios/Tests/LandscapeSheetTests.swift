import SduiNative
import SduiNativeCore
import SwiftUI
import UIKit
import XCTest

/// 横向きの iPhone（高さの狭い画面）で、下から出るシートがシートのまま出ること（仕様 1.5 節）と、日付の暦が最後の週まで
/// 使えること（13.1 節）。端末を回さず、窓の大きさと高さの区分だけを横向きの iPhone に合わせる。
@MainActor
final class LandscapeSheetTests: XCTestCase {
    /// 横向きの iPhone の高さ。幅は、縦向きの端末のままで置ける幅にする。
    private static let size = CGSize(width: 390, height: 340)

    override func setUp() async throws {
        try await super.setUp()
        try turnOnAccessibility()
    }

    /// 何も指定しない SwiftUI のシートは画面いっぱいになる（この窓が横向きの iPhone と同じ条件になっている確かめ）。
    func testAPlainSheetFillsTheScreen() throws {
        try withWindow(PlainSheet()) { window in
            let sheet = try presentedView(in: window)
            XCTAssertEqual(sheet.height, Self.size.height, accuracy: 1, "窓が高さの狭い画面になっていない：\(sheet)")
        }
    }

    func testAPanelStaysASheet() throws {
        try skipOnOldPaths()
        let screen = try SduiDocument.parse(Data("""
        {"version": 1, "state": {"open": true}, "body": {"type": "column", "children": [
          {"type": "panel", "props": {"bind": "open"}, "children": [{"type": "text", "props": {"text": "中身"}}]}
        ]}}
        """.utf8))
        try withWindow(SduiView(document: screen)) { window in
            let sheet = try presentedView(in: window)
            // 掴むところ 48 と 1 行の文字。
            XCTAssertLessThan(sheet.height, 160, "パネルが中身の高さで出ていない：\(sheet)")
            XCTAssertGreaterThan(sheet.minY, Self.size.height / 2, "パネルが下から出ていない：\(sheet)")
        }
    }

    /// 縦向きで開いたパネルを横向きにしても、シートのまま残る（画面いっぱいの重ねに替わると、払って閉じられない）。
    func testAPanelOpenedUprightStaysASheetAfterTurning() throws {
        try skipOnOldPaths()
        guard #available(iOS 17, *) else { throw XCTSkip("高さの区分を替えられない") }
        let screen = try SduiDocument.parse(Data("""
        {"version": 1, "state": {"open": true}, "body": {"type": "column", "children": [
          {"type": "panel", "props": {"bind": "open"}, "children": [{"type": "text", "props": {"text": "中身"}}]}
        ]}}
        """.utf8))
        try withWindow(SduiView(document: screen), upright: true) { window in
            XCTAssertLessThan(try presentedView(in: window).height, 160, "縦向きのパネルが中身の高さで出ていない")
            window.traitOverrides.verticalSizeClass = .compact
            window.frame = CGRect(origin: .zero, size: Self.size)
            window.layoutIfNeeded()
            DeviceFlowTests.wait(seconds: 1)
            let sheet = try presentedView(in: window)
            XCTAssertLessThan(sheet.height, 160, "横向きにしたら中身の高さでなくなった：\(sheet)")
            XCTAssertGreaterThan(sheet.minY, Self.size.height / 2, "横向きにしたら下から出たままでなくなった：\(sheet)")
        }
    }

    /// `navigate` の `modal`・`sheet` も、上に隙間のあるシートのまま出る（画面いっぱいの重ねなら上端が 0）。
    func testModalsStaySheets() throws {
        try skipOnOldPaths()
        let screen = try SduiDocument.parse(Data(#"{"version": 1, "body": {"type": "text", "props": {"text": "中身"}}}"#.utf8))
        for (name, presentation) in [("modal", SduiPresentation.modal()), ("sheet", .sheet())] {
            var navigator: SduiNavigator?
            let host = SduiNavigationHost(root: "home") { _, current in
                let _ = navigator = current
                SduiView(document: screen)
            }
            try withWindow(host) { window in
                XCTAssertTrue(DeviceFlowTests.waitUntil(seconds: 10) { navigator != nil }, "\(name)：最初の画面が出ない")
                XCTAssertEqual(navigator?.navigate("other", presentation: presentation), true, name)
                let sheet = try presentedView(in: window)
                XCTAssertGreaterThan(sheet.minY, 0, "\(name) が画面いっぱいの重ねになった：\(sheet)")
            }
        }
    }

    func testTheCalendarCanReachItsLastWeek() throws {
        // 6 週ある月（2026-08）。
        let screen = try SduiDocument.parse(Data("""
        {"version": 1, "state": {"d": "2026-08-31"}, "body": {"type": "datePicker", "props": {"bind": "d"}}}
        """.utf8))
        try withWindow(SduiView(document: screen)) { window in
            let button = DeviceFlowTests.waitFor(seconds: 10) { AccessibilityTree.element(labeled: "2026-08-31", in: window) }
            XCTAssertEqual(button?.accessibilityActivate(), true, "日付を押せない")
            _ = try presentedView(in: window)
            let picker = try XCTUnwrap(
                DeviceFlowTests.waitFor(seconds: 10) { Self.first(UIDatePicker.self, in: window) }, "暦が無い"
            )
            let frame = picker.convert(picker.bounds, to: window)
            let needed = picker.systemLayoutSizeFitting(UIView.layoutFittingCompressedSize).height
            XCTAssertGreaterThan(needed, 250, "暦の要る高さが測れていない")
            XCTAssertGreaterThanOrEqual(frame.height, needed - 1, "暦が要る高さ（\(needed)）より低い：\(frame)")
            // この高さに、閉じる印と暦の全部は入らない。
            let scroll = try XCTUnwrap(Self.scroll(around: picker), "暦（\(frame)）がスクロールしない")
            XCTAssertGreaterThanOrEqual(scroll.contentSize.height, frame.height, "暦の終わりまでスクロールできない")
        }
    }

    /// 縦向きのシートでは、閉じる印と暦がシートの上に付く（真ん中に浮かない）。
    func testTheCalendarStartsAtTheTopOfTheSheet() throws {
        let screen = try SduiDocument.parse(Data("""
        {"version": 1, "state": {"d": "2026-08-31"}, "body": {"type": "datePicker", "props": {"bind": "d"}}}
        """.utf8))
        try withWindow(SduiView(document: screen), upright: true) { window in
            let button = DeviceFlowTests.waitFor(seconds: 10) { AccessibilityTree.element(labeled: "2026-08-31", in: window) }
            XCTAssertEqual(button?.accessibilityActivate(), true, "日付を押せない")
            let sheet = try presentedView(in: window)
            let picker = try XCTUnwrap(
                DeviceFlowTests.waitFor(seconds: 10) { Self.first(UIDatePicker.self, in: window) }, "暦が無い"
            )
            let frame = picker.convert(picker.bounds, to: window)
            XCTAssertGreaterThan(frame.minY, sheet.minY, "暦がシートの上にはみ出している")
            XCTAssertLessThan(frame.minY - sheet.minY, 100, "暦（\(frame)）がシート（\(sheet)）の上から離れている")
        }
    }

    /// 古い iOS の分岐を通す run では、シートのままにする手段が無い。
    private func skipOnOldPaths() throws {
        try XCTSkipIf(ProcessInfo.processInfo.environment["SDUI_OLD_OS_PATHS"] == "1", "iOS 16.4 より前はシートのままにできない")
    }

    private struct PlainSheet: View {
        @State private var open = true
        var body: some View {
            Color.white.sheet(isPresented: $open) { Text("中身").presentationDetents([.height(100)]) }
        }
    }

    /// `upright` なら、縦向きの iPhone の高さと区分で始める。
    private func withWindow(_ content: some View, upright: Bool = false, _ check: (UIWindow) throws -> Void) throws {
        let scene = try Self.windowScene()
        guard #available(iOS 17, *) else { throw XCTSkip("高さの区分を替えられない") }
        let window = UIWindow(windowScene: scene)
        window.frame = CGRect(origin: .zero, size: upright ? CGSize(width: 390, height: 844) : Self.size)
        window.traitOverrides.verticalSizeClass = upright ? .regular : .compact
        window.rootViewController = UIHostingController(rootView: content)
        window.makeKeyAndVisible()
        defer {
            window.rootViewController?.dismiss(animated: false)
            window.isHidden = true
            window.rootViewController = nil
        }
        try check(window)
    }

    /// 出し終わった重ねの枠（窓の座標）。
    private func presentedView(in window: UIWindow) throws -> CGRect {
        let presented = DeviceFlowTests.waitFor(seconds: 10) { Self.presented(window.rootViewController) }
        let view = try XCTUnwrap(presented?.view, "重ねが出ない")
        DeviceFlowTests.wait(seconds: 1)
        return view.convert(view.bounds, to: window)
    }

    private static func first<T: UIView>(_ type: T.Type, in view: UIView) -> T? {
        (view as? T) ?? view.subviews.lazy.compactMap { first(type, in: $0) }.first
    }

    private static func scroll(around view: UIView) -> UIScrollView? {
        var current = view.superview
        while let next = current {
            if let scroll = next as? UIScrollView { return scroll }
            current = next.superview
        }
        return nil
    }
}
