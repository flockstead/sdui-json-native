import SduiNative
import SduiNativeCore
import SwiftUI
import UIKit
import XCTest

/// アプリの見えている分だけ作る並び（`List`・`LazyVStack`）に置いた画面。前もって作られ、まだ出ていない間に変わった `env` も、出たときに見せる。
@MainActor
final class HostEnvTests: XCTestCase {
    private final class Model: ObservableObject {
        @Published var env = 0
        @Published var target = 0
    }

    private struct Host: View {
        @ObservedObject var model: Model
        let document: SduiDocument
        let list: Bool

        private var rows: some View {
            ForEach(0 ..< 12, id: \.self) { index in
                SduiView(document: document, env: .object(["row": .number(Double(index)), "value": .number(Double(model.env))]))
                    .frame(height: 300)
                    .id(index)
            }
        }

        var body: some View {
            ScrollViewReader { proxy in
                Group {
                    if list { List { rows } } else { ScrollView { LazyVStack { rows } } }
                }
                .onChange(of: model.target) { proxy.scrollTo($0, anchor: .top) }
            }
        }
    }

    func testAScreenBuiltAheadShowsTheEnvItAppearsWith() throws {
        try turnOnAccessibility()
        let document = try SduiDocument.parse(Data(#"{"body": {"type": "text", "props": {"text": "${env.row}番 ${env.value}"}}}"#.utf8))
        for list in [true, false] {
            let model = Model()
            try render(view: Host(model: model, document: document, list: list)) { window in
                try waitForElement("0番 0", in: window)
                // 最後は、一度出て隠れていた画面へ戻る。
                for target in Array(1 ..< 10) + [0] {
                    model.env += 1
                    Self.wait(seconds: 0.05)
                    model.target = target
                    XCTAssertTrue(
                        Self.waitUntil(seconds: 10) { AccessibilityTree.element(labeled: "\(target)番 \(model.env)", in: window) != nil },
                        "list=\(list) \(target)番 env=\(model.env)"
                    )
                }
            }
        }
    }
}
