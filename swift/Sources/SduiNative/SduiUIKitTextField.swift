#if canImport(SwiftUI) && os(iOS)
@_spi(Renderer) import SduiNativeCore
import SwiftUI
import UIKit

/// iOS の `textField` の欄（仕様 13.1 節）。変換中（IME の未確定の文字。`markedTextRange`）を見るために `UITextField` を包む。
///
/// SwiftUI の `TextField` は変換中の文字も結んだ値に入れ、変換中かを教えない。そのため上限の近くで変換中の文字を
/// 受け付けずに表示を戻すと、変換そのものが壊れる。ここでは、受け付けるかをコアの `TextField.accept` に
/// 変換中かを渡して決め、変換中は表示を戻さない。確定したとき（文字が変わらない確定を含む）に確かめ直す。
struct SduiUIKitTextField: UIViewRepresentable {
    let input: SduiTextInput

    private var field: SduiComponent.TextField { input.field }
    private var textStyle: SduiTextStyle { input.textStyle }

    func makeCoordinator() -> Coordinator { Coordinator(input) }

    func makeUIView(context: Context) -> UITextField {
        let view = UITextField()
        view.delegate = context.coordinator
        view.addTarget(context.coordinator, action: #selector(Coordinator.editingChanged(_:)), for: .editingChanged)
        // 横は親の幅いっぱいに広がる（SwiftUI の TextField と同じ）。
        view.setContentHuggingPriority(.defaultLow, for: .horizontal)
        view.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        view.borderStyle = .none
        view.text = input.current
        return view
    }

    func updateUIView(_ view: UITextField, context: Context) {
        context.coordinator.input = input
        context.coordinator.focus.update(
            input.focus, view: view, enabled: context.environment.isEnabled && !input.disabled
        )
        configure(view, context: context)
        context.coordinator.syncIfChanged(view)
    }

    static func dismantleUIView(_ view: UITextField, coordinator: Coordinator) {
        coordinator.dismantle()
    }

    func sizeThatFits(_ proposal: ProposedViewSize, uiView: UITextField, context: Context) -> CGSize? {
        let fitting = uiView.intrinsicContentSize
        let width = proposal.width.flatMap { $0.isFinite ? $0 : nil } ?? fitting.width
        return CGSize(width: width, height: fitting.height)
    }

    /// 指定を UITextField に写す。値が変わったときだけ代入する（変換中に `font` などを入れ直すと、未確定の文字が解除されうる）。
    private func configure(_ view: UITextField, context: Context) {
        let environment = context.environment
        // 名前があるとき、VoiceOver は名前と、打った文字（空なら placeholder）を読む。
        if view.accessibilityLabel != input.name { view.accessibilityLabel = input.name }
        Self.assign(Optional(field.placeholder), to: view, \.placeholder)
        Self.assign(field.secure, to: view, \.isSecureTextEntry)
        Self.assign(field.keyboard.uiKit, to: view, \.keyboardType)
        Self.assign(field.contentType?.uiKit, to: view, \.textContentType)
        Self.assign(field.capitalization.uiKit, to: view, \.autocapitalizationType)
        Self.assign(field.autocorrects ? UITextAutocorrectionType.default : UITextAutocorrectionType.no, to: view, \.autocorrectionType)
        Self.assignReturnKey(field.submitLabel?.uiKit ?? .done, to: view, \.returnKeyType)
        context.coordinator.updateSubmitBar(view, needed: needsSubmitBar(view))
        Self.assign(environment.isEnabled && !input.disabled, to: view, \.isEnabled)
        Self.assign(Optional(Self.font(textStyle, environment)), to: view, \.font)
        Self.assign(Optional(Self.color(textStyle)), to: view, \.textColor)
        Self.assign(Self.alignment(textStyle, environment), to: view, \.textAlignment)
        decorate(view, Self.decoration(textStyle, environment))
    }

    /// iPhone の数字・電話のキーボードには確定キーが無いので、`onSubmit` を実行できない。確定することを書いた欄（`onSubmit` か
    /// `submitLabel`）では、キーボードの上に確定のボタンを足す（iPad の数字のキーボードと、Android には確定キーがある）。
    private func needsSubmitBar(_ view: UITextField) -> Bool {
        guard view.traitCollection.userInterfaceIdiom == .phone, input.submits || field.submitLabel != nil else { return false }
        switch field.keyboard {
        case .number, .decimal, .phone: return true
        case .text, .email, .url: return false
        }
    }

    /// 文字の間隔・線を付ける。前と同じなら何もしない（変換中に属性を入れ直すと、未確定の文字が解除されうる）。
    private func decorate(_ view: UITextField, _ decoration: [NSAttributedString.Key: NSNumber]) {
        let keys: [NSAttributedString.Key] = [.kern, .underlineStyle, .strikethroughStyle]
        var attributes = view.defaultTextAttributes
        guard keys.contains(where: { decoration[$0] != nil || attributes[$0] != nil }) else { return }
        guard keys.contains(where: { (attributes[$0] as? NSNumber ?? 0) != (decoration[$0] ?? 0) }) else { return }
        for key in keys { attributes[key] = decoration[key] }
        view.defaultTextAttributes = attributes
    }

    static func assign<Root: AnyObject, Value: Equatable>(
        _ value: Value, to view: Root, _ keyPath: ReferenceWritableKeyPath<Root, Value>
    ) {
        if view[keyPath: keyPath] != value { view[keyPath: keyPath] = value }
    }

    /// 確定キーの種類を変える。入力中に変えたときはキーボードを読み直す（読み直さないと前のキーのまま出る）。
    static func assignReturnKey<View: UIView>(
        _ value: UIReturnKeyType, to view: View, _ keyPath: ReferenceWritableKeyPath<View, UIReturnKeyType>
    ) {
        guard view[keyPath: keyPath] != value else { return }
        view[keyPath: keyPath] = value
        if view.isFirstResponder { view.reloadInputViews() }
    }

    /// 12 節の `lineHeight` を、行と行の間に足す量に直す（`sduiTextStyle` の lineSpacing と同じ。大きさは Dynamic Type に従う）。
    static func lineSpacing(_ textStyle: SduiTextStyle, font: UIFont, _ environment: EnvironmentValues) -> CGFloat {
        guard let lineHeight = textStyle.lineHeight else { return 0 }
        let traits = UITraitCollection(preferredContentSizeCategory: UIContentSizeCategory(environment.dynamicTypeSize))
        let scaled = UIFontMetrics(forTextStyle: .body).scaledValue(for: CGFloat(lineHeight), compatibleWith: traits)
        return max(0, scaled - font.lineHeight)
    }

    /// 文字の大きさ・太さ・書体・斜体は sduiTextStyle と同じ（大きさは Dynamic Type に従う）。
    static func font(_ textStyle: SduiTextStyle, _ environment: EnvironmentValues) -> UIFont {
        let traits = UITraitCollection(preferredContentSizeCategory: UIContentSizeCategory(environment.dynamicTypeSize))
        let size = UIFontMetrics(forTextStyle: .body).scaledValue(
            for: CGFloat(textStyle.fontSize ?? SduiTextStyle.defaultFontSize), compatibleWith: traits
        )
        let weight = textStyle.fontWeight.map(weight)
        let font = face(textStyle.fontFamily, size: size, weight: weight, fonts: environment.sduiFonts)
        return textStyle.italic == true ? italic(font) : font
    }

    /// 斜体にする。斜体の無い書体は、そのまま返す。
    private static func italic(_ font: UIFont) -> UIFont {
        let descriptor = font.fontDescriptor
        let slanted = descriptor.withSymbolicTraits(descriptor.symbolicTraits.union(.traitItalic))
        return slanted.map { UIFont(descriptor: $0, size: font.pointSize) } ?? font
    }

    /// `fontFamily` の書体（`SduiTextStyle.font` と同じ決め方）。登録の無い `@font/<名前>` は標準の書体。
    private static func face(
        _ family: SduiFontFamily?, size: CGFloat, weight: UIFont.Weight?, fonts: [[Unicode.Scalar]: String]
    ) -> UIFont {
        let system = UIFont.systemFont(ofSize: size, weight: weight ?? .regular)
        func designed(_ design: UIFontDescriptor.SystemDesign) -> UIFont {
            system.fontDescriptor.withDesign(design).map { UIFont(descriptor: $0, size: size) } ?? system
        }
        switch family {
        case .serif: return designed(.serif)
        case .rounded: return designed(.rounded)
        case .monospace: return UIFont.monospacedSystemFont(ofSize: size, weight: weight ?? .regular)
        case let .custom(name):
            guard let base = fonts[Array(name.unicodeScalars)].flatMap({ UIFont(name: $0, size: size) }) else { return system }
            guard let weight else { return base }
            // 太さの指定があれば、同じ書体の仲間からその太さに近いものを選ぶ。
            let traits: [UIFontDescriptor.TraitKey: Any] = [.weight: weight.rawValue]
            let weighted = UIFont(descriptor: UIFontDescriptor(fontAttributes: [.family: base.familyName, .traits: traits]), size: size)
            guard weighted.familyName == base.familyName else { return base }
            return base.fontDescriptor.symbolicTraits.contains(.traitItalic) ? italic(weighted) : weighted
        case .system, nil: return system
        }
    }

    /// 書体・色のほかの文字の飾り（`letterSpacing`・`textDecoration`）。無ければ空。
    static func decoration(_ textStyle: SduiTextStyle, _ environment: EnvironmentValues) -> [NSAttributedString.Key: NSNumber] {
        var result: [NSAttributedString.Key: NSNumber] = [:]
        if let spacing = textStyle.letterSpacing {
            result[.kern] = NSNumber(value: sduiScaledTextSize(spacing, dynamicTypeSize: environment.dynamicTypeSize))
        }
        let single = NSNumber(value: NSUnderlineStyle.single.rawValue)
        if textStyle.textDecoration == .underline { result[.underlineStyle] = single }
        if textStyle.textDecoration == .strikethrough { result[.strikethroughStyle] = single }
        return result
    }

    /// 色の指定が無ければ label（外の前景色は継がない）。
    static func color(_ textStyle: SduiTextStyle) -> UIColor {
        textStyle.color.map { UIColor($0.swiftUI) } ?? UIColor.label
    }

    /// 揃えは SwiftUI の環境の向きで決める（start は先頭の側、end は末尾の側）。
    static func alignment(_ textStyle: SduiTextStyle, _ environment: EnvironmentValues) -> NSTextAlignment {
        let rightToLeft = environment.layoutDirection == .rightToLeft
        return switch textStyle.textAlign {
        case .start, nil: rightToLeft ? .right : .left
        case .center: .center
        case .end: rightToLeft ? .left : .right
        }
    }

    /// `fontWeight`（100〜900）を UIKit の太さにする（`SduiTextStyle.weight` と同じ区切り）。
    static func weight(_ value: Int) -> UIFont.Weight {
        switch value {
        case ..<150: .ultraLight
        case ..<250: .thin
        case ..<350: .light
        case ..<450: .regular
        case ..<550: .medium
        case ..<650: .semibold
        case ..<750: .bold
        case ..<850: .heavy
        default: .black
        }
    }

    @MainActor
    final class Coordinator: SduiTextEntryCoordinator, UITextFieldDelegate {
        @objc func editingChanged(_ view: UITextField) {
            check(view)
            // 幅の提案が無いとき（横の scroll の中など）は文字の幅に合わせるので、測り直させる。
            view.invalidateIntrinsicContentSize()
        }

        func textFieldDidChangeSelection(_ view: UITextField) { selectionChanged(view) }

        func textFieldDidBeginEditing(_ view: UITextField) { outsideTap.begin(view) }

        func textFieldDidEndEditing(_ view: UITextField) { endEditing(view) }

        func textFieldShouldReturn(_ view: UITextField) -> Bool {
            submit(view)
            return false
        }

        /// キーボードの上の確定のボタンを足す・外す（仕様 13.1 節）。
        func updateSubmitBar(_ view: UITextField, needed: Bool) {
            guard needed != (view.inputAccessoryView != nil) else { return }
            if needed {
                let bar = UIToolbar(frame: CGRect(x: 0, y: 0, width: 320, height: 44))
                let done = UIBarButtonItem(barButtonSystemItem: .done, target: self, action: #selector(submitFromBar))
                bar.items = [UIBarButtonItem(barButtonSystemItem: .flexibleSpace, target: nil, action: nil), done]
                bar.sizeToFit()
                view.inputAccessoryView = bar
                submitBarField = view
            } else {
                view.inputAccessoryView = nil
            }
            if view.isFirstResponder { view.reloadInputViews() }
        }

        /// 確定のボタンを足した欄。
        private weak var submitBarField: UITextField?

        @objc private func submitFromBar() {
            // キーボードが下がる間に続けて押されても、2 回は確定しない。
            guard let view = submitBarField, view.isFirstResponder else { return }
            submit(view)
        }
    }
}

extension SduiSubmitLabel {
    /// iOS の確定キーの種類。
    var uiKit: UIReturnKeyType {
        switch self {
        case .done: .done
        case .next: .next
        case .send: .send
        case .search: .search
        case .go: .go
        }
    }
}
#endif
