#if canImport(SwiftUI)
import Foundation
@_spi(Renderer) import SduiNativeCore
import SwiftUI

/// 履歴を持ち、`navigate`・`back` を当てるハンドラ。
@MainActor
final class SduiNavigationModel: ObservableObject, SduiActionHandler {
    @Published private(set) var stack: SduiNavigationStack {
        didSet {
            refreshTopScreenScheme()
            closeHiddenScreens()
            leaveGuard.keep(Set(stack.entries.map(\.id)))
        }
    }
    /// 離れる前の確認（`navigation.confirmLeave`）。
    @Published private(set) var leaveGuard = SduiLeaveGuard()
    /// 見えなくなった画面（まだ履歴にある）。見えないまま履歴から消えたら止める（``closeHiddenScreens()``）。
    private var hiddenScreens: [ObjectIdentifier: HiddenScreen] = [:]

    private struct HiddenScreen {
        weak var screen: SduiScreenModel?
        let history: SduiScreenHistory
    }
    /// 下の層（シートでない層）の画面が書いた見た目（仕様 1.4 節の `navigation.appearance`。固定しない画面は `nil`）。項目の id ごと。
    private var screenSchemes: [Int: SduiColorScheme] = [:]
    /// 下の層のいちばん上の画面の見た目。ホストはこの見た目で、バー・タブのバー・状態バーを含めた画面全体を描く。
    @Published private(set) var topScreenScheme: SduiColorScheme?
    /// ``topScreenScheme`` が変わったら呼ぶ（タブのホストが、選んでいるタブの見た目を受け取る）。
    var onTopScreenScheme: (@MainActor (SduiNavigationModel) -> Void)?
    private var outer: (any SduiActionHandler)?
    private var canOpen: @MainActor (String) -> Bool = { _ in true }
    /// `navigate` を履歴に当てる前に見るもの（タブの移動。``SduiTabHost``）。引き受けたら `true`、引き受けなければ `nil`。
    var intercept: (@MainActor (String, JsonValue, SduiPresentation) -> Bool?)?

    init(stack: SduiNavigationStack) {
        self.stack = stack
    }

    /// 見えなくなった画面を覚える（``SduiScreenHistory/hidden(_:)``）。
    func watchHidden(_ screen: SduiScreenModel, history: SduiScreenHistory) {
        hiddenScreens = hiddenScreens.filter { $0.value.screen != nil }
        hiddenScreens[ObjectIdentifier(screen)] = HiddenScreen(screen: screen, history: history)
    }

    /// 上に積まれて隠れたまま履歴から消えた画面には、もう `onDisappear` が来ないので、ここで止める（モーダルを中で積んだ画面ごと
    /// 閉じた・隠れたタブを最初の画面に戻したなど）。履歴を変えた列の続きが切れないように、見えていた画面と同じだけ待つ。
    private func closeHiddenScreens() {
        let closed = hiddenScreens.filter { $0.value.history.isClosed }
        guard !closed.isEmpty else { return }
        for key in closed.keys { hiddenScreens[key] = nil }
        let screens = closed.values.compactMap(\.screen)
        Task { @MainActor in
            try? await Task.sleep(nanoseconds: SduiShownLife.settleTime)
            // 見えている画面は、見えなくなったときに止まる。
            for screen in screens where !screen.shown { screen.close() }
        }
    }

    /// 下の層の画面（`SduiView`）が、自分の見た目を書く（出たとき・ドキュメントが変わったとき）。
    func setScreenScheme(_ scheme: SduiColorScheme?, entry: Int) {
        guard screenSchemes[entry] != scheme else { return }
        screenSchemes[entry] = scheme
        refreshTopScreenScheme()
    }

    private func refreshTopScreenScheme() {
        // 履歴から消えた画面の分は捨てる。
        let ids = Set(stack.entries.map(\.id))
        if screenSchemes.keys.contains(where: { !ids.contains($0) }) { screenSchemes = screenSchemes.filter { ids.contains($0.key) } }
        let top = stack.layers.first?.last.flatMap { screenSchemes[$0.id] }
        guard top != topScreenScheme else { return }
        topScreenScheme = top
        onTopScreenScheme?(self)
    }

    func update(outer: (any SduiActionHandler)?, canOpen: @escaping @MainActor (String) -> Bool) {
        // 自分（とその画面の入れ物）を外側として受け取らない（入れ子のホストの外側は、その外のハンドラ）。
        if outer as AnyObject? !== self, (outer as? SduiNavigationEntryHandler)?.model !== self { self.outer = outer }
        self.canOpen = canOpen
    }

    func handle(_ action: SduiAction) async -> SduiActionResult {
        await handle(action, from: nil)
    }

    /// `from` は送った画面の `id`（分からなければ `nil`）。`back` はその画面から上を閉じる（もう閉じていれば何もしない。
    /// 最初の画面なら外側へ）。`from` が無ければいちばん上を閉じる。
    func handle(_ action: SduiAction, from: Int?) async -> SduiActionResult {
        switch action {
        case let .navigate(route, params, presentation, onResult):
            guard let route = route.stringValue, canOpen(route) else { return await forward(action) }
            if intercept?(route, params, presentation) != nil { return .handled() }
            guard change({ $0.navigate(route, params: params, presentation: presentation, onResult: onResult, from: from) }) else {
                return .failed(SduiError("navigation stack is full"))
            }
            return .handled()
        case let .back(result):
            let entries = stack.entries
            let found: Int?
            if let from {
                found = entries.firstIndex { $0.id == from }
            } else {
                found = entries.indices.last
            }
            guard let index = found else {
                // もう閉じた画面から（列が残っていた）。下の画面は閉じない。
                return .handled()
            }
            guard index > 0 else { return await forward(action) }
            change { $0.close(entries[index].id, result: result) }
            return .handled()
        default:
            return await forward(action)
        }
    }

