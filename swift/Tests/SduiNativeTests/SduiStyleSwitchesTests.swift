#if canImport(SwiftUI)
import SwiftUI
import XCTest
@_spi(Renderer) @testable import SduiNative
@_spi(Renderer) @testable import SduiNativeCore

/// スタイルの値が付いたり消えたりしても中身を作り直さないための判定。作り直さないことは iOS の
/// `AccessibilityFrameTests.testSwitchingAStyleDoesNotRecreateTheNode` で確かめる。
final class SduiStyleSwitchesTests: XCTestCase {
    private func switches(_ props: String, theme: String = "{}") throws -> SduiStyleSwitches {
        let document = try SduiDocument.parse(#"{"body": {"type": "column", "props": \#(props)}}"#)
        XCTAssertEqual(document.issues, [])
        return SduiStyleSwitches(props: document.body.propsBinding, theme: SduiTheme.parse(try JsonValue.parse(theme), report: nil))
    }

    func testOnlyKeysThatCanChangeAreKept() throws {
        XCTAssertEqual(try switches("{}"), [])
        // 値がいつも同じノードには、余分なものを掛けない。
        XCTAssertEqual(try switches(##"{"border": {"color": "#FF0000"}, "cornerRadius": 8, "minHeight": 40}"##), [])
        XCTAssertEqual(try switches(#"{"cornerRadius": "${state.a}", "blur": 4, "opacity": "${state.b}"}"#), .corners)
        XCTAssertEqual(try switches(##"{"border": {"color": "#FF0000", "width": "${state.a}"}}"##), .border)
        XCTAssertEqual(try switches(#"{"minHeight": "${state.a}", "offset": "${state.b}"}"#), [.limits, .offset])
        XCTAssertEqual(try switches(#"{"width": "${state.a}"}"#), .width)
        XCTAssertEqual(try switches(#"{"height": "${state.a}"}"#), .height)
        XCTAssertEqual(
            try switches(#"{"accessibilitySelected": "${state.a}", "accessibilityHidden": "${state.b}", "aspectRatio": "${state.c}"}"#),
            [.traits, .aspectRatio]
        )
    }

    func testAStyleChosenByAnExpressionKeepsEveryKeyOfTheTheme() throws {
        let theme = ##"{"styles": {"a": {"shadow": {"blur": 4}}, "b": {"maxWidth": 200, "opacity": 0.5}}}"##
        XCTAssertEqual(try switches(#"{"style": "@style/a"}"#, theme: theme), [])
        XCTAssertEqual(try switches(##"{"style": "${state.on ? '@style/a' : '@style/b'}"}"##, theme: theme), [.shadow, .limits])
    }

    /// 切り抜きは、消える動きの間（量が 0 になるまで）続け、切らないときは枠の外の中身も残す。
    func testTheClipLastsUntilTheAnimationEnds() {
        let rect = CGRect(x: 0, y: 0, width: 100, height: 40)
        let square = SduiCornerShape(nil, rightToLeft: false)
        var shape = SduiClipShape(shape: square, enabled: true)
        XCTAssertEqual(shape.path(in: rect).boundingRect, rect)
        shape.animatableData = AnimatablePair(shape.animatableData.first, 0.5)
        XCTAssertEqual(shape.path(in: rect).boundingRect, rect)
        shape.animatableData = SduiClipShape(shape: square, enabled: false).animatableData
        XCTAssertTrue(shape.path(in: rect).boundingRect.contains(rect.insetBy(dx: -1000, dy: -1000)))
    }
}
#endif
