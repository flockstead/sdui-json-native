#if canImport(SwiftUI)
import SwiftUI

/// ホストの `link` を開く（仕様 18.2 節）。`link` が `nil` でない値になったとき（最初に出たときも）に `open` を 1 回呼ぶ。
///
/// - 開いた値を `handled` に覚え、同じ値のままなら開き直さない（描き直し・ほかの引数の変化・出し直し・タブの並びの作り直し）。
///   `link` が `nil` になったら忘れる（次に同じ URL が来たら開く）。アプリが `onLink` で消さなくても 2 回は開かない。
/// - 最後に入れた値が勝つ。開く前に別の値・`nil` に変わった URL は開かず、`onLink` も呼ばない。
/// - `handled` は作り直されないビューの `@State` に置く（``SduiTabHost`` は `.id(...)` の外）。Kotlin の `SduiLinkOpener` と同じ。
struct SduiLinkOpener: ViewModifier {
    let link: String?
    @Binding var handled: String?
    let open: @MainActor (String) -> Void

    func body(content: Content) -> some View {
        content
            .onAppear { run(link) }
            .onChange(of: link) { run($0) }
    }

    private func run(_ url: String?) {
        guard let url else {
            handled = nil
            return
        }
        guard url != handled else { return }
        handled = url
        open(url)
    }
}
#endif
