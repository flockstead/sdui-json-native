#if canImport(SwiftUI) && canImport(AppKit)
import AppKit
@testable import SduiNative
@_spi(Renderer) import SduiNativeCore
import SwiftUI
import XCTest

/// 閉じた画面が、モデルごと解放されること。描く側の値を捕まえた関数を長く持つと輪になり、画面を開くたびにメモリが増える。
/// 画面のモデルが持つ取得係を弱く持ち、窓を閉じた後に消えるかで見る。
@MainActor
final class SduiScreenReleaseTests: XCTestCase {
    func testAClosedScreenIsReleased() async throws {
        let rows = (0 ..< 30).map { #"{"type":"text","id":"r\#($0)","props":{"text":"行 \#($0)","height":40}}"# }.joined(separator: ",")
        let bodies = [
            "scroll": #"{"type":"scroll","children":[\#(rows)]}"#,
            "scroll（見出しが貼り付く）": #"{"type":"scroll","children":[{"type":"text","sticky":true,"props":{"text":"見出し"}},\#(rows)]}"#,
            "scroll（横）": #"{"type":"scroll","props":{"axis":"horizontal"},"children":[\#(rows)]}"#,
            "list（下に張り付く）": #"{"type":"list","props":{"anchor":"bottom"},"items":"${range(1, 40)}","key":"${item}","template":{"type":"text","props":{"text":"${item}","height":40}}}"#,
            "scroll（引っ張って更新）": #"{"type":"scroll","onRefresh":{"type":"reload","source":"d"},"props":{"scrollState":"top","scrollThreshold":4},"children":[\#(rows)]}"#,
            "list": #"{"type":"list","items":"${range(1, 40)}","key":"${item}","template":{"type":"text","props":{"text":"${item}","height":40}}}"#,
            "grid": #"{"type":"grid","props":{"columns":2},"items":"${range(1, 40)}","key":"${item}","template":{"type":"text","props":{"text":"${item}","height":40}}}"#,
            "pager": #"{"type":"pager","props":{"bind":"page","height":200},"children":[{"type":"text","props":{"text":"a"}},{"type":"text","props":{"text":"b"}}]}"#,
            "scroll（id と scrollTo）": #"{"type":"scroll","id":"s","onAppear":{"type":"scrollTo","target":"r29"},"children":[\#(rows)]}"#,
            "swipeCards": #"{"type":"swipeCards","props":{"bind":"page","height":200},"items":"${range(1, 9)}","key":"${item}","template":{"type":"text","props":{"text":"${item}"}}}"#,
            "swipeCards（id）": #"{"type":"swipeCards","id":"c","props":{"bind":"page","height":200},"items":"${range(1, 9)}","key":"${item}","template":{"type":"text","props":{"text":"${item}"}}}"#,
            "入力": #"{"type":"column","children":[{"type":"textField","props":{"bind":"text"}},{"type":"toggle","props":{"bind":"on","label":"い"}},{"type":"slider","props":{"bind":"page","min":0,"max":9}}]}"#,
            "出入り": #"{"type":"column","onAppear":{"type":"setState","path":"on","value":true},"onDisappear":{"type":"setState","path":"on","value":false},"children":[\#(rows)]}"#,
        ]
        for (name, body) in bodies.sorted(by: { $0.key < $1.key }) {
            let document = try SduiDocument.parse(#"{"state":{"text":"","on":false,"page":0,"top":null},"data":{"d":{"request":{}}},"body":\#(body)}"#)
            weak var kept: AnswerOnce?
            var window: NSWindow?
            autoreleasepool {
                let fetcher = AnswerOnce()
                kept = fetcher
                let opened = openWindow(NSHostingView(rootView: SduiView(document: document).sduiDataFetcher(fetcher)))
                window = opened
            }
            for _ in 0 ..< 500 where kept?.asked != true { try await Task.sleep(for: .milliseconds(10)) }
            XCTAssertEqual(kept?.asked, true, "\(name)：画面が描かれない")
            // 前もって組む子（``SduiPrebuiltScrollContent``）まで組ませてから閉じる。
            try await Task.sleep(for: .milliseconds(300))
            autoreleasepool {
                window?.contentView = nil
                window?.close()
                window = nil
            }
            for _ in 0 ..< 300 where kept != nil { try await Task.sleep(for: .milliseconds(10)) }
            XCTAssertNil(kept, "\(name)：閉じた画面が残っている")
        }
    }
}

/// 1 度だけ聞かれたことを覚えて、すぐ返す取得係。
@MainActor
private final class AnswerOnce: SduiDataFetcher {
    private(set) var asked = false

    func fetch(_: JsonValue) async throws -> JsonValue {
        asked = true
        return .object([:])
    }
}
#endif
