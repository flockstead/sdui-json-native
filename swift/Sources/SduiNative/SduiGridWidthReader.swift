#if canImport(SwiftUI)
@_spi(Renderer) import SduiNativeCore
import SwiftUI

/// 縦の `list`・`grid` の中身を、親が使わせてよい幅いっぱいに広げ、項目を先頭に揃える（Compose と同じ。仕様 14.1 節）。広げないと、
/// 幅の狭い項目だけの並びや、全部の項目を隠した並びが中身の幅まで縮み、背景が欠けたり、`scroll` の `alignment` で寄ったりする。
struct SduiCollectionWidth: ViewModifier {
    func body(content: Content) -> some View {
        content.frame(minWidth: 0, maxWidth: .infinity, alignment: .topLeading)
    }
}

/// 自分でスクロールする `grid` の幅を測る（`minColumnWidth` で列の数を決めるため。仕様 14.1 節）。測らないなら何もしない。
/// 升の並び（`LazyVGrid`）の後ろに付ける。外の `padding` や、画面より広い頭・末尾に左右されない。
struct SduiGridWidthReader: ViewModifier {
    let enabled: Bool
    @Binding var width: CGFloat?

    func body(content: Content) -> some View {
        content.background {
            if enabled {
                GeometryReader { proxy in
                    Color.clear
                        .onAppear { update(proxy.size.width) }
                        .onChange(of: proxy.size.width) { update($0) }
                }
            }
        }
    }

    private func update(_ value: CGFloat) {
        if width != value { width = value }
    }
}
#endif
