#if canImport(SwiftUI) && os(iOS)
@_spi(Renderer) import SduiNativeCore
import SwiftUI
import UIKit

/// `textField` を描く UIKit の欄。1 行の欄（`UITextField`）と複数行の欄（`UITextView`）を同じに扱う。
@MainActor
protocol SduiTextEntryView: UIView, UITextInput {
    /// 今の表示。
    var shownText: String { get }
    /// 表示を置き換える。入力中なら、カーソルを前と同じ文字の間に残す。
    func replaceText(_ value: String)
}

extension UITextField: SduiTextEntryView {
    var shownText: String { text ?? "" }

    func replaceText(_ value: String) {
        guard isFirstResponder else { return text = value }
        keepingCaret(from: shownText, to: value) { text = value }
    }
}

extension UITextView: SduiTextEntryView {
    var shownText: String { text ?? "" }

    func replaceText(_ value: String) {
        if isFirstResponder {
            keepingCaret(from: shownText, to: value) { text = value }
        } else {
            text = value
        }
        // 代入では textViewDidChange が来ないので、見た目と高さをここで合わせ直す。
        (self as? SduiGrowingTextView)?.textChanged()
    }
}

/// UIKit の欄の通知を受けて、入力を確かめて書き、表示を `bind` の値に合わせる係（仕様 13.1 節）。1 行の欄と複数行の欄に共通の分。
@MainActor
class SduiTextEntryCoordinator: NSObject {
    var input: SduiTextInput
    /// `focus` アクションの表への登録。
    let focus = SduiFocusRegistration()
    /// 入力中に欄の外をタップしたらキーボードを下げる（仕様 13.1 節）。
    let outsideTap = SduiOutsideTap()
    /// 最後に合わせた `current`（外から変わったかを見る）。
    private var lastCurrent: String
    /// 前に確かめたときに変換中だったか（確定を見つけるため）。
    private var wasComposing = false
    /// 最後に入力を確かめる直前の位置（その後にほかの列が書いたかを見る）。変換は必ず `check` を通ってから始まるので、
    /// 初めの 0 のまま変換中の判定に使うことはない。
    private var mark: Int64 = 0
    /// 最後に確かめたときの表示（文字の変わらない通知を見分ける）。
    private var lastText: String?
    /// 確定キーの処理の中か（その間に外れたフォーカスの onBlur を onSubmit の後に回す）。
    private var submitting = false
    private var blurAfterSubmit = false

    init(_ input: SduiTextInput) {
        self.input = input
        lastCurrent = input.current
    }

    /// 外から値が変わったときだけ表示を合わせる（描き直しのたびに合わせると、打った直後の文字を古い値で消しうる）。
    /// 変換中は合わせない（変換を壊さない。確定したときに確かめ直す）。
    func syncIfChanged(_ view: any SduiTextEntryView) {
        guard !sameText(lastCurrent, input.current) else { return }
        lastCurrent = input.current
        sync(view)
    }

    /// 画面から外れた。入力中のままでも、窓に付けたタップの認識を残さない。
    func dismantle() {
        outsideTap.remove()
        focus.remove()
    }

    /// カーソルか選んだ所が変わった。文字が変わらない確定（ひらがなのまま確定）では、文字が変わった通知が来ないことがあるので、
    /// 変換が終わっていたら確かめ直す。
    func selectionChanged(_ view: any SduiTextEntryView) {
        if wasComposing, view.markedTextRange == nil { check(view) }
    }

    func endEditing(_ view: any SduiTextEntryView) {
        outsideTap.remove()
        // 欄を離れたら変換は終わっているので、確定したものとして確かめ直す（同じ入力なら何もしない）。
        check(view, confirmed: true)
        // 確定キーで外したときは、onSubmit を先に実行してから onBlur（Android と同じ順。仕様 13.1 節）。
        if submitting { blurAfterSubmit = true } else { input.blur() }
    }

    /// 確定キーが押された。
    func submit(_ view: any SduiTextEntryView) {
        // 確定の通知が来ていなくても、送る前に表示と Store をそろえる。
        check(view, confirmed: true)
        // キーボードを先に下げてから onSubmit（仕様 9 節の注）。下げて来る onBlur は onSubmit の後に回す。
        submitting = true
        view.resignFirstResponder()
        submitting = false
        input.submit()
        if blurAfterSubmit {
            blurAfterSubmit = false
            input.blur()
        }
    }

