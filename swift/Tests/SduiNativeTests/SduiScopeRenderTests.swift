#if canImport(SwiftUI)
import Foundation
import SwiftUI
import XCTest
@_spi(Renderer) @testable import SduiNative
@_spi(Renderer) @testable import SduiNativeCore

/// 式を評価する場所ごとに読める値（共有の表 `schema/samples/scopes/render.json`）。コアの表は評価器に範囲を渡した後を確かめるので、
/// ここではレンダラが場所ごとに正しい範囲を渡していることを、画面を描いて確かめる。Compose の `SduiScopeRenderTest` と同じ表。
@MainActor
final class SduiScopeRenderTests: XCTestCase {
    func testEveryPlaceReadsItsScope() async throws {
        #if os(macOS)
        let table = try sampleTable("scopes/render.json")
        let document = try SduiDocument.parse(XCTUnwrap(table["document"]))
        let log = Log()
        var components = SduiComponents()
        components.register("probe") { node in
            // 取得を待つ間は描かれず、描き直しでは同じ値になるので、props は 1 回だけ数える。
            let line = "props \(JsonValue.object(node.props.values).canonicalJSON)"
            if !log.contains(line) { log.lines.append(line) }
            return AnyView(Color.clear.frame(width: 1, height: 1))
        }
        let view = SduiView(document: document, env: table["env"] ?? .null)
            .sduiComponents(components).sduiDataFetcher(Echo()).sduiActionHandler(Recorder(log: log))
        let window = openWindow(NSHostingView(rootView: AnyView(view)))
        defer { window.close() }

        let expected = (table["expect"]?.arrayValue ?? []).map { "\($0["name"]?.stringValue ?? "?") \($0["params"]?.canonicalJSON ?? "")" }
        let deadline = ContinuousClock.now + .seconds(5)
        while log.lines.count < expected.count, ContinuousClock.now < deadline {
            try await Task.sleep(for: .milliseconds(10))
        }
        // 余分に走るものも見る。
        try await Task.sleep(for: .milliseconds(100))
        XCTAssertEqual(sorted(log.lines), sorted(expected))
        #endif
    }

    /// 並び順を問わずに、コードポイントの並びで比べる（String の == は NFC と NFD を同じとみなす）。
    private func sorted(_ lines: [String]) -> [String] {
        lines.map { $0.unicodeScalars.map { $0.escaped(asASCII: true) }.joined() }.sorted()
    }

    @MainActor
    private final class Log {
        var lines: [String] = []

        func contains(_ line: String) -> Bool {
            lines.contains { $0.unicodeScalars.elementsEqual(line.unicodeScalars) }
        }
    }

    @MainActor
    private final class Recorder: SduiActionHandler {
        let log: Log
        init(log: Log) { self.log = log }

        func handle(_ action: SduiAction) async -> SduiActionResult {
            if case let .custom(name, params, _, _) = action { log.lines.append("\(name) \(params.canonicalJSON)") }
            return .handled()
        }
    }
}
#endif
