import Foundation
import XCTest
@_spi(Renderer) @testable import SduiNativeCore

/// 文字を探す `contains`・`replace`・`split` が長い文字列でもすぐ戻ること（#444。始点ごとに比べ直すと長さの積の時間かかった）。
final class ContainsTextTests: XCTestCase {
    func testLongNearMissReturnsQuickly() {
        check("contains") { SduiBuiltinFunctions.contains([$0, $1]) == .bool(false) }
    }

    func testReplaceAndSplitReturnQuickly() {
        check("replace") { SduiBuiltinFunctions.replace([$0, $1, .string("x")]) == $0 }
        check("split") { SduiArrayFunctions.split([$0, $1]) == .array([$0]) }
    }

    private func check(_ name: String, _ run: @escaping @Sendable (JsonValue, JsonValue) -> Bool) {
        let haystack = String(repeating: "a", count: 300_000)
        let needle = String(repeating: "a", count: 150_000) + "b"
        let done = DispatchSemaphore(value: 0)
        let box = ResultBox()
        // 時間切れを付ける（止まらない実装で、テストが待ち続けずに赤くなるように）。
        let thread = Thread {
            box.set(run(.string(haystack), .string(needle)))
            done.signal()
        }
        thread.start()
        XCTAssertEqual(done.wait(timeout: .now() + 5), .success, "\(name) が 5 秒で戻らない")
        XCTAssertEqual(box.get(), true, name)
    }
}

/// 別のスレッドの結果を受け取る箱。
private final class ResultBox: @unchecked Sendable {
    private let lock = NSLock()
    private var value: Bool?

    func set(_ v: Bool) {
        lock.lock()
        value = v
        lock.unlock()
    }

    func get() -> Bool? {
        lock.lock()
        defer { lock.unlock() }
        return value
    }
}
