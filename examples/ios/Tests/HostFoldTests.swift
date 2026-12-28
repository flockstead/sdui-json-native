import SduiNative
import SduiNativeCore
import SwiftUI
import UIKit
import XCTest

/// アプリが置き場所の幅を 0 に畳んで戻しても、触っていない `pager` のページは動かず、値も書かない（Android は SduiPagerTest）。
@MainActor
final class HostFoldTests: XCTestCase {
    private final class Model: ObservableObject {
        @Published var width: CGFloat = 300
    }

    private struct Host: View {
        @ObservedObject var model: Model
        let document: SduiDocument

        var body: some View {
            SduiView(document: document).frame(width: model.width, height: 400)
        }
    }

    func testFoldingTheWidthToZeroKeepsThePage() throws {
        try turnOnAccessibility()
        let document = try SduiDocument.parse(Data(#"""
        {"state": {"p": 1, "changes": 0}, "body": {"type": "column", "children": [
          {"type": "text", "props": {"text": "番号${state.p} 変化${state.changes}"}},
          {"type": "pager", "props": {"items": ["あ", "い", "う"], "bind": "p", "height": 200},
           "template": {"type": "text", "props": {"text": "${item}"}},
           "onChange": {"type": "setState", "path": "changes", "value": "${state.changes + 1}"}}]}}
        """#.utf8))
        let model = Model()
        try render(view: Host(model: model, document: document)) { window in
            try waitForElement("番号1 変化0", in: window)
            for width in [0, 300, 1, 300] as [CGFloat] {
                model.width = width
                Self.wait(seconds: 0.5)
            }
            try waitForElement("番号1 変化0", in: window)
        }
    }
}
