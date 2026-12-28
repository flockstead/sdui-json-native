#if canImport(SwiftUI)
import Foundation
import SwiftUI
import XCTest
@_spi(Renderer) @testable import SduiNative
@_spi(Renderer) @testable import SduiNativeCore

/// ノードの `data` の `request` が読む `let` は、取得を始めるときの `state` で評価し直す（仕様 11.1 節）。`setState` のすぐ後の取得は
/// 描き直しより先に走るので、画面ごと動かして見る。Compose の `SduiLetFetchTest` と同じ項目。
@MainActor
final class SduiLetFetchTests: XCTestCase {
    #if os(macOS)

    private struct Fetcher: SduiDataFetcher {
        let sent: Box<[String?]>
        @MainActor
        func fetch(_ request: JsonValue) async throws -> JsonValue {
            sent.value.append(request.stringValue)
            return .null
        }
    }

    /// `body` を出して `trigger` の部品を押し、送った `request` を順に返す。
    private func requests(_ body: String, components json: String = "{}") async throws -> [String?] {
        let document = try SduiDocument.parse(#"{"version":1,"state":{"q":"が"},"components":\#(json),"body":\#(body)}"#)
        XCTAssertEqual(document.issues, [])
        let sent = Box<[String?]>([])
        let trigger = Box<SduiCustomNode?>(nil)
        var components = SduiComponents()
        components.register("trigger") { node in
            trigger.value = node
            return AnyView(Color.clear.frame(width: 1, height: 1))
        }
        let view = SduiView(document: document).sduiComponents(components).sduiDataFetcher(Fetcher(sent: sent))
        let window = openWindow(NSHostingView(rootView: AnyView(view)))
        defer { window.close() }
        await waitUp(to: 5) { trigger.value != nil && sent.value.count == 1 }
        // 出たときの描き直しが済むのを待つ。
        await waitUp(to: 0.2) { false }
        trigger.value?.fire("onTap")
        await waitUp(to: 2) { sent.value.count == 2 }
        // 余分な取得が無いことを見る。
        await waitUp(to: 0.2) { false }
        return sent.value
    }

    private func button(_ actions: String = "") -> String {
        #"{"type":"trigger","onTap":[{"type":"setState","path":"q","value":"❤️"}\#(actions)]}"#
    }

    func testReloadOnReadsTheNewValue() async throws {
        let body = #"""
        {"type":"column","let":{"q":"${state.q}"},"children":[\#(button()),
          {"type":"column","let":{"p":"${let.q}!"},"data":{"s":{"request":"${let.p}","reloadOn":["state.q"]}},"children":[]}]}
        """#
        let sent = try await requests(body)
        XCTAssertEqual(sent, ["が!", "❤️!"])
    }

    func testReloadRightAfterSetStateReadsTheNewValue() async throws {
        let body = #"""
        {"type":"column","let":{"q":"${state.q}"},"children":[
          {"type":"column","data":{"s":{"request":"${let.q}"}},"children":[\#(button(#",{"type":"reload","source":"s"}"#))]}]}
        """#
        let sent = try await requests(body)
        XCTAssertEqual(sent, ["が", "❤️"])
    }

    /// 部品の中で付けた名前も今の値で読む。使う所の名前は見えない（`null`）。
    func testANameInsideAComponentIsAlsoCurrent() async throws {
        let components = #"""
        {"c":{"body":{"type":"column","let":{"p":"${state.q}・${let.q ?? '無い'}"},
          "data":{"s":{"request":"${let.p}","reloadOn":["state.q"]}},"children":[]}}}
        """#
        let body = #"{"type":"column","let":{"q":"外"},"children":[\#(button()),{"type":"@component/c"}]}"#
        let sent = try await requests(body, components: components)
        XCTAssertEqual(sent, ["が・無い", "❤️・無い"])
    }

    /// 名前の値が変わっただけでは取得し直さない。
    func testAChangedNameAloneDoesNotFetch() async throws {
        let body = #"""
        {"type":"column","let":{"q":"${state.q}"},"children":[\#(button()),
          {"type":"column","data":{"s":{"request":"${let.q}"}},"children":[]}]}
        """#
        let sent = try await requests(body)
        XCTAssertEqual(sent, ["が"])
    }
    #endif
}
#endif
