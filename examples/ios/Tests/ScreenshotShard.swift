import Foundation
import XCTest

/// 見本の画面のテスト（``SampleScreenshotTests``）を、何台かのシミュレータに分けて同時に回すときの、この run の受け持ち。
///
/// `scripts/ci-ios-screenshots.sh` が、同じテストを台数分だけ起こし、`SDUI_SCREENSHOT_SHARD=<初めの升>-<終わりの升>/<升の数>` を渡す。
/// 画面は升に 1 つずつ順に配る。ほかのテストも回す台は升を少なくして、どの台も同じころに終わるようにする。渡されなければ 1 台で全部を回す（Xcode から回すとき）。
///
/// 分けたせいで描かない画面が出ないように、描くはずの画面を全部 `all.txt` に書き出す。台本が、どの台も同じ一覧を持ち、
/// 描いて検査した画面（`drawn.txt`）を合わせると一覧と同じになることを確かめ、足りなければ落とす。
enum ScreenshotShard {
    static let current = parse(ProcessInfo.processInfo.environment["SDUI_SCREENSHOT_SHARD"])

    /// `3-9/40` を読む。無い・読めないときは全部を受け持つ（読み違いで検査を減らさない）。
    static func parse(_ text: String?) -> (slots: ClosedRange<Int>, count: Int) {
        let numbers = (text ?? "").split(separator: "/", omittingEmptySubsequences: false)
            .map { $0.split(separator: "-", omittingEmptySubsequences: false).map { Int($0) } }
        guard numbers.map(\.count) == [2, 1], let first = numbers[0][0], let last = numbers[0][1], let count = numbers[1][0],
              first >= 0, first <= last, last < count else { return (0...0, 1) }
        return (first...last, count)
    }

    /// `items` のうち `shard` が受け持つもの。近い画面は重さが似ているので、升を飛ばして順に配る（飛ばさないと、升の数で割った余りの分が
    /// 初めの升に固まる）。
    static func share<T>(_ items: [T], _ shard: (slots: ClosedRange<Int>, count: Int)) -> [T] {
        items.enumerated().filter { shard.slots.contains($0.offset * 17 % shard.count) }.map(\.element)
    }

    /// 描く画面 `all` のうち、この run が受け持つもの。
    static func mine(_ all: [SampleCase]) -> [SampleCase] {
        ScreenshotFile.appendNote("all.txt", all.map { "\($0.app)/\($0)" }.joined(separator: "\n"))
        return share(all, current)
    }

    /// 受け持ちの画面を描いて検査し終えた。
    static func drew(_ sample: SampleCase) {
        ScreenshotFile.appendNote("drawn.txt", "\(sample.app)/\(sample)")
    }

    /// 画面ごとに分けないテストを、`number` から決まる升の台だけで回す（どの分け方でも、ちょうど 1 台が回す）。番号の続くテストが 1 台に
    /// 固まらないよう、升を飛ばして配る。
    static func only(on number: Int) throws {
        try XCTSkipUnless(current.slots.contains(number * 17 % current.count), "別のシミュレータが回す")
    }
}