    /// `bind` の値が変わった。表示を今の値に合わせる。
    /// 変換中は、ほかのアクションが書いた値（送信で欄を空にしたなど）だけ合わせ、変換を終える。この欄の onChange が
    /// 書き換えたときは合わせない（打っている文字が勝つ）。
    private func sync(_ view: any SduiTextEntryView) {
        let now = input.latest()
        let composing = view.markedTextRange != nil
        let outside = composing && input.origin.outside(since: mark)
        if SduiComponent.TextField.syncsDisplay(shown: view.shownText, value: now, composing: composing, outside: outside) {
            view.replaceText(now)
            lastText = now
        }
    }

    /// 入力を書いた後、`onChange` が打つ前と同じ値に書き戻す（数字だけ残すなど）と、描き直しの合図が来ないことがあるので、
    /// 列が走った頃にもう一度合わせる。
    private func syncLater(_ view: any SduiTextEntryView) {
        Task { [weak self, weak view] in
            try? await Task.sleep(nanoseconds: 50_000_000)
            guard let self, let view else { return }
            sync(view)
        }
    }

    /// 今の表示を確かめ、受け付けたら書く。受け付けず変換中でなければ表示を今の値に戻す。
    /// `confirmed` なら、未確定の文字が残っていても確定したものとして確かめる。
    func check(_ view: any SduiTextEntryView, confirmed: Bool = false) {
        let text = view.shownText
        // ほかの列が書いた後、表示を合わせる前に、文字の変わらない通知（確定・選択）が来たら、前の文字を書き戻さずに合わせる
        // （書き戻すと、送信のボタンで空にしたのが消える）。
        if let lastText, sameText(text, lastText), input.origin.outside(since: mark) {
            let now = input.latest()
            if !sameText(now, text) {
                view.replaceText(now)
                self.lastText = now
                wasComposing = false
                return
            }
        }
        let composing = !confirmed && view.markedTextRange != nil
        wasComposing = composing
        mark = input.origin.mark
        let result = input.field.accept(view.shownText, current: input.latest(), composing: composing)
        if let write = result.write {
            lastCurrent = write
            input.commit(write)
            syncLater(view)
        }
        if let revert = result.revert { view.replaceText(revert) }
        lastText = view.shownText
    }
}

/// 入力中に欄の外をタップしたらキーボードを下げる（仕様 13.1 節）。窓に付けたタップの認識で、入力中だけ付ける。
/// 1 行の欄（`UITextField`）と複数行の欄（`UITextView`）で同じものを使う。
@MainActor
final class SduiOutsideTap: NSObject, UIGestureRecognizerDelegate {
    private var tap: UITapGestureRecognizer?
    /// 入力中の欄（欄を強く持たない）。
    private weak var editing: UIView?

    func begin(_ view: UIView) {
        guard tap == nil, let window = view.window else { return }
        let tap = UITapGestureRecognizer(target: self, action: #selector(tapped(_:)))
        // タップそのものは下のビューに届ける（ボタンは押せたまま、キーボードだけ下げる）。
        tap.cancelsTouchesInView = false
        tap.delaysTouchesEnded = false
        tap.delegate = self
        window.addGestureRecognizer(tap)
        self.tap = tap
        editing = view
    }

    func remove() {
        if let tap { tap.view?.removeGestureRecognizer(tap) }
        tap = nil
        editing = nil
    }

    @objc private func tapped(_ tap: UITapGestureRecognizer) {
        editing?.resignFirstResponder()
    }

    func gestureRecognizer(_ gesture: UIGestureRecognizer, shouldReceive touch: UITouch) -> Bool {
        // 欄の中（カーソルを動かす・選ぶ）や、ほかの入力欄へ移るタップでは下げない。
        var view = touch.view
        while let current = view {
            if current is UITextField || current is UITextView { return false }
            view = current.superview
        }
        return true
    }

    func gestureRecognizer(_ gesture: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer) -> Bool {
        // ボタン・スクロールなど、ほかの認識を止めない。
        true
    }
}

extension UITextInput {
    /// 入力中の欄の表示を `value` に置き換える間、カーソルを前と同じ文字の間に残す（コアの `TextField.caret`。仕様 13.1 節）。
    /// 代入だけでは、OS がカーソルを末尾へ移す。
    @MainActor
    fileprivate func keepingCaret(from shown: String, to value: String, replace: () -> Void) {
        let old = selectedTextRange.map { offset(from: beginningOfDocument, to: $0.end) }
        replace()
        guard let old else { return }
        let caret = SduiComponent.TextField.caret(old, from: shown, to: value)
        if let place = position(from: beginningOfDocument, offset: caret) { selectedTextRange = textRange(from: place, to: place) }
    }
}
#endif
