#if canImport(SwiftUI) && os(iOS)
@_spi(Renderer) import SduiNativeCore
import SwiftUI
import UIKit

/// iOS の複数行の `textField`（`maxRows` が 2 以上。仕様 13.1 節）。`UITextView` を包む。
///
/// 1 行の欄（`SduiUIKitTextField`）と同じく、受け付けるかはコアの `TextField.accept` に変換中かを渡して決め、変換中は表示を戻さない。
/// 高さは `minRows` 行から入力に合わせて `maxRows` 行まで伸び、超えた分は欄の中でスクロールする。確定キーは `submitLabel` が無ければ
/// 改行のキー（Return で改行を入れる）、あれば改行を入れずに `onSubmit` を実行する（`TextField.returnInsertsNewline`）。
struct SduiUIKitTextView: UIViewRepresentable {
    let input: SduiTextInput

    private var field: SduiComponent.TextField { input.field }
    private var textStyle: SduiTextStyle { input.textStyle }

    func makeCoordinator() -> Coordinator { Coordinator(input) }

    func makeUIView(context: Context) -> SduiGrowingTextView {
        let view = SduiGrowingTextView()
        view.delegate = context.coordinator
        view.backgroundColor = .clear
        // 1 行の欄と同じく、文字の周りに余白を足さない（余白は共通のスタイルの padding で付ける）。
        view.textContainerInset = .zero
        view.textContainer.lineFragmentPadding = 0
        view.setContentHuggingPriority(.defaultLow, for: .horizontal)
        view.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        view.text = input.current
        view.updatePlaceholder()
        return view
    }

    func updateUIView(_ view: SduiGrowingTextView, context: Context) {
        context.coordinator.input = input
        context.coordinator.focus.update(
            input.focus, view: view, enabled: context.environment.isEnabled && !input.disabled
        )
        configure(view, environment: context.environment)
        context.coordinator.syncIfChanged(view)
    }

    static func dismantleUIView(_ view: SduiGrowingTextView, coordinator: Coordinator) {
        coordinator.dismantle()
    }

    func sizeThatFits(_ proposal: ProposedViewSize, uiView: SduiGrowingTextView, context: Context) -> CGSize? {
        // 幅の提案が無いとき（横の scroll の中など）は、折り返さない中身（無ければ placeholder）の幅にする。
        let width = proposal.width.flatMap { $0.isFinite ? $0 : nil } ?? uiView.naturalWidth()
        return CGSize(width: width, height: uiView.height(forWidth: width))
    }

    private func configure(_ view: SduiGrowingTextView, environment: EnvironmentValues) {
        typealias Field = SduiUIKitTextField
        Field.assign(field.minRows, to: view, \.minRows)
        Field.assign(field.maxRows, to: view, \.maxRows)
        view.accessibilityLabel = input.name
        Field.assign(field.placeholder, to: view, \.placeholder)
        Field.assign(field.keyboard.uiKit, to: view, \.keyboardType)
        Field.assign(field.contentType?.uiKit, to: view, \.textContentType)
        Field.assign(field.capitalization.uiKit, to: view, \.autocapitalizationType)
        Field.assign(field.autocorrects ? UITextAutocorrectionType.default : UITextAutocorrectionType.no, to: view, \.autocorrectionType)
        Field.assignReturnKey(field.submitLabel?.uiKit ?? .default, to: view, \.returnKeyType)
        let enabled = environment.isEnabled && !input.disabled
        Field.assign(enabled, to: view, \.isEditable)
        // 使えない欄は、1 行の欄（isEnabled が偽）と同じく選んだりコピーしたりもできない。
        Field.assign(enabled, to: view, \.isSelectable)
        let font = Field.font(textStyle, environment)
        view.setLook(
            font: font,
            color: Field.color(textStyle),
            alignment: Field.alignment(textStyle, environment),
            lineSpacing: Field.lineSpacing(textStyle, font: font, environment),
            decoration: Field.decoration(textStyle, environment)
        )
    }

    @MainActor
    final class Coordinator: SduiTextEntryCoordinator, UITextViewDelegate {
        func textViewDidChange(_ view: UITextView) {
            check(view)
            // 打った文字は typingAttributes の見た目で入るので、付け直さない。
            (view as? SduiGrowingTextView)?.textChanged(reapply: false)
        }

