import SduiNative
import SduiNativeCore
import SwiftUI
import UIKit
import XCTest

/// `pager` が値に合わせて動いている間は、指を受けない（仕様 14.3 節）。途中で触ると、見えているページと番号がずれたままになるため。
@MainActor
final class PagerTouchTests: XCTestCase {
    func testThePagerIgnoresTouchesWhileTheValueMovesIt() throws {
        try turnOnAccessibility()
        let json = #"""
        {"state":{"page":0,"rows":["a","b","c"]},"body":{"type":"column","children":[
          {"type":"button","props":{"title":"次へ"},"onTap":{"type":"setState","path":"page","value":"${state.page + 1}"}},
          {"type":"pager","props":{"items":"${state.rows}","bind":"page","width":"fill","height":300},
           "template":{"type":"text","props":{"text":"頁${item}"}}}]}}
        """#
        try render(view: SduiView(document: try SduiDocument.parse(json))) { window in
            let frame = try waitForElement("頁a", in: window).accessibilityFrame
            let point = CGPoint(x: window.bounds.midX, y: frame.minY + 100)
            @MainActor func touchable() -> Bool {
                var view = window.hitTest(point, with: nil)
                while let current = view, !(current is UIScrollView) { view = current.superview }
                return view != nil
            }
            XCTAssertTrue(Self.waitUntil(seconds: 5) { touchable() }, "動いていないのに指を受けない")
            let button = try waitForElement("次へ", in: window)
            XCTAssertTrue(button.accessibilityActivate())
            XCTAssertTrue(Self.waitUntil(seconds: 2) { !touchable() }, "動いている間も指を受ける")
            XCTAssertTrue(Self.waitUntil(seconds: 5) { touchable() }, "動き終わっても指を受けない")
            let shown = try waitForElement("頁b", in: window).accessibilityFrame
            XCTAssertEqual(shown.minX, frame.minX, accuracy: 1)
        }
    }
}
