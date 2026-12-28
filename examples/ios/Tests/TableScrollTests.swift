import SduiNative
import SwiftUI
import UIKit
import XCTest

/// 折り返せない語の幅が全部は入らない `table` は、数を折らずに中身の幅で並べ、表だけを横に送れる（仕様 13 節の「列の幅」）。
/// Compose の同じ確かめは `SduiTableViewTest`。
@MainActor
final class TableScrollTests: XCTestCase {
    func testTableThatCannotFitItsWordsScrollsSideways() throws {
        let scroll = try XCTUnwrap(sidewaysScroll(prices: ["1980", "2480", "2980", "3480"], width: 220))
        XCTAssertEqual(scroll.bounds.width, 220, accuracy: 0.5)
        XCTAssertGreaterThan(scroll.contentSize.width, 330)
        // 40pt の文字の 1 行（折れれば倍になる）。
        XCTAssertLessThan(scroll.bounds.height, 70)
    }

    func testTableThatFitsDoesNotScroll() throws {
        XCTAssertNil(try sidewaysScroll(prices: ["1980", "2480"], width: 300))
    }

    /// 幅 [width] の表を描き、横に送れるスクロールを返す（無ければ `nil`）。
    private func sidewaysScroll(prices: [String], width: Int) throws -> UIScrollView? {
        let cells = prices.map { "\"\($0)\"" }.joined(separator: ",")
        let columns = prices.map { _ in "\"\"" }.joined(separator: ",")
        let json = """
        {"version": 1, "body": {"type": "column", "children": [
          {"type": "table", "props": {"width": \(width), "fontSize": 40, "cellPadding": 4, "header": false,
            "columns": [\(columns)], "rows": [[\(cells)]]}}
        ]}}
        """
        let document = try SduiDocument.parse(Data(json.utf8))
        let window = UIWindow(windowScene: try Self.windowScene())
        defer { window.isHidden = true }
        window.rootViewController = UIHostingController(rootView: SduiView(document: document))
        window.makeKeyAndVisible()
        Self.wait(seconds: 0.3)
        var stack: [UIView] = [window]
        while let view = stack.popLast() {
            if let scroll = view as? UIScrollView, scroll.contentSize.width > scroll.bounds.width + 1 { return scroll }
            stack += view.subviews
        }
        return nil
    }
}