    private func forward(_ action: SduiAction) async -> SduiActionResult {
        guard let outer else { return .notHandled }
        return await outer.handle(action)
    }

    /// 履歴を変える。変わったときだけ書く（描き直させない）。開いた・閉じた画面の移り方で動かす（`moves` が `false` なら、
    /// OS がもう動かした後なので、そのまま書く）。
    @discardableResult
    func change(moves: Bool = true, _ operation: (inout SduiNavigationStack) -> Bool) -> Bool {
        var next = stack
        guard operation(&next) else { return false }
        write(next, moves: moves)
        return true
    }

    /// `next` を書く。`moves` なら、今の履歴から `next` への移り方（コアが決める）で動かす。
    private func write(_ next: SduiNavigationStack, moves: Bool) {
        let transition = moves ? stack.transition(to: next) : .standard
        let kept = Set(next.entries.map(\.id))
        let closesPresentation = stack.entries.contains { $0.modal && !kept.contains($0.id) }
        SduiNavigationMotion.perform(transition, closesPresentation: closesPresentation) { stack = next }
    }

    /// `id` の画面への受け取っていない結果を受け取る（履歴から消す）。無ければ `nil`。
    func takeResult(for id: Int) -> SduiNavigationStack.ResultDelivery? {
        var next = stack
        guard let delivery = next.takeResult(for: id) else { return nil }
        stack = next
        return delivery
    }

    /// 履歴を置き換える（タブの入れ物が、コアで決めた履歴を書き戻す）。同じなら何もしない。
    /// `moves` が `false` なら動かさずに書く（選んでいないタブ・タブを移るとき。タブの切り替えは `tabTransition` の動き）。
    func replace(_ next: SduiNavigationStack, moves: Bool = true) {
        if next != stack { write(next, moves: moves) }
    }

    /// `id` の画面まで戻る。
    func pop(to id: Int) {
        change { $0.pop(to: id) }
    }

    /// 画面が確認を伝える（出たとき・式の値が変わったとき）。
    func setConfirmLeave(_ confirm: SduiNavigationBar.ConfirmLeave?, entry: Int) {
        guard leaveGuard.confirm(entry) != confirm else { return }
        leaveGuard.set(entry, confirm)
    }

    /// 利用者が `id` の画面から上を閉じようとした（戻る・× のボタン、シートを払う）。確認が要れば出し、要らなければ閉じる。
    func leave(from id: Int) {
        guard leaveGuard.asking == nil else {
            // 確かめている途中なら窓が前にあり、ここには来ない。来たのは、ほかの窓が閉じる途中などで OS が確認を出せなかったとき。
            // いちど下げて出し直す（閉じられない画面にしない）。
            leaveGuard.answer()
            Task { [weak self] in self?.leave(from: id) }
            return
        }
        if !leaveGuard.askToClose(id, stack) { remove(from: id) }
    }

    /// 選んでいるタブをもう一度押した（最初の画面の上を全部閉じる）。確認が要れば出して `true`。
    func asksToReturn() -> Bool {
        leaveGuard.askToReturn(stack)
    }

    /// 確認に答えた。
    func answerLeave(_ asking: SduiLeaveGuard.Asking?) {
        if leaveGuard.asking != nil { leaveGuard.answer() }
        if let asking { remove(from: asking.id) }
    }

    /// `id` の画面とその上を消す（× を押した・シートを払ったとき）。もう消えていれば何もしない（2 回押しても下は消さない）。
    /// `moves` が `false` なら、OS がもう閉じた後（シートを下へ払った・戻るボタン・端から払う戻る）なので動かさない。
    func remove(from id: Int, moves: Bool = true) {
        change(moves: moves) { $0.close(id) }
    }

    /// `NavigationStack` の path が `path` に変わった（OS の戻る操作）。`rest`（その並びの最初の画面より上）の前の部分に
    /// 縮んだときだけ、その分を消す。同じ値・知らない値・伸びたときは何もしない（上のモーダルを消さない）。
    func pathChanged(rest: [SduiNavigationStack.Entry], path: [SduiNavigationDestination]) {
        let ids = path.map(\.entry.id)
        guard ids.count < rest.count, ids == rest.prefix(ids.count).map(\.id) else { return }
        // 上の画面の戻るボタンの長押し（履歴のメニュー）で、書きかけの画面ごと戻ろうとした。履歴は変えずに確かめる
        // （描き直しで、OS が縮めた path は履歴のとおりに戻る）。
        if leaveGuard.askToClose(rest[ids.count].id, stack) { return }
        remove(from: rest[ids.count].id, moves: false)
    }
}

/// 1 つの画面から送られたアクションを、送った画面の `id` を付けてモデルに渡す。
struct SduiNavigationEntryHandler: SduiActionHandler {
    let model: SduiNavigationModel
    let from: Int

    @MainActor
    func handle(_ action: SduiAction) async -> SduiActionResult {
        await model.handle(action, from: from)
    }
}
#endif
