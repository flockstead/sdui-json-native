#if canImport(SwiftUI)
import SwiftUI
import XCTest
@_spi(Renderer) @testable import SduiNative
@_spi(Renderer) @testable import SduiNativeCore

/// `rotation`（仕様 12 節）：並びの大きさは変えず、描く所だけを枠の真ん中を中心に回す。Compose の `SduiRotationTest` と同じ値。
/// 押せる所・読み上げの枠は iOS の `AccessibilityFrameTests` で確かめる。
@MainActor
final class SduiRotationTests: XCTestCase {
    /// 300×300 の画面に描き、`tag`・`next` の並びの枠と、黒い画素を囲む四角を返す。
    private func draw(_ children: String, state: String = "{}", direction: LayoutDirection = .leftToRight) throws -> (frames: [String: CGRect], ink: CGRect) {
        let document = try SduiDocument.parse("""
        {"state":\(state),"body":{"type":"column","props":{"width":300,"height":300,"background":"#FFFFFF"},"children":[\(children)]}}
        """)
        XCTAssertEqual(document.issues, [])
        let recorder = SduiFrameRecorder()
        let renderer = ImageRenderer(
            content: SduiView(document: document).environment(\.sduiFrameRecorder, recorder)
                .environment(\.layoutDirection, direction).frame(width: 300, height: 300)
        )
        renderer.scale = 1
        let image = try XCTUnwrap(renderer.cgImage)
        let width = image.width, height = image.height
        var pixels = [UInt8](repeating: 0, count: width * height * 4)
        try pixels.withUnsafeMutableBytes { bytes in
            let context = try XCTUnwrap(CGContext(
                data: bytes.baseAddress, width: width, height: height, bitsPerComponent: 8, bytesPerRow: width * 4,
                space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
            ))
            context.draw(image, in: CGRect(x: 0, y: 0, width: width, height: height))
        }
        var ink = CGRect.null
        for y in 0..<height {
            for x in 0..<width where pixels[(y * width + x) * 4 + 3] > 200 && pixels[(y * width + x) * 4] < 64 {
                ink = ink.union(CGRect(x: x, y: y, width: 1, height: 1))
            }
        }
        return (recorder.frames, ink)
    }

    private func assertRect(_ actual: CGRect, _ expected: CGRect, _ message: String, line: UInt = #line) {
        for (a, e) in [(actual.minX, expected.minX), (actual.minY, expected.minY), (actual.maxX, expected.maxX), (actual.maxY, expected.maxY)] {
            XCTAssertEqual(a, e, accuracy: 1, "\(message)（\(actual)）", line: line)
        }
    }

    private func tag(_ props: String) -> String {
        """
        {"type":"column","props":{"padding":{"top":100,"start":100}},"children":[
          {"type":"stack","id":"tag","props":{"width":100,"height":20,"background":"#000000",\(props)}},
          {"type":"stack","id":"next","props":{"width":10,"height":10}}]}
        """
    }

    func testTurnsTheDrawingButNotTheLayout() throws {
        let drawn = try draw(tag(#""rotation":90"#))
        assertRect(try XCTUnwrap(drawn.frames["tag"]), CGRect(x: 100, y: 100, width: 100, height: 20), "並びの枠")
        XCTAssertEqual(try XCTUnwrap(drawn.frames["next"]).minY, 120, accuracy: 1)
        assertRect(drawn.ink, CGRect(x: 140, y: 60, width: 20, height: 100), "描く所")
    }

    /// `offset` は傾きの外（ずらす向きは回らない）。
    func testTheOffsetIsNotTurned() throws {
        let drawn = try draw(tag(#""rotation":90,"offset":{"x":30}"#))
        assertRect(drawn.ink, CGRect(x: 170, y: 60, width: 20, height: 100), "描く所")
    }

    /// 立てた大きさの `stack` に `center` で入れて回せば、立てた大きさの場所を取る（仕様 12 節の縦の札の書き方）。
    func testATagInAStandingStackTakesTheTurnedSize() throws {
        let drawn = try draw("""
        {"type":"row","children":[
          {"type":"stack","props":{"width":20,"height":100,"alignment":"center"},"children":[
            {"type":"stack","props":{"width":100,"height":20,"background":"#000000","rotation":90}}]},
          {"type":"stack","id":"next","props":{"width":10,"height":10}}]}
        """)
        assertRect(drawn.ink, CGRect(x: 0, y: 0, width: 20, height: 100), "描く所")
        XCTAssertEqual(try XCTUnwrap(drawn.frames["next"]).minX, 20, accuracy: 1)
    }

    /// 右から左の画面でも時計回り。書き始め（右の端）の札は、90 度回すと下へ来る。
    func testRightToLeftKeepsTheDirectionOfTheTurn() throws {
        func turned(_ rotation: Int) throws -> CGRect {
            try draw("""
            {"type":"column","props":{"width":300,"height":300,"padding":{"top":100},"alignment":"center"},"children":[
              {"type":"stack","props":{"width":200,"height":20,"alignment":"start","rotation":\(rotation)},"children":[
                {"type":"stack","props":{"width":40,"height":20,"background":"#000000"}}]}]}
            """, direction: .rightToLeft).ink
        }
        assertRect(try turned(0), CGRect(x: 210, y: 100, width: 40, height: 20), "回す前は右の端")
        assertRect(try turned(90), CGRect(x: 140, y: 170, width: 20, height: 40), "右の端の札")
    }

    /// 円の進み具合は、右から左の画面でも真上から時計回り。4 分の 1 なら右上だけを塗る（Compose と同じ）。
    func testTheProgressRingStartsAtTheTopInRightToLeft() throws {
        let ring = ##"{"type":"progress","props":{"shape":"circle","value":0.25,"color":"#000000","trackColor":"#FFFFFF"}}"##
        for (direction, left) in [(LayoutDirection.leftToRight, 0.0), (.rightToLeft, 260.0)] {
            let ink = try draw(ring, direction: direction).ink
            assertRect(ink, CGRect(x: left + 18, y: 0, width: 22, height: 22), "4 分の 1 の円")
        }
    }

    /// 範囲の slider は、右から左の画面では左右を返して描く（つまみの中心は 20 が 68、60 が 177。間の塗りはつまみの半分 14 ずつ隠れる）。
    func testTheRangeSliderIsMirroredInRightToLeft() throws {
        let slider = ##"{"type":"slider","props":{"bind":"range","range":true,"min":0,"max":100,"tint":"#000000"}}"##
        for (direction, left) in [(LayoutDirection.leftToRight, 82.4), (.rightToLeft, 136.8)] {
            let ink = try draw(slider, state: #"{"range":[20,60]}"#, direction: direction).ink
            XCTAssertEqual(ink.minX, CGFloat(left), accuracy: 2, "\(ink)")
            XCTAssertEqual(ink.width, 80.8, accuracy: 3, "\(ink)")
        }
    }
}
#endif