        func textViewDidChangeSelection(_ view: UITextView) { selectionChanged(view) }

        func textViewDidBeginEditing(_ view: UITextView) { outsideTap.begin(view) }

        func textViewDidEndEditing(_ view: UITextView) { endEditing(view) }

        func textView(_ view: UITextView, shouldChangeTextIn range: NSRange, replacementText text: String) -> Bool {
            // 確定キー（ソフトキーボードの確定キーと外付けのキーボードの Return。どちらも改行 1 文字で来る）だけを見る。
            // 2 文字以上の貼り付け・変換中の入力はそのまま通す（改行 1 文字だけの貼り付けは、確定キーと見分けられないので確定にする）。
            guard text == "\n", view.markedTextRange == nil, !input.field.returnInsertsNewline else { return true }
            submit(view)
            return false
        }
    }
}

/// 行数で高さを決める `UITextView`。中身の高さを `minRows`〜`maxRows` 行に収め、超えたら中でスクロールする。
final class SduiGrowingTextView: UITextView {
    var minRows = 1 { didSet { if minRows != oldValue { invalidateIntrinsicContentSize() } } }
    var maxRows = 1 { didSet { if maxRows != oldValue { invalidateIntrinsicContentSize() } } }
    var placeholder = "" { didSet { applyPlaceholder() } }

    /// 最後に指定した文字の見た目。`font` は先頭の文字の属性を返す（日本語・絵文字は補った書体になる）ので、比べるのも行の高さを
    /// 測るのもこちらで行う。
    private var look: (
        font: UIFont, color: UIColor, alignment: NSTextAlignment, lineSpacing: CGFloat, decoration: [NSAttributedString.Key: NSNumber]
    )?

    /// 何も入っていないときに薄く出す `placeholder`（1 行の欄と同じ色）。欄の行数まで折り返す。
    private let placeholderLabel: UILabel = {
        let label = UILabel()
        label.textColor = .placeholderText
        label.isAccessibilityElement = false
        return label
    }()

