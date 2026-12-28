#if canImport(SwiftUI)
@_spi(Renderer) import SduiNativeCore
import SwiftUI

/// 入力が読む値と、入れたときの書き方。`bind` なら Store を読み書きし、`value` なら入れた値を `onChange` に渡す（仕様 13.1 節）。
struct SduiInputValue {
    /// いま出す値。
    let current: JsonValue
    /// 値の報告の場所（`<ノード>.props.bind`・`.value`）。
    let at: String
    /// 描き直しを待たずに読む今の値。
    let latest: () -> JsonValue
    /// 値を入れて `onChange` を実行する。
    let commit: (JsonValue) -> Void
    /// slider を指で動かしている間の値（`onChange` は実行しない）。
    let move: (JsonValue) -> Void
    /// slider を動かし終えた（`onChange` を実行する）。
    let finish: () -> Void
    /// slider を元の値に戻して離した。
    let release: () -> Void
}

/// `value` を映す入力（仕様 13.1 節「サーバの値を映す」）の、入れた値の置き場所。描き直しを待たずに読めるように参照で持つ。
@MainActor
final class SduiEnteredBox: ObservableObject {
    @Published var entered = SduiEnteredValue()
    /// 評価した `value`（描くたびに新しくする）。
    var given: JsonValue = .null

    var current: JsonValue { entered.shown ?? given }
}

/// `value` を映す入力。入れた値は `onChange` の列が終わるまで見せ、終わったら式の値に戻す（判定はコアの `SduiEnteredValue`）。
/// 終わりは引っ張って更新と同じく、ゲートが空くのを待つ。
struct SduiShownInput<Content: View>: View {
    let given: JsonValue
    let at: String
    /// 値を渡して `onChange` を実行する。受け付けたら、列が全部終わるまで待つ処理を返す（捨てられたら `nil`）。
    let run: @MainActor (JsonValue) -> (@MainActor () async -> Void)?
    @ViewBuilder let content: (SduiInputValue) -> Content

    @StateObject private var box = SduiEnteredBox()

    var body: some View {
        let box = box
        let _ = { box.given = given }()
        content(SduiInputValue(
            current: box.current, at: at,
            latest: { box.current },
            commit: { enter($0, box) },
            move: { box.entered = box.entered.moved($0) },
            finish: { enter(box.current, box) },
            release: { box.entered = box.entered.released() }
        ))
    }

    @MainActor
    private func enter(_ value: JsonValue, _ box: SduiEnteredBox) {
        let wait = run(value)
        box.entered = box.entered.entered(value, accepted: wait != nil)
        guard let wait else { return }
        Task { @MainActor in
            await wait()
            box.entered = box.entered.settled()
        }
    }
}

extension SduiNodeView {
    /// `bind` か `value`（`showsValue`）の入力を、その値の読み書きを渡して描く。
    @ViewBuilder
    func boundInput<Content: View>(
        bind: JsonPath?, showsValue: Bool, props: [String: JsonValue], propsLocation: String,
        @ViewBuilder content: @escaping (SduiInputValue) -> Content
    ) -> some View {
        if showsValue {
            SduiShownInput(given: props["value"] ?? .null, at: "\(propsLocation).value", run: { runEntered($0) }, content: content)
        } else {
            let store = context.model.store
            let read: () -> JsonValue = { bind.map { store.value(at: $0) } ?? .null }
            content(SduiInputValue(
                current: read(), at: "\(propsLocation).bind", latest: read,
                commit: { write($0, to: bind, propsLocation: propsLocation) },
                // 動かしている間は書くだけで、onChange は指を離したときに実行する（仕様 13.1 節）。
                move: { value in
                    guard let bind else { return }
                    context.model.commitInput(
                        value, to: bind, onChange: nil, at: location, gateKey: "", propsLocation: propsLocation, locals: locals,
                        runner: context.runner, report: context.report
                    )
                },
                finish: { fire("onChange") },
                release: {}
            ))
        }
    }

    /// 入れた値を `${value}` で読めるようにして `onChange` を実行する。捨てられたら `nil`、受け付けたら終わりを待つ処理。
    private func runEntered(_ value: JsonValue) -> (@MainActor () async -> Void)? {
        guard let list = node.events["onChange"], !list.isEmpty else { return nil }
        let events = context.model.events
        let key = gateKey("onChange")
        let accepted = events.triggerAccepted(
            list, at: "\(location).onChange", gateKey: key, locals: context.starting(locals).merging([SduiEnteredValue.scope: value]) { _, new in new },
            runner: context.runner
        )
        return accepted ? events.waitUntilIdle(gateKey: key) : nil
    }
}

extension SduiComponent {
    /// `value` を映すだけ（`onChange` が無い）の入力なら、押せない見た目で出す（仕様 13.1 節）。
    func lockedWhenOnlyShowing(onChange: SduiActionList?) -> SduiComponent {
        guard onChange?.isEmpty ?? true else { return self }
        switch self {
        case var .toggle(c) where c.showsValue: c.disabled = true; return .toggle(c)
        case var .picker(c) where c.showsValue: c.disabled = true; return .picker(c)
        case var .slider(c) where c.showsValue: c.disabled = true; return .slider(c)
        case var .datePicker(c) where c.showsValue: c.disabled = true; return .datePicker(c)
        default: return self
        }
    }
}
#endif
