#if canImport(SwiftUI)
@_spi(Renderer) import SduiNativeCore
import Foundation
import SwiftUI

/// 入力系（`textField`・`toggle`・`datePicker`・`calendar`・`slider`・`picker`）を描き、入力を `bind` に書く。
extension SduiNodeView {
    /// 文字を打つ欄。
    @ViewBuilder
    func textFieldContent(_ field: SduiComponent.TextField, props: [String: JsonValue], propsLocation: String) -> some View {
        let textStyle = SduiTextStyle.resolve(props, location: propsLocation, theme: context.theme, report: context.report)
        let value = field.bind.map { context.model.store.value(at: $0) } ?? .null
        let store = context.model.store
        SduiTextFieldView(input: SduiTextInput(
            name: inputName(props),
            field: field,
            current: SduiComponent.TextField.text(of: value, location: "\(propsLocation).bind", report: context.report),
            latest: {
                // 報告は描画の方で出すので、ここでは出さない。
                SduiComponent.TextField.text(of: field.bind.map { store.value(at: $0) } ?? .null, location: "", report: nil)
            },
            textStyle: textStyle,
            // template の中の欄は、どの項目も同じ id なので id では選ばない（外すときだけ見る。仕様 9 節）。
            focus: SduiFocusSlot(id: itemKeys.isEmpty ? node.id : nil, scopedId: node.scopedId, targets: context.model.focusTargets),
            commit: { write(.string($0), to: field.bind, propsLocation: propsLocation) },
            submit: { fire("onSubmit") },
            submits: hasEvent("onSubmit"),
            blur: { fire("onBlur") },
            origin: SduiInputOrigin(model: context.model, key: gateKey("onChange"), bind: field.bind)
        ))
    }

    /// オン・オフの切り替え。
    @ViewBuilder
    func toggleContent(_ toggle: SduiComponent.Toggle, props: [String: JsonValue], propsLocation: String, hugs: SduiHugWidth) -> some View {
        let textStyle = SduiTextStyle.resolve(props, location: propsLocation, theme: context.theme, report: context.report)
        boundInput(bind: toggle.bind, showsValue: toggle.showsValue, props: props, propsLocation: propsLocation) { input in
            SduiToggleView(
                name: inputName(props),
                toggle: toggle,
                isOn: SduiComponent.Toggle.isOn(of: input.current, location: input.at, report: context.report),
                latest: { SduiComponent.Toggle.isOn(of: input.latest(), location: "", report: nil) },
                textStyle: textStyle,
                commit: { input.commit(.bool($0)) }
            )
        }
        .modifier(hugs)
    }

    /// 日付・時刻を選ぶ欄。
    @ViewBuilder
    func datePickerContent(_ picker: SduiComponent.DatePicker, props: [String: JsonValue], propsLocation: String, hugs: SduiHugWidth) -> some View {
        let textStyle = SduiTextStyle.resolve(props, location: propsLocation, theme: context.theme, report: context.report)
        boundInput(bind: picker.bind, showsValue: picker.showsValue, props: props, propsLocation: propsLocation) { input in
            SduiDatePickerView(
                name: inputName(props),
                picker: picker,
                date: SduiComponent.DatePicker.date(of: input.current, location: input.at, report: context.report),
                latest: input.latest,
                textStyle: textStyle,
                commit: { input.commit(.string($0)) }
            )
        }
        .modifier(hugs)
        // 中の文字の切れを、配置の検査ではこのノードに残す。
        .environment(\.sduiLayoutOwner, SduiLayoutOwner(location: location, itemKeys: itemKeys))
    }

    /// その場に出す月のカレンダー。
    @ViewBuilder
    func calendarContent(_ calendar: SduiComponent.Calendar, propsLocation: String) -> some View {
        let value = calendar.bind.map { context.model.store.value(at: $0) } ?? .null
        let store = context.model.store
        SduiCalendarView(
            calendar: calendar,
            selection: calendar.selection(of: value, location: "\(propsLocation).bind", report: context.report),
            latest: { calendar.bind.map { store.value(at: $0) } ?? .null },
            commit: { write($0, to: calendar.bind, propsLocation: propsLocation) }
        )
    }

