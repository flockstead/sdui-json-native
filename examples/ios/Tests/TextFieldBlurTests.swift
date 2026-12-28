@_spi(Renderer) import SduiNative
@_spi(Renderer) import SduiNativeCore
import SwiftUI
import UIKit
import XCTest

/// `textField` からフォーカスが外れたら `onBlur` を実行する（仕様 13.1 節）。ほかの欄へ移ったとき、確定キーで外したとき
/// （`onSubmit` の後）、`onSubmit` の `focus` で次の欄へ移ったとき（移った後に前の欄の `onBlur`）。二つ目の欄は部品の中に置き、使う側の `id` とつないだ名前で指す。Android は `SduiFocusTest` が同じ形で見る。
@MainActor
final class TextFieldBlurTests: XCTestCase {
    func testLosingTheFocusRunsOnBlurAfterOnSubmit() throws {
        let document = try SduiDocument.parse(Data("""
        {"version": 1, "state": {"a": "", "b": ""},
         "components": {"field": {"body": {"type": "column", "children": [
           {"type": "textField", "id": "input", "props": {"bind": "b", "placeholder": "二つ目"},
            "onSubmit": {"type": "track", "name": "submitB"},
            "onBlur": {"type": "track", "name": "blurB"}}]}}},
         "body": {"type": "column", "children": [
           {"type": "textField", "props": {"bind": "a", "placeholder": "一つ目", "submitLabel": "next"},
            "onSubmit": [{"type": "track", "name": "submitA"}, {"type": "focus", "target": "second/input"}],
            "onBlur": {"type": "track", "name": "blurA"}},
           {"type": "@component/field", "id": "second"}
         ]}}
        """.utf8))
        let recorder = TrackRecorder()
        try render(view: SduiView(document: document).sduiActionHandler(recorder)) { window in
            let first = try field("一つ目", in: window)
            let second = try field("二つ目", in: window)
            XCTAssertTrue(first.becomeFirstResponder(), "一つ目の欄にフォーカスが移らない")
            Self.wait(seconds: 0.2)
            XCTAssertEqual(recorder.names, [], "フォーカスを得ただけで onBlur が走った")

            // ほかの欄へ移る。
            XCTAssertTrue(second.becomeFirstResponder(), "二つ目の欄にフォーカスが移らない")
            Self.waitUntil(seconds: 3) { recorder.names.count >= 1 }
            XCTAssertEqual(recorder.names, ["blurA"])

            // 確定キー（キーボードの確定キーと同じ入り口）。onSubmit の focus で一つ目から二つ目へ移る。
            XCTAssertTrue(first.becomeFirstResponder(), "一つ目の欄にフォーカスが戻らない")
            Self.waitUntil(seconds: 3) { recorder.names.count >= 2 }
            _ = first.delegate?.textFieldShouldReturn?(first)
            Self.waitUntil(seconds: 3) { recorder.names.count >= 4 && second.isFirstResponder }
            XCTAssertEqual(recorder.names, ["blurA", "blurB", "submitA", "blurA"])
            XCTAssertTrue(second.isFirstResponder, "onSubmit の focus で二つ目へ移らない")

            // 確定キーでキーボードを下げる（focus の無い onSubmit）。onSubmit の後に onBlur。
            _ = second.delegate?.textFieldShouldReturn?(second)
            Self.waitUntil(seconds: 3) { recorder.names.count >= 6 }
            XCTAssertEqual(recorder.names, ["blurA", "blurB", "submitA", "blurA", "submitB", "blurB"])
        }
    }

