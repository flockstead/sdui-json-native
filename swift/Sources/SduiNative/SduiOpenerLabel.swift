#if canImport(SwiftUI)
@_spi(Renderer) import SduiNativeCore
import SwiftUI

/// 押すと選ぶものが開く入力（`picker`・`datePicker`）の、閉じているときの行。`text` を先頭に（何も選んでいなければ `placeholder` で薄く）、
/// 印 `symbol`（SF Symbols）を末尾に置く。Kotlin の `SduiOpenerRow` と同じ。
struct SduiOpenerLabel: View {
    let text: String
    let placeholder: Bool
    let textStyle: SduiTextStyle
    let symbol: String

    var body: some View {
        HStack(spacing: 8) {
            sduiText(text)
                .sduiTextStyle(textStyle)
                // 配置の検査（テストで記録係を入れたときだけ）：中の文字が 1 行に収まらず切れていないか。
                .modifier(SduiTextFitProbe(
                    enabled: true, singleLine: true,
                    measured: sduiText(text).sduiTextStyle(textStyle)
                ))
                .opacity(placeholder ? 0.5 : 1)
                .lineLimit(1)
                .truncationMode(.tail)
                .frame(maxWidth: .infinity, alignment: .leading)
            Image(systemName: symbol)
                .imageScale(.small)
                .foregroundStyle(.secondary)
                // 飾りなので読み上げない（SF Symbols の絵は、放っておくと名前を読む）。
                .accessibilityHidden(true)
        }
        .contentShape(Rectangle())
    }
}
#endif
