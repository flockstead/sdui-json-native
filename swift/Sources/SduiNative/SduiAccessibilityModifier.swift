#if canImport(SwiftUI)
import SwiftUI
@_spi(Renderer) import SduiNativeCore

extension View {
    /// 読み上げの指定（`SduiAccessibility.applied(toType:)` の結果）を写す（仕様 12.1 節）。
    /// 何を掛けるかはコアが決めるので、ここは SwiftUI のモディファイアに置き換えるだけ。
    /// [keepsElement] は ``SduiAccessibilityPlan``。
    func sduiAccessibility(_ accessibility: SduiAccessibility, isButton: Bool, isImage: Bool, isInput: Bool, keepsElement: Bool, pressesPieces: Bool) -> some View {
        modifier(SduiAccessibilityModifier(
            accessibility: accessibility, isButton: isButton, isImage: isImage, isInput: isInput, keepsElement: keepsElement, pressesPieces: pressesPieces
        ))
    }
}

struct SduiAccessibilityModifier: ViewModifier {
    let accessibility: SduiAccessibility
    /// `button`・`progress` は元から 1 つの要素なので、まとめ直さずにラベルだけを差し替える（押す操作・進み具合の値を残す）。
    let isButton: Bool
    /// ラベルで子孫をまとめ直すと画像の役割が消えるので、`image` には付け直す。
    let isImage: Bool
    /// ラベルを欄の名前として読む入力（ラベルは欄の側が足す）。
    let isInput: Bool
    let keepsElement: Bool
    /// 押す操作を中の文字と絵にだけ渡した枠か（``SduiPressReading/pieces``）。
    let pressesPieces: Bool

    /// 分岐は `SduiAccessibilityPlan` が決める（Linux でテストする）。ここは置き換えるだけ。
    @ViewBuilder
    func body(content: Content) -> some View {
        let plan = SduiAccessibilityPlan(accessibility, isButton: isButton, isImage: isImage, isInput: isInput, keepsElement: keepsElement)
        switch plan.element {
        case .unchanged:
            content
        case .hidden:
            content.accessibilityHidden(true)
        case .keep, .replace, .combine:
            grouped(content, plan.element)
                .modifier(Hint(hint: plan.hint))
                .accessibilityAddTraits(Self.traits(plan))
        }
    }

    /// 子孫と合わせて 1 つの要素にする。ラベルがあれば子孫の文字の代わりに読む。
    @ViewBuilder
    private func grouped(_ content: Content, _ element: SduiAccessibilityPlan.Element) -> some View {
        switch element {
        case let .keep(label?):
            content.accessibilityLabel(SwiftUI.Text(verbatim: label))
        case let .replace(label):
            content.accessibilityElement(children: .ignore).accessibilityLabel(SwiftUI.Text(verbatim: label))
        case .combine:
            // まとめた要素の既定の操作は、文字と絵に渡した枠のものにする（渡さないと、中の最初の部品の操作になる）。
            content.accessibilityElement(children: .combine).modifier(SduiPressPiece(enabled: pressesPieces))
        case .keep(nil), .unchanged, .hidden:
            content
        }
    }

    private static func traits(_ plan: SduiAccessibilityPlan) -> AccessibilityTraits {
        var traits: AccessibilityTraits = []
        if plan.isHeader { traits.formUnion(.isHeader) }
        if plan.isSelected { traits.formUnion(.isSelected) }
        if plan.isImage { traits.formUnion(.isImage) }
        return traits
    }

    private struct Hint: ViewModifier {
        let hint: String?

        @ViewBuilder
        func body(content: Content) -> some View {
            if let hint {
                content.accessibilityHint(SwiftUI.Text(verbatim: hint))
            } else {
                content
            }
        }
    }
}

/// [enabled] なら枠を読み上げの入れ物にする。掛けるかは ``SduiAccessibilityContainer`` がノードの定義から決める
/// （式の値では変わらないので、付け外しで子が作り直されない）。要素はまとめないので、読み上げる内容は変わらない（中を続けて読む）。
struct AccessibilityContainer: ViewModifier {
    let enabled: Bool

    func body(content: Content) -> some View {
        if enabled {
            content.accessibilityElement(children: .contain)
        } else {
            content
        }
    }
}

private struct AccessibilityGroupedKey: EnvironmentKey {
    static let defaultValue = false
}

private struct AccessibilityCombinedKey: EnvironmentKey {
    static let defaultValue = false
}

extension EnvironmentValues {
    /// ライブラリが行・カードを 1 つの読み上げの要素にまとめている（`.combine`）か。`sduiAccessibilityGrouped` は `onTap` などでも真になる。
    var sduiAccessibilityCombined: Bool {
        get { self[AccessibilityCombinedKey.self] }
        set { self[AccessibilityCombinedKey.self] = newValue }
    }

    /// 祖先が子孫の読み上げをまとめる・役割を足すか（子孫の枠を読み上げの入れ物にしない。``SduiAccessibilityContainer``）。
    var sduiAccessibilityGrouped: Bool {
        get { self[AccessibilityGroupedKey.self] }
        set { self[AccessibilityGroupedKey.self] = newValue }
    }
}
#endif