    /// iPhone の数字のキーボードには確定キーが無いので、`onSubmit` を書いた欄にはキーボードの上のボタンを足す（仕様 13.1 節）。
    /// 押すと確定キーと同じに動く。文字のキーボードの欄と、確定することを書いていない数字の欄には足さない。
    func testNumberKeyboardsCanSubmit() throws {
        try XCTSkipIf(UIDevice.current.userInterfaceIdiom != .phone, "iPad の数字のキーボードには確定キーがある")
        let document = try SduiDocument.parse(Data("""
        {"version": 1, "state": {"a": "", "b": "", "c": ""},
         "body": {"type": "column", "children": [
           {"type": "textField", "props": {"bind": "a", "placeholder": "郵便番号", "keyboard": "number"},
            "onSubmit": [{"type": "track", "name": "submitA"}, {"type": "focus", "target": "second"}],
            "onBlur": {"type": "track", "name": "blurA"}},
           {"type": "textField", "id": "second", "props": {"bind": "b", "placeholder": "番地"},
            "onSubmit": {"type": "track", "name": "submitB"}},
           {"type": "textField", "props": {"bind": "c", "placeholder": "数", "keyboard": "number"}},
           {"type": "textField", "props": {"bind": "c", "placeholder": "電話", "keyboard": "phone", "submitLabel": "next"}}
         ]}}
        """.utf8))
        let recorder = TrackRecorder()
        try render(view: SduiView(document: document).sduiActionHandler(recorder)) { window in
            let first = try field("郵便番号", in: window)
            let second = try field("番地", in: window)
            XCTAssertNil(second.inputAccessoryView, "確定キーのあるキーボードにもボタンが付いた")
            XCTAssertNil(try field("数", in: window).inputAccessoryView, "確定することを書いていない欄にもボタンが付いた")
            XCTAssertNotNil(try field("電話", in: window).inputAccessoryView, "submitLabel を書いた電話の欄にボタンが無い")
            XCTAssertTrue(first.becomeFirstResponder(), "数字の欄にフォーカスが移らない")
            let bar = try XCTUnwrap(first.inputAccessoryView as? UIToolbar, "数字のキーボードに確定のボタンが無い")
            let done = try XCTUnwrap(bar.items?.last)
            XCTAssertTrue(UIApplication.shared.sendAction(try XCTUnwrap(done.action), to: done.target, from: done, for: nil))
            Self.waitUntil(seconds: 3) { recorder.names.count >= 2 && second.isFirstResponder }
            XCTAssertEqual(recorder.names, ["submitA", "blurA"])
            XCTAssertTrue(second.isFirstResponder, "onSubmit の focus で次の欄へ移らない")
        }
    }

    /// 入力中の欄の表示を置き換えても（上限を超えた文字を断る、`onChange` が大文字にする・打つ前と同じ値に戻す）、カーソルが前と同じ文字の間に残る
    /// （仕様 13.1 節）。置く所の決め方はコアの表が見る。Android は `SduiCaretTest` が同じ形で見る。
    func testReplacingTheTextKeepsTheCaret() throws {
        let document = try SduiDocument.parse(Data("""
        {"version": 1, "state": {"a": "abcd", "b": "abcd", "c": "abcd", "d": "1234"},
         "body": {"type": "column", "children": [
           {"type": "textField", "props": {"bind": "a", "placeholder": "上限", "maxLength": 4}},
           {"type": "textField", "props": {"bind": "b", "placeholder": "大文字"},
            "onChange": {"type": "setState", "path": "b", "value": "${uppercase(state.b)}"}},
           {"type": "textField", "props": {"bind": "c", "maxLength": 4, "maxRows": 3}},
           {"type": "textField", "props": {"bind": "d", "placeholder": "数字だけ"},
            "onChange": {"type": "setState", "path": "d", "value": "${replace(state.d, 'x', '')}"}}
         ]}}
        """.utf8))
        try render(view: SduiView(document: document)) { window in
            let limited = try field("上限", in: window)
            let long = try XCTUnwrap(Self.first(in: window) { $0 is UITextView } as? UITextView, "複数行の欄が出ない")
            let fields: [(any UITextInput & UIView, String, Int)] = [
                (limited, "abcd", 2), (try field("大文字", in: window), "ABXCD", 3), (long, "abcd", 2), (try field("数字だけ", in: window), "1234", 2),
            ]
            for (view, text, caret) in fields {
                XCTAssertTrue(view.becomeFirstResponder(), "欄にフォーカスが移らない")
                let place = try XCTUnwrap(view.position(from: view.beginningOfDocument, offset: 2))
                view.selectedTextRange = view.textRange(from: place, to: place)
                view.insertText("x")
                Self.waitUntil(seconds: 3) { Self.text(of: view) == text }
                XCTAssertEqual(Self.text(of: view), text)
                XCTAssertEqual(Self.caret(of: view), caret, "\(text) のカーソル")
            }
        }
    }

