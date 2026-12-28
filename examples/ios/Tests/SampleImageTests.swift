import SduiNative
@testable import SduiExample
import SwiftUI
import UIKit
import XCTest

/// 見本の画像ローダー（`SampleImage`）の、うまくいかない場面。枠を使い回して URL が替わったとき・取れないとき・画像でない中身・
/// 途中で切れた中身・とても大きい画像で、前の画像を残さず、次の画像を描く。Android の `SampleImageTest` と同じ。
@MainActor
final class SampleImageTests: XCTestCase {
    private final class Model: ObservableObject {
        @Published var url = ""
    }

    private struct Host: View {
        @ObservedObject var model: Model

        var body: some View {
            SampleImage(image: SduiComponent.Image(url: model.url, contentMode: .fill)).frame(width: 200, height: 200)
        }
    }

    func testAReusedFrameNeverKeepsTheImageOfAnotherUrl() throws {
        let scene = try Self.windowScene()
        let model = Model()
        model.url = dataUrl(.red)
        let window = UIWindow(windowScene: scene)
        window.rootViewController = UIHostingController(rootView: Host(model: model))
        window.makeKeyAndVisible()
        defer {
            window.isHidden = true
            window.rootViewController = nil
        }
        awaitColor([255, 0, 0], in: window, "赤い画像")
        let broken = try XCTUnwrap(Data(base64Encoded: String(dataUrl(.red, side: 400).dropFirst("data:image/png;base64,".count))))
        for (name, url) in [
            ("つながらない所", "http://127.0.0.1:9/missing.png"),
            ("画像でない中身", "data:text/html;base64,\(Data("<html>ログインしてください</html>".utf8).base64EncodedString())"),
            ("空の中身", "data:image/png;base64,"),
        ] {
            model.url = url
            awaitColor([255, 255, 255], in: window, name)
        }
        // 途中で切れた画像は、OS が読めた所まで描くことがある。落ちずに、次の画像に替わればよい。
        model.url = "data:image/png;base64,\(broken.prefix(broken.count / 2).base64EncodedString())"
        RunLoop.current.run(until: Date().addingTimeInterval(0.2))
        model.url = dataUrl(.blue, side: 6000)
        awaitColor([0, 0, 255], in: window, "とても大きい青い画像")
    }

    private func dataUrl(_ color: UIColor, side: CGFloat = 8) -> String {
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        format.preferredRange = .standard
        let data = UIGraphicsImageRenderer(size: CGSize(width: side, height: side), format: format).pngData { context in
            color.setFill()
            context.fill(CGRect(x: 0, y: 0, width: side, height: side))
        }
        return "data:image/png;base64,\(data.base64EncodedString())"
    }

    /// 窓の真ん中の色が `expected` になるのを待つ。
    private func awaitColor(_ expected: [UInt8], in window: UIWindow, _ what: String) {
        var last: [UInt8] = []
        let deadline = Date().addingTimeInterval(10)
        while Date() < deadline {
            RunLoop.current.run(until: Date().addingTimeInterval(0.05))
            last = center(of: window)
            if last == expected { return }
        }
        XCTFail("時間切れ（\(what)）: \(last)")
    }

    private func center(of window: UIWindow) -> [UInt8] {
        var pixel = [UInt8](repeating: 0, count: 4)
        guard let context = CGContext(
            data: &pixel, width: 1, height: 1, bitsPerComponent: 8, bytesPerRow: 4, space: CGColorSpaceCreateDeviceRGB(),
            bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
        ) else { return [] }
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        format.preferredRange = .standard
        let picture = UIGraphicsImageRenderer(bounds: window.bounds, format: format).image { _ in
            window.drawHierarchy(in: window.bounds, afterScreenUpdates: true)
        }
        guard let point = picture.cgImage?.cropping(to: CGRect(x: window.bounds.midX, y: window.bounds.midY, width: 1, height: 1)) else { return [] }
        context.draw(point, in: CGRect(x: 0, y: 0, width: 1, height: 1))
        return Array(pixel.prefix(3))
    }
}
