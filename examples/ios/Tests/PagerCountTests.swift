import SduiNative
import SduiNativeCore
import SwiftUI
import UIKit
import XCTest

/// `pager` の項目の数が替わっても、選んでいるページが枠いっぱいに見えたままか。ページの色を番号で変え、`pager` の真ん中の画素で見る。
@MainActor
final class PagerCountTests: XCTestCase {
    @MainActor private final class Model: ObservableObject {
        @Published var count = 4
    }

    private struct Host: View {
        @ObservedObject var model: Model
        let document: SduiDocument
        var direction = LayoutDirection.leftToRight

        /// ページの番号の色（赤に番号 × 30 + 30）。
        private var env: JsonValue {
            .object(["pages": .array((0 ..< model.count).map { .string(String(format: "#%02X0000", 30 + $0 * 30)) })])
        }

        var body: some View {
            SduiView(document: document, env: env).environment(\.layoutDirection, direction)
        }
    }

    /// 払って動いている途中に数が替わると、素の `TabView` はページの途中で止まる。指で払う代わりに、動かしている途中で数を替える。
    func testAPagerLeftBetweenPagesSettlesWhenTheNumberOfPagesChanges() throws {
        let document = try SduiDocument.parse("""
        {"body": {"type": "pager", "props": {"items": "${env.pages}", "showsIndicators": false},
         "template": {"type": "stack", "props": {"width": "fill", "height": "fill", "background": "${item}"}}}}
        """)
        let model = Model()
        try render(view: Host(model: model, document: document)) { window in
            Self.wait(seconds: 0.5)
            let pages = try XCTUnwrap(Self.pagingView(in: window))
            let width = pages.bounds.width
            pages.setContentOffset(CGPoint(x: width, y: 0), animated: true)
            Self.wait(seconds: 0.1)
            model.count = 5
            XCTAssertTrue(Self.waitUntil(seconds: 5) { pages.contentOffset.x == width }, "ページの途中で止まったまま: \(pages.contentOffset.x)")
            // ページは作り直さない（中の入力・スクロールの位置を残す）。
            XCTAssertTrue(Self.pagingView(in: window) === pages)
        }
    }

    /// 右から左の向きの素の `TabView` は、めくった後に数が替わると別のページを見せる。
    func testTheSelectedPageStaysShownInRightToLeft() throws {
        let document = try SduiDocument.parse("""
        {"state": {"page": 0}, "body": {"type": "pager", "onAppear": {"type": "setState", "path": "page", "value": 1}, "props": {"items": "${env.pages}", "bind": "page", "showsIndicators": false},
         "template": {"type": "stack", "props": {"width": "fill", "height": "fill", "background": "${item}"}}}}
        """)
        let model = Model()
        try render(view: Host(model: model, document: document, direction: .rightToLeft)) { window in
            // 初めから 2 枚目だと、直す前でもずれない。めくってから数を替える。
            XCTAssertTrue(Self.waitUntil(seconds: 5) { Self.shownPage(in: window) == 1 }, "2 枚目へめくれない")
            Self.wait(seconds: 0.5) // めくる動きが終わるまで
            for count in [5, 3] {
                model.count = count
                Self.wait(seconds: 0.4)
                XCTAssertEqual(Self.shownPage(in: window), 1, "\(count) 枚に替えた後")
            }
        }
    }

    private static func pagingView(in view: UIView) -> UIScrollView? {
        if let scroll = view as? UIScrollView, scroll.isPagingEnabled { return scroll }
        return view.subviews.lazy.compactMap { pagingView(in: $0) }.first
    }

    /// 窓の真ん中の画素の色から読んだページの番号。
    private static func shownPage(in window: UIWindow) -> Int? {
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        format.preferredRange = .standard
        let image = UIGraphicsImageRenderer(bounds: window.bounds, format: format).image { _ in
            window.drawHierarchy(in: window.bounds, afterScreenUpdates: true)
        }
        let center = CGRect(x: window.bounds.midX.rounded(), y: window.bounds.midY.rounded(), width: 1, height: 1)
        var pixel = [UInt8](repeating: 0, count: 4)
        guard let cgImage = image.cgImage?.cropping(to: center), let space = CGColorSpace(name: CGColorSpace.sRGB),
              let context = CGContext(
                  data: &pixel, width: 1, height: 1, bitsPerComponent: 8, bytesPerRow: 4, space: space,
                  bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
              )
        else { return nil }
        context.draw(cgImage, in: CGRect(x: 0, y: 0, width: 1, height: 1))
        return pixel[1] > 20 ? nil : Int((Double(pixel[0]) / 30).rounded()) - 1
    }
}
