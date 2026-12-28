@_spi(Renderer) import SduiNative
@_spi(Renderer) import SduiNativeCore
import SwiftUI
import UIKit
import XCTest

/// 縦の `scroll` の中の縦の `list`（自分ではスクロールしない）に `section` と `sectionHeader` を書いたときも、かたまりごとに
/// 見出しを行の前に描く（貼り付けない。仕様 14.1 節）。前は見出しを描かずに行だけを並べていた（Compose は描く）。
/// Compose の同じ確かめは `SduiSectionInScrollTest`。
@MainActor
final class PlainSectionTests: XCTestCase {
    override func setUp() async throws {
        try await super.setUp()
        try turnOnAccessibility()
    }

    func testSectionHeadersAreDrawnBeforeTheirRowsInsideAScroll() throws {
        let json = """
        {"version": 1,
         "state": {"rows": [{"id": "1", "day": "月曜", "name": "りんご"}, {"id": "2", "day": "月曜", "name": "みかん"},
                            {"id": "3", "day": "火曜", "name": "ぶどう"}]},
         "body": {"type": "scroll", "children": [
           {"type": "text", "props": {"text": "上の文"}},
           {"type": "list", "props": {"items": "${state.rows}", "key": "id", "section": "day"},
            "sectionHeader": {"type": "text", "props": {"text": "見出し ${item.day}"}},
            "template": {"type": "text", "props": {"text": "${item.name}"}}}
         ]}}
        """
        let labels = ["見出し 月曜", "りんご", "みかん", "見出し 火曜", "ぶどう"]
        let tops = try render(json, until: { window in labels.allSatisfy { AccessibilityTree.element(labeled: $0, in: window) != nil } }) { window in
            labels.map { label in AccessibilityTree.element(labeled: label, in: window)?.accessibilityFrame.minY }
        }
        let found = tops.compactMap { $0 }
        XCTAssertEqual(found.count, labels.count, "描かれていない要素がある（\(zip(labels, tops).map { "\($0): \(String(describing: $1))" })）")
        // 上から見出し・行の順に並ぶ。
        XCTAssertEqual(found, found.sorted(), "見出しと行の順が違う（\(zip(labels, found).map { "\($0): \($1)" })）")
    }

    /// [json] を新しい窓に描き、[ready] が真になるまで（5 秒まで）待ってから [read] で読む。
    private func render<T>(_ json: String, until ready: (UIWindow) -> Bool, read: (UIWindow) throws -> T) throws -> T {
        let document = try SduiDocument.parse(Data(json.utf8))
        let scene = try Self.windowScene()
        let window = UIWindow(windowScene: scene)
        window.rootViewController = UIHostingController(rootView: SduiView(document: document))
        window.makeKeyAndVisible()
        defer {
            window.isHidden = true
            window.rootViewController = nil
        }
        let deadline = Date().addingTimeInterval(5)
        while !ready(window), Date() < deadline {
            RunLoop.main.run(until: Date().addingTimeInterval(0.05))
        }
        RunLoop.main.run(until: Date().addingTimeInterval(0.2))
        return try read(window)
    }
}
