#if canImport(SwiftUI)
@_spi(Renderer) import SduiNativeCore
import SwiftUI

/// 画面が、離れる前の確認をホストに伝え、自前の戻るボタンで戻る口。
struct SduiLeaveLink {
    let report: @MainActor (SduiNavigationBar.ConfirmLeave?) -> Void
    /// 戻るボタンを押した（積んだ画面だけ。モーダルの最初の画面は ``EnvironmentValues/sduiNavigationClose``）。
    let back: (@MainActor () -> Void)?
}

private struct NavigationLeaveKey: EnvironmentKey {
    static let defaultValue: SduiLeaveLink? = nil
}

extension EnvironmentValues {
    /// 離れる前の確認の口（標準のホストの外なら `nil`）。
    var sduiNavigationLeave: SduiLeaveLink? {
        get { self[NavigationLeaveKey.self] }
        set { self[NavigationLeaveKey.self] = newValue }
    }
}

/// 確認の要る間、OS の戻るボタンの代わりに描く戻るボタン。
struct SduiBackButton: View {
    let action: @MainActor () -> Void

    var body: some View {
        // SF Symbols の chevron.backward は、VoiceOver が端末の言語の「戻る」と読む。
        Button(action: action) { Image(systemName: "chevron.backward").fontWeight(.semibold) }
    }
}

/// 確認の窓。いちばん上に出ている並びから出す（下の並びからは、上にシートがあると出せない）。
struct SduiLeaveAlert: ViewModifier {
    @ObservedObject var model: SduiNavigationModel
    let layer: Int

    func body(content: Content) -> some View {
        let asking = layer == model.stack.layers.count - 1 ? model.leaveGuard.asking : nil
        content.alert(
            Text(verbatim: asking?.confirm.title ?? ""),
            isPresented: Binding(get: { asking != nil }, set: { if !$0 { model.answerLeave(nil) } }),
            presenting: asking
        ) { asking in
            Button(role: .destructive) { model.answerLeave(asking) } label: { Text(verbatim: asking.confirm.leave) }
            Button(role: .cancel) { model.answerLeave(nil) } label: { Text(verbatim: asking.confirm.stay) }
        } message: { asking in
            if let message = asking.confirm.message { Text(verbatim: message) }
        }
    }
}

/// 確認の要る間、シート・モーダルを払って閉じるのを止め、払おうとしたら確かめる。
struct SduiLeaveBlocksSwipe: ViewModifier {
    @ObservedObject var model: SduiNavigationModel
    /// シートの最初の画面。
    let start: Int
    /// 開いた直後。開くボタンをすばやく 2 回押したとき、2 回目がシートの外に当たっても閉じない。
    @State private var opening = true

    func body(content: Content) -> some View {
        let blocks = model.leaveGuard.confirmClosing(start, model.stack) != nil
        content
            .interactiveDismissDisabled(blocks || opening)
        #if os(iOS)
            .background(SduiDismissAttemptProbe { [weak model] in if !opening { model?.leave(from: start) } }.accessibilityHidden(true))
        #endif
            .task {
                try? await Task.sleep(nanoseconds: 300_000_000)
                opening = false
            }
    }
}

#if os(iOS)
/// 払って閉じるのを OS が断ったことを受け取る。SwiftUI には口が無いので、シートの `UIPresentationController` の `delegate` の前に
/// 立ち、これだけを受けて、ほかは元の（SwiftUI の）`delegate` にそのまま渡す。
private struct SduiDismissAttemptProbe: UIViewControllerRepresentable {
    let onAttempt: @MainActor () -> Void

    func makeUIViewController(context: Context) -> Controller { Controller() }

    func updateUIViewController(_ controller: Controller, context: Context) {
        controller.relay.onAttempt = onAttempt
        controller.install()
    }

    static func dismantleUIViewController(_ controller: Controller, coordinator: ()) { controller.uninstall() }

    final class Controller: UIViewController {
        let relay = DismissAttemptRelay()
        private weak var installed: UIPresentationController?

        override func viewDidAppear(_ animated: Bool) {
            super.viewDidAppear(animated)
            install()
        }

        func install() {
            var root: UIViewController = self
            while let parent = root.parent { root = parent }
            guard root !== self, let presentation = root.presentationController, root.presentingViewController != nil,
                  presentation.delegate !== relay else { return }
            relay.original = presentation.delegate
            presentation.delegate = relay
            installed = presentation
        }

        func uninstall() {
            if let installed, installed.delegate === relay { installed.delegate = relay.original }
            installed = nil
        }
    }
}

private final class DismissAttemptRelay: NSObject, UISheetPresentationControllerDelegate {
    @MainActor var onAttempt: (@MainActor () -> Void)?
    /// 元の `delegate`。UIKit がメインスレッドでだけ触る（`responds(to:)`・`forwardingTarget(for:)` は隔離を持てない）。
    nonisolated(unsafe) weak var original: (any UIAdaptivePresentationControllerDelegate)?

    func presentationControllerDidAttemptToDismiss(_ presentationController: UIPresentationController) {
        onAttempt?()
        original?.presentationControllerDidAttemptToDismiss?(presentationController)
    }

    override func responds(to selector: Selector!) -> Bool {
        super.responds(to: selector) || original?.responds(to: selector) == true
    }

    override func forwardingTarget(for selector: Selector!) -> Any? {
        original?.responds(to: selector) == true ? original : super.forwardingTarget(for: selector)
    }
}
#endif
#endif