    init() {
        super.init(frame: .zero, textContainer: nil)
        addSubview(placeholderLabel)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { nil }

    private var rowFont: UIFont { look?.font ?? .preferredFont(forTextStyle: .body) }
    private var rowSpacing: CGFloat { look?.lineSpacing ?? 0 }

    /// `rows` 行の高さ。行の間だけに `lineSpacing` を足す（12 節の `lineHeight`。SwiftUI の文字と同じ）。
    private func height(rows: Int) -> CGFloat {
        ceil(rowFont.lineHeight * CGFloat(rows) + rowSpacing * CGFloat(max(rows - 1, 0)))
    }

    /// 文字の見た目を変える。前と同じなら何もしない（変換中に属性を入れ直すと、未確定の文字が解除されうる）。
    func setLook(
        font: UIFont, color: UIColor, alignment: NSTextAlignment, lineSpacing: CGFloat, decoration: [NSAttributedString.Key: NSNumber]
    ) {
        if let look, look.font == font, look.color == color, look.alignment == alignment, look.lineSpacing == lineSpacing,
           look.decoration == decoration { return }
        look = (font, color, alignment, lineSpacing, decoration)
        let paragraph = NSMutableParagraphStyle()
        paragraph.alignment = alignment
        paragraph.lineSpacing = lineSpacing
        var attributes: [NSAttributedString.Key: Any] = [.font: font, .foregroundColor: color, .paragraphStyle: paragraph]
        for (key, value) in decoration { attributes[key] = value }
        typingAttributes = attributes
        applyLook()
        applyPlaceholder()
        invalidateIntrinsicContentSize()
        setNeedsLayout()
    }

    /// `placeholder` を、色のほかは入力した文字と同じ見た目で作り直す。
    private func applyPlaceholder() {
        guard let look else {
            placeholderLabel.text = placeholder
            return
        }
        let paragraph = NSMutableParagraphStyle()
        paragraph.alignment = look.alignment
        paragraph.lineSpacing = look.lineSpacing
        var attributes: [NSAttributedString.Key: Any] = [
            .font: look.font, .foregroundColor: UIColor.placeholderText, .paragraphStyle: paragraph,
        ]
        for (key, value) in look.decoration { attributes[key] = value }
        placeholderLabel.attributedText = NSAttributedString(string: placeholder, attributes: attributes)
        // 入りきらない所は「…」で切る（属性の段落の既定は、切れた印を出さない）。
        placeholderLabel.lineBreakMode = .byTruncatingTail
    }

    /// 今の文字全体に見た目の属性を付け直す。変換中は付けない（確定したあとの textChanged で付け直す）。
    private func applyLook() {
        let attributes = typingAttributes
        guard markedTextRange == nil, look != nil else { return }
        let range = NSRange(location: 0, length: textStorage.length)
        guard range.length > 0 else { return }
        let selection = selectedRange
        textStorage.beginEditing()
        textStorage.setAttributes(attributes, range: range)
        textStorage.endEditing()
        selectedRange = selection
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        placeholderLabel.numberOfLines = max(maxRows, 1)
        let fitting = placeholderLabel.sizeThatFits(CGSize(width: bounds.width, height: .greatestFiniteMagnitude)).height
        placeholderLabel.frame = CGRect(x: 0, y: 0, width: bounds.width, height: min(ceil(fitting), height(rows: max(maxRows, 1))))
        // 中身が枠に収まっているあいだはスクロールさせない（伸びる前にカーソルへ送った位置が残り、1 行目が隠れるのを防ぐ）。
        let fits = contentSize.height <= bounds.height + 0.5
        if isScrollEnabled == fits { isScrollEnabled = !fits }
        if fits, contentOffset != .zero { contentOffset = .zero }
    }

    /// 外から付けた読み上げの名前。
    private var writtenLabel: String?

    override var accessibilityLabel: String? {
        // 打てない欄では、OS の名前は中の文字になることがあるので見ない（文字は値として読む）。
        get { writtenLabel ?? (isEditable ? super.accessibilityLabel : nil) ?? (placeholder.isEmpty ? nil : placeholder) }
        set {
            writtenLabel = newValue
            super.accessibilityLabel = newValue
        }
    }

    // 打てない・選べない `UITextView` は、OS が読み上げの要素として扱わず、名前も値も読まない。1 行の欄と同じく、使えない欄として読む。
    override var isAccessibilityElement: Bool {
        get { true }
        set { super.isAccessibilityElement = newValue }
    }

    override var accessibilityValue: String? {
        get {
            // 1 行の欄（OS の UITextField）と同じく、名前のある空の欄では placeholder も読む（名前が無ければ、名前として読む）。
            if writtenLabel != nil, text.isEmpty, !placeholder.isEmpty { return placeholder }
            return isEditable ? super.accessibilityValue : text
        }
        set { super.accessibilityValue = newValue }
    }

    override var accessibilityTraits: UIAccessibilityTraits {
        get { isEditable ? super.accessibilityTraits : super.accessibilityTraits.subtracting(.staticText).union(.notEnabled) }
        set { super.accessibilityTraits = newValue }
    }

    func updatePlaceholder() {
        placeholderLabel.isHidden = !(text ?? "").isEmpty
    }

    /// 文字が変わった（打った・外から合わせた・戻した）。見た目の属性を付け直し、`placeholder` を出し分け、高さを測り直させる。
    func textChanged(reapply: Bool = true) {
        if reapply { applyLook() }
        updatePlaceholder()
        invalidateIntrinsicContentSize()
        setNeedsLayout()
    }

    override var intrinsicContentSize: CGSize {
        CGSize(width: UIView.noIntrinsicMetric, height: height(forWidth: bounds.width))
    }

    /// 幅の提案が無いときの幅。折り返さない中身（空なら placeholder）の幅。
    func naturalWidth() -> CGFloat {
        let unlimited = CGSize(width: CGFloat.greatestFiniteMagnitude, height: .greatestFiniteMagnitude)
        let content = (text ?? "").isEmpty ? placeholderLabel.sizeThatFits(unlimited).width : sizeThatFits(unlimited).width
        return max(ceil(content), 1)
    }

    /// 幅 `width` のときの高さ。中身の高さを `minRows`〜`maxRows` 行の高さに収める。
    func height(forWidth width: CGFloat) -> CGFloat {
        let lower = height(rows: minRows)
        let upper = height(rows: max(maxRows, minRows))
        guard width > 0 else { return lower }
        let content = ceil(sizeThatFits(CGSize(width: width, height: .greatestFiniteMagnitude)).height)
        return min(max(content, lower), upper)
    }
}
#endif
