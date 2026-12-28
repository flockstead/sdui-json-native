import Foundation
import XCTest
@_spi(Renderer) @testable import SduiNativeCore

/// 条件が成り立つまで待つ（時間切れなら失敗）。
@MainActor
func waitUntil(_ label: String, _ condition: @MainActor () -> Bool) async {
    if !(await waitUntil(5, condition)) { XCTFail("timed out waiting for \(label)") }
}

/// 条件が成り立つまで待つ（時間切れなら `false`）。
@MainActor
func waitUntil(_ seconds: Double = 2, _ condition: @MainActor () -> Bool) async -> Bool {
    let deadline = Date().addingTimeInterval(seconds)
    while !condition() {
        if Date() > deadline { return false }
        try? await Task.sleep(nanoseconds: 1_000_000)
    }
    return true
}

/// パスの値が期待の値になるまで待つ（時間切れなら失敗）。購読は今の値から始まるので、先に変わっていても取りこぼさない。
@MainActor
func waitFor(_ store: SduiStore, _ segments: [String], _ expected: JsonValue) async {
    let probe = StreamProbe(store.values(at: JsonPath(segments)))
    while true {
        guard let value = await probe.next() else {
            XCTFail("timed out waiting for \(segments) to be \(expected)")
            return
        }
        if value.strictlyEquals(expected) { return }
    }
}

/// 報告を集める（報告の関数はどのスレッドからも呼ばれうる）。
final class CollectedIssues: @unchecked Sendable {
    // 不変条件: `issues` は `lock` を持っている間だけ読み書きする。
    private let lock = NSLock()
    private var issues: [SduiIssue] = []

    func append(_ issue: SduiIssue) {
        lock.withLock { issues.append(issue) }
    }

    var all: [SduiIssue] { lock.withLock { issues } }
    var keys: [String] { all.map(\.key) }
}

/// 数か、"Infinity" / "-Infinity" / "NaN" と書いた数。書き忘れは失敗にする。
func number(_ value: JsonValue?, _ label: String = "") throws -> Double {
    switch value {
    case let .number(n): return n
    case .string("Infinity"): return .infinity
    case .string("-Infinity"): return -.infinity
    case .string("NaN"): return .nan
    default: return try XCTUnwrap(nil as Double?, "\(label): not a number: \(String(describing: value))")
    }
}
