import SduiNative
import SwiftUI
import UIKit
import XCTest

/// `calendar` の `labels` の文字は端末の文字の大きさ（Dynamic Type）に合わせて大きくなり、日の丸と重ならないように、その分だけ
/// 升が高くなる（仕様 13.1 節）。前は 10pt のままだった。Compose の同じ確かめは `SduiCalendarLabelTest`。
@MainActor
final class CalendarLabelTests: XCTestCase {
    func testLabelRowGrowsWithTheTextSize() throws {
        let labels = #"{"2026-12-05": "¥12,800"}"#
        let normal = try height(labels: labels, size: .large)
        let large = try height(labels: labels, size: .accessibility2)
        // 5 週分の札の行が、どれも 5pt より大きく伸びる（12pt の行が 2 倍ほどになる）。
        XCTAssertGreaterThan(large - normal, 5 * 5)
    }

    func testWithoutLabelsTheCellsKeepTheirHeight() throws {
        XCTAssertEqual(try height(labels: "{}", size: .large), try height(labels: "{}", size: .accessibility2), accuracy: 0.5)
    }

    /// 日・曜日・月の見出しは丸と升に入る大きさで止める。前はいちばん大きい設定で、10 日から後が「…」になっていた。
    func testNumbersStopGrowingAtTheSizeThatFitsTheCell() throws {
        let capped = try picture(size: .accessibility1)
        XCTAssertEqual(try picture(size: .accessibility5), capped)
        XCTAssertNotEqual(try picture(size: .large), capped)
    }

    private func picture(size: DynamicTypeSize) throws -> Data {
        let renderer = ImageRenderer(content: try view(labels: "{}", size: size).frame(width: 320))
        return try XCTUnwrap(renderer.uiImage?.pngData())
    }

    /// 文字の大きさ [size] で描いた、2026 年 12 月（5 週）の calendar の高さ。
    private func height(labels: String, size: DynamicTypeSize) throws -> CGFloat {
        let host = UIHostingController(rootView: try view(labels: labels, size: size))
        return host.sizeThatFits(in: CGSize(width: 390, height: 2000)).height
    }

    private func view(labels: String, size: DynamicTypeSize) throws -> some View {
        let json = """
        {"version": 1, "state": {"v": "2026-12-05"},
         "body": {"type": "column", "children": [
           {"type": "calendar", "props": {"bind": "v", "today": "2026-12-01", "labels": \(labels)}}
         ]}}
        """
        return SduiView(document: try SduiDocument.parse(Data(json.utf8))).environment(\.dynamicTypeSize, size)
    }
}
