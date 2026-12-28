#if canImport(SwiftUI)
@_spi(Renderer) import SduiNativeCore
import SwiftUI
#if os(iOS)
import UIKit
#endif

/// 画面の `textField` のフォーカスを、ノードの `id` で移す（`focus` アクション。仕様 9 節）。画面ごとに 1 つ持つ。Kotlin の
/// `SduiFocusTargets` と同じ。
///
/// 欄（`UITextField`・`UITextView` を包んだもの）は、描いたときに ``register(_:view:)`` し、消えたときに ``unregister(_:)`` する。
/// `id` の無い欄・`template` の中の欄も、フォーカスを外すために `id` なしで載せる（`id` では選べない）。どの欄を選ぶかはコアの
/// `SduiFocusRegistry` が決める。iOS 以外（macOS）は欄を登録しない（ランナーに `focus` を渡さないので `actionNotHandled`）。
@MainActor
final class SduiFocusTargets {
    private var registry = SduiFocusRegistry()
    /// この画面の上に、モーダル・シートが乗っているか。iOS は下の欄にもフォーカスを移せてしまい、見えない欄のキーボードが出るので、
    /// 乗っている間は移さない。
    var covered = false
    #if os(iOS)
    private final class Entry {
        weak var view: UIView?
        /// 表（`registry`）の番号。`id` で選べない欄は `nil`。
        let registryToken: Int?
        /// フォーカスを受けられるか（`disabled`・`bind` の無い欄は受けない）。
        var enabled: Bool
        init(view: UIView, registryToken: Int?, enabled: Bool) {
            self.view = view
            self.registryToken = registryToken
            self.enabled = enabled
        }
    }

    private var next = 1
    private var entries: [Int: Entry] = [:]
    /// 表の番号 → この中の番号。
    private var byRegistryToken: [Int: Int] = [:]

    /// 欄を載せる。返した番号で、消えたときに ``unregister(_:)`` を呼ぶ。`id` が `nil` の欄は、外すときにだけ見る。
    /// `scopedId` は、部品の中の欄を使う側の `id` とつないで指す名前。
    func register(_ id: String?, scopedId: String?, view: UIView, enabled: Bool) -> Int {
        let token = next
        next += 1
        let registryToken = id.map { registry.register($0, scopedId: scopedId) }
        entries[token] = Entry(view: view, registryToken: registryToken, enabled: enabled)
        if let registryToken { byRegistryToken[registryToken] = token }
        return token
    }

    /// 番号 `token` の欄が受けられるかを変える。
    func setEnabled(_ token: Int, _ enabled: Bool) {
        entries[token]?.enabled = enabled
    }

    func unregister(_ token: Int) {
        guard let entry = entries.removeValue(forKey: token) else { return }
        if let registryToken = entry.registryToken {
            registry.unregister(registryToken)
            byRegistryToken[registryToken] = nil
        }
    }
    #endif

    /// `id` の欄にフォーカスを移す（`nil` なら、この画面の欄からフォーカスを外す）。移せたら（外せたら）`true`。
    ///
    /// 同じ列の前の `setState` で出した・使えるようにした欄にも移せるよう、次の描画を待ってから引く（見つからなければ
    /// 数フレームだけ待ち直す）。欄が無い・2 つ以上ある・窓に入っていない・使えない（`disabled`）ときは `false`。
    func focus(_ id: String?) async -> Bool {
        for _ in 0..<Self.frames {
            // 次の描画を待つ（取り消されたら移さない。ランナーが取り消しとして扱う）。
            try? await Task.sleep(nanoseconds: Self.frameNanoseconds)
            if Task.isCancelled { return false }
            if move(id) { return true }
        }
        return false
    }

    /// 待つフレームの数と長さ。
    private static let frames = 4
    private static let frameNanoseconds: UInt64 = 16_000_000

    /// 今の欄で、1 回だけ移す（外す）。
    private func move(_ id: String?) -> Bool {
        #if os(iOS)
        guard let id else {
            for entry in entries.values where entry.view?.isFirstResponder == true {
                entry.view?.resignFirstResponder()
            }
            return true
        }
        guard !covered, case let .field(registryToken) = registry.target(for: id),
              let token = byRegistryToken[registryToken], let entry = entries[token],
              entry.enabled, let view = entry.view, view.window != nil
        else { return false }
        return view.isFirstResponder || view.becomeFirstResponder()
        #else
        return id == nil
        #endif
    }
}

/// 画面の上にモーダル・シートが乗っているかを ``SduiFocusTargets/covered`` に写す（画面を描き直さないように、環境をここだけで読む）。
struct SduiFocusCover: ViewModifier {
    let targets: SduiFocusTargets
    @Environment(\.sduiScreenOverlaid) private var overlaid

    func body(content: Content) -> some View {
        content
            .onAppear { targets.covered = overlaid }
            .onChange(of: overlaid) { targets.covered = $0 }
    }
}

/// `textField` が、どの画面の ``SduiFocusTargets`` に自分を載せるか。`id` は、`id` で選べる欄のとき（ノードに `id` があり、
/// `template` の中でない）だけ持つ。
struct SduiFocusSlot {
    let id: String?
    /// 部品の中の欄を、使う側の `id` とつないで指す名前（部品の外なら `nil`）。
    let scopedId: String?
    let targets: SduiFocusTargets
}

#if os(iOS)
/// 包んだ欄 1 つの登録（Coordinator が持つ）。`id` が変わったら載せ直し、欄が消えたら外す。
@MainActor
final class SduiFocusRegistration {
    private var registered: (id: String?, scopedId: String?, targets: SduiFocusTargets, token: Int)?

    /// 今の `slot` に合わせる（`nil` なら外す）。`enabled` は欄がフォーカスを受けられるか。
    func update(_ slot: SduiFocusSlot?, view: UIView, enabled: Bool) {
        if let registered, let slot, sameText(registered.id, slot.id), sameText(registered.scopedId, slot.scopedId),
           registered.targets === slot.targets {
            registered.targets.setEnabled(registered.token, enabled)
            return
        }
        remove()
        if let slot { registered = (slot.id, slot.scopedId, slot.targets, slot.targets.register(slot.id, scopedId: slot.scopedId, view: view, enabled: enabled)) }
    }

    func remove() {
        if let registered { registered.targets.unregister(registered.token) }
        registered = nil
    }
}
#endif
#endif