    /// `onChange` が触る前と同じ値に書き戻したら、表示も戻る（仕様 13.1 節・14.3 節・14.4 節。値が変わらないので、描き直しのきっかけが無い）。
    /// 入力欄は上のテストが見る。Android は `SduiWriteBackTest` が同じ形で見る。
    func testWritingTheOldValueBackResetsTheDisplay() throws {
        let document = try SduiDocument.parse(Data("""
        {"version": 1, "state": {"on": false, "page": 0, "top": 0},
         "body": {"type": "column", "children": [
           {"type": "toggle", "props": {"bind": "on", "label": "切り替え"},
            "onChange": [{"type": "setState", "path": "on", "value": false}, {"type": "swipeCard", "target": "cards", "direction": "right"}]},
           {"type": "pager", "props": {"bind": "page", "items": [1, 2], "height": 120},
            "template": {"type": "text", "props": {"text": "${item}"}},
            "onChange": [{"type": "setState", "path": "page", "value": 0}, {"type": "swipeCard", "target": "cards", "direction": "right"}]},
           {"type": "swipeCards", "id": "cards", "props": {"bind": "top", "items": [1, 2], "height": 120},
            "template": {"type": "text", "props": {"text": "${item}"}},
            "onSwipeRight": [{"type": "setState", "path": "top", "value": 0}, {"type": "track", "name": "カード${item}"}]}
         ]}}
        """.utf8))
        let recorder = TrackRecorder()
        try render(view: SduiView(document: document).sduiActionHandler(recorder)) { window in
            var paging: UIScrollView?
            Self.waitUntil(seconds: 10) {
                paging = Self.first(in: window) { ($0 as? UIScrollView)?.isPagingEnabled == true } as? UIScrollView
                return paging != nil
            }
            let toggle = try XCTUnwrap(Self.first(in: window) { $0 is UISwitch } as? UISwitch, "スイッチが出ない")
            toggle.setOn(true, animated: false)
            toggle.sendActions(for: .valueChanged)
            Self.waitUntil(seconds: 5) { recorder.names.count >= 1 && !toggle.isOn }
            XCTAssertFalse(toggle.isOn, "スイッチの表示が戻らない")
            Self.wait(seconds: 0.3)
            // 指で 1 ページ送ったときと同じ知らせを出す。
            let scroll = try XCTUnwrap(paging, "pager が出ない")
            scroll.delegate?.scrollViewWillBeginDragging?(scroll)
            scroll.setContentOffset(CGPoint(x: scroll.bounds.width, y: 0), animated: false)
            scroll.delegate?.scrollViewDidEndDragging?(scroll, willDecelerate: false)
            scroll.delegate?.scrollViewDidEndDecelerating?(scroll)

            Self.waitUntil(seconds: 5) { recorder.names.count >= 2 && abs(scroll.contentOffset.x) < 1 }
            XCTAssertEqual(recorder.names, ["カード1", "カード1"], "払ったカードが戻らない（2 回目は同じカードを払う）")
            XCTAssertEqual(scroll.contentOffset.x, 0, accuracy: 1, "ページが戻らない")
        }
    }

    private static func text(of view: UIView) -> String? {
        (view as? UITextField)?.text ?? (view as? UITextView)?.text
    }

    private static func caret(of view: any UITextInput) -> Int? {
        guard let range = view.selectedTextRange else { return nil }
        return view.offset(from: view.beginningOfDocument, to: range.end)
    }

    private func field(_ placeholder: String, in window: UIWindow) throws -> UITextField {
        var found: UITextField?
        Self.waitUntil(seconds: 10) {
            found = Self.first(in: window) { ($0 as? UITextField)?.placeholder == placeholder } as? UITextField
            return found != nil
        }
        return try XCTUnwrap(found, "置き字「\(placeholder)」の入力欄が出ない")
    }
}
