import XCTest

/// 見本の画面を何台かに分けても、抜けも重なりも無いこと（``ScreenshotShard``）。
final class ScreenshotShardTests: XCTestCase {
    func testEveryItemBelongsToExactlyOneShard() {
        for total in [0, 1, 39, 40, 41, 157] {
            for bounds in [[0, 40], [0, 17, 40], [0, 3, 17, 32, 40], [0, 1, 2, 40]] {
                let shares = zip(bounds, bounds.dropFirst()).map { ScreenshotShard.share(Array(0..<total), ($0...($1 - 1), 40)) }
                XCTAssertEqual(shares.flatMap { $0 }.sorted(), Array(0..<total), "\(total) 個を \(bounds) で分ける")
            }
        }
    }

    func testUnreadableShardRunsEverything() {
        XCTAssertTrue(ScreenshotShard.parse("3-9/40") == (3...9, 40))
        XCTAssertTrue(ScreenshotShard.parse("39-39/40") == (39...39, 40))
        for text in [nil, "", "0-40/40", "-1-4/40", "9-3/40", "0-0/0", "1/4", "1-4", "a-b/c", "1-4/40/2", "1-2-3/40"] {
            XCTAssertTrue(ScreenshotShard.parse(text) == (0...0, 1), text ?? "nil")
        }
    }
}