    /// スライダー。動かしている間は書くだけで、指を離したときに onChange を実行する。
    @ViewBuilder
    func sliderContent(_ slider: SduiComponent.Slider, props: [String: JsonValue], propsLocation: String) -> some View {
        boundInput(bind: slider.bind, showsValue: slider.showsValue, props: props, propsLocation: propsLocation) { input in
            SduiSliderView(
                name: inputName(props),
                slider: slider,
                shown: slider.isRange
                    ? slider.bounds(of: input.current, location: input.at, report: context.report)
                    : slider.min...slider.value(of: input.current, location: input.at, report: context.report),
                latest: input.latest,
                write: input.move,
                finish: input.finish,
                release: input.release
            )
        }
    }

    /// 選択肢から 1 つ選ぶ欄。
    @ViewBuilder
    func pickerContent(_ picker: SduiComponent.Picker, props: [String: JsonValue], propsLocation: String, hugs: SduiHugWidth) -> some View {
        let textStyle = SduiTextStyle.resolve(props, location: propsLocation, theme: context.theme, report: context.report)
        boundInput(bind: picker.bind, showsValue: picker.showsValue, props: props, propsLocation: propsLocation) { input in
            SduiPickerView(
                name: inputName(props),
                picker: picker,
                selected: SduiComponent.Picker.selectedIndex(
                    of: input.current, options: picker.options, location: input.at, report: context.report
                ),
                latest: input.latest,
                textStyle: textStyle,
                commit: input.commit
            )
        }
        .modifier(hugs)
        // 中の文字の切れを、配置の検査ではこのノードに残す。
        .environment(\.sduiLayoutOwner, SduiLayoutOwner(location: location, itemKeys: itemKeys))
    }

    /// 表。`bind` があれば並べ替えの状態を読んで行を並べ替え、`sortable` の列の見出しを押すと次の状態を書いて `onChange` を実行する
    /// （仕様 13 節「表」）。データの行を押すと、その行の item・index（並べ替える前の位置）で `onRowTap`。
    @ViewBuilder
    func tableContent(_ table: SduiComponent.Table, props: [String: JsonValue], propsLocation: String) -> some View {
        let store = context.model.store
        let read = SduiTableSort.read(table.bind.map { store.value(at: $0) } ?? .null, columns: table.columns)
        let _ = read.problem.map { context.report?(SduiIssue(.invalidProp, at: "\(propsLocation).bind", $0)) }
        let shown = table.sorted(by: read.sort)
        SduiTableView(
            table: shown,
            textStyle: SduiTextStyle.resolve(props, location: propsLocation, theme: context.theme, report: context.report),
            location: propsLocation, report: context.report,
            // 並べ替えたあとの行の番号から、その行の出どころ（書いた位置の item・index）を引く。
            tapRow: (node.events["onRowTap"]?.isEmpty ?? true) ? nil : { row in
                if let extra = shown.locals(ofRow: row) { fire("onRowTap", extra: extra) }
            },
            sort: read.sort,
            tapHeader: table.bind == nil ? nil : { column in
                // 押した時点の値から次を決める（描いた後に state が変わっていても、今の向きを裏返す）。
                let current = SduiTableSort.read(table.bind.map { store.value(at: $0) } ?? .null, columns: table.columns).sort
                write(SduiTableSort.next(after: current, tapping: column), to: table.bind, propsLocation: propsLocation)
            }
        )
    }

    /// 入力の読み上げの名前（評価済みの `props` の `accessibilityLabel`）。無ければ `nil`。読めない値の報告は、ノードの側で出す。
    private func inputName(_ props: [String: JsonValue]) -> String? {
        SduiAccessibility.resolve(props, location: "", report: nil).applied(toType: node.type).label
    }

    /// 入力を `bind` に書き、その後で `onChange` を実行する（仕様 13.1 節）。
    func write(_ value: JsonValue, to path: JsonPath?, propsLocation: String) {
        guard let path else { return }
        context.model.commitInput(
            value, to: path, onChange: node.events["onChange"], at: location, gateKey: gateKey("onChange"),
            propsLocation: propsLocation, locals: context.starting(locals), runner: context.runner, report: context.report
        )
    }
}
#endif
