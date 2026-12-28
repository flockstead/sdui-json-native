#if canImport(SwiftUI)
import SwiftUI
import XCTest
@_spi(Renderer) @testable import SduiNative
@_spi(Renderer) @testable import SduiNativeCore

/// 両 OS のテストが読む表の置き場（`schema/samples`）。
let samplesRoot = URL(fileURLWithPath: #filePath)
    .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
    .appendingPathComponent("schema/samples")

func sampleTable(_ path: String) throws -> JsonValue {
    try JsonValue.parse(Data(contentsOf: samplesRoot.appendingPathComponent(path)))
}

/// 条件が満たされるまで待つ。2 秒で時間切れにする（待ち続けるテストは壊れた実装で止まるだけになる）。
@MainActor
func waitUntil(_ condition: @MainActor () -> Bool, _ detail: @autoclosure @MainActor () -> String = "") async throws {
    let deadline = ContinuousClock.now + .seconds(2)
    while !condition() {
        if ContinuousClock.now > deadline {
            XCTFail("timed out \(detail())")
            return
        }
        try await Task.sleep(for: .milliseconds(10))
    }
}

/// 条件が満たされるまで（時間切れまで）待つ。メインアクターを手放して待つ（RunLoop を回すだけでは、メインのキューで走っている
/// テストの中からメインのキューの仕事が進まない）。
@MainActor
func waitUp(to seconds: TimeInterval, until condition: () -> Bool) async {
    let deadline = Date().addingTimeInterval(seconds)
    while !condition(), Date() < deadline {
        try? await Task.sleep(for: .milliseconds(10))
    }
}

#if os(macOS)
/// 画面を窓に出す。使い終わったら close() で閉じる。
@MainActor
func openWindow(_ content: NSView, width: CGFloat = 320, height: CGFloat = 480, style: NSWindow.StyleMask = .titled) -> NSWindow {
    let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: width, height: height), styleMask: style, backing: .buffered, defer: false)
    // close() で窓を解放させない（ARC が持つ窓を二重に解放して落ちる）。
    window.isReleasedWhenClosed = false
    window.contentView = content
    window.orderFront(nil)
    return window
}

/// 描いた跡を残す部品。`probe` は描くたびに `label` を、`counter`（何も読まない部品）は描いた回数を残し、`trigger` は後でイベントを
/// 起こすために最後の節点を残す。
@MainActor
final class DrawLog {
    private(set) var seen: [String] = []
    private(set) var draws = 0
    private(set) var trigger: SduiCustomNode?

    var components: SduiComponents {
        var components = SduiComponents()
        components.register("probe") { node in
            self.seen.append(node.props.string("label") ?? "nil")
            return AnyView(Color.clear.frame(width: 1, height: 1))
        }
        components.register("counter") { _ in
            self.draws += 1
            return AnyView(Text("数える"))
        }
        components.register("trigger") { node in
            self.trigger = node
            return AnyView(Color.clear.frame(width: 1, height: 1))
        }
        return components
    }

    /// `prefix` で始まる `label` を描いた回数。
    func count(_ prefix: String) -> Int { seen.filter { $0.hasPrefix(prefix) }.count }
}
#endif

/// 描画の中から書き換える値。
final class Box<Value>: @unchecked Sendable {
    // 不変条件: テストと描画（どちらもメインアクター）からだけ触る。
    var value: Value
    init(_ value: Value) { self.value = value }
}

/// 頼まれたものをそのまま返す取得。
struct Echo: SduiDataFetcher {
    func fetch(_ request: JsonValue) async throws -> JsonValue { request }
}

/// `request.path` ごとに数え、`<path> <回数>❤️` を返す取得。
final class CountingFetcher: SduiDataFetcher, @unchecked Sendable {
    // 不変条件: `counts` は `lock` を持っている間だけ読み書きする。
    private let lock = NSLock()
    private var counts: [String: Int] = [:]

    func fetch(_ request: JsonValue) async throws -> JsonValue {
        let path = request["path"]?.stringValue ?? "?"
        let n = lock.withLock { () -> Int in
            counts[path, default: 0] += 1
            return counts[path] ?? 0
        }
        return .string("\(path) \(n)❤️")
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
    var codes: [SduiIssue.Code] { all.map(\.code) }
}
#endif
