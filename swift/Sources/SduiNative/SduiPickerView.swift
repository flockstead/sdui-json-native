#if canImport(SwiftUI)
@_spi(Renderer) import SduiNativeCore
import SwiftUI

/// `picker`（仕様 13.1 節）。横に広がり、選んでいる選択肢の文字（無ければ `placeholder` を薄く）を先頭に、印を末尾に置く。
/// 押すとメニューで選択肢を出し、選ばれたらコアの `Picker.select` で書くかを決めて書く（今の値と同じなら書かない）。
struct SduiPickerView: View {
    /// 読み上げる欄の名前（`accessibilityLabel`。無ければ出ている文字を読む）。
    let name: String?
    let picker: SduiComponent.Picker
    let selected: Int?
    /// 選ばれたときの今の値。描き直しを待たずに Store から読み直す。
    let latest: () -> JsonValue
    let textStyle: SduiTextStyle
    let commit: (JsonValue) -> Void

    var body: some View {
        let current = selected.flatMap { picker.options.indices.contains($0) ? picker.options[$0] : nil }
        let text = current?.label ?? picker.placeholder
        Menu {
            // OS の切り替えの項目で並べる（選んでいる項目は OS の印で出て、読み上げも「選択中」と読む。Android の selectable と同じ）。
            // Picker は、どれも選んでいない（tag の無い nil）ときに警告を出すので使わない。
            ForEach(Array(picker.options.enumerated()), id: \.offset) { index, option in
                SwiftUI.Toggle(isOn: choice(index)) { SwiftUI.Text(verbatim: option.label) }
            }
            .toggleStyle(.automatic)
        } label: {
            SduiOpenerLabel(text: text, placeholder: current == nil, textStyle: textStyle, symbol: "chevron.up.chevron.down")
        }
        // 中身の無い Menu を一度押すと、選択肢が届いた後に押しても開かない（iOS 27）。選択肢の有無が替わったら作り直す。
        .id(picker.options.isEmpty)
        // 画面の下の方では一覧が上へ開き、OS は並びを逆にする。サイズ・都道府県などの並びは JSON のまま保つ（Android と同じ）。
        .menuOrder(.fixed)
        #if os(macOS)
        // macOS の既定はボタン型のプルダウンで、自前の印を持ち label の作りを落とすので、iOS と同じ形にする。
        .menuStyle(.borderlessButton)
        .menuIndicator(.hidden)
        .frame(maxWidth: .infinity, alignment: .leading)
        #endif
        // 色の指定が無い文字を、アクセント色ではなく文字の既定の色（primary）で描く（仕様 13 節）。
        .tint(.primary)
        .modifier(SduiInputName(name: name, text: text))
        .disabled(!enabled)
        // 選べないときに薄くするのは SduiNodeView（背景・枠線を含めて。dimsWhenDisabled）。
    }

    /// 押したら、その場で書くかを決めて書く（選んでいる項目を押し直したときも、書くかはコアが決める）。
    private func choice(_ index: Int) -> Binding<Bool> {
        Binding(
            get: { index == selected },
            set: { _ in if let value = picker.select(index, current: latest()) { commit(value) } }
        )
    }

    private var enabled: Bool { !picker.disabled && (picker.bind != nil || picker.showsValue) }
}
#endif
