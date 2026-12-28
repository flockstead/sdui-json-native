#if canImport(SwiftUI)
import SwiftUI
#if os(iOS)
import UIKit
#endif

/// バーを隠した画面（`navigation.bar: "hidden"`）でも、画面の端から払って戻れるようにする（仕様 1.4 節）。
///
/// UIKit は、ナビゲーションバーを隠すと端から払う戻るも止める。自前の見出しを描いた画面で、Android は戻るジェスチャーが使えるのに
/// iOS だけ払えなくなる。標準のホストに積んだ画面だけで効かせる。iOS 26 からの、画面の中ほどから払う戻るは OS のまま（横のスクロールや
/// 行の `swipeActions` と取り合うため）。
struct SduiSwipeBack: ViewModifier {
    /// 効かせるか（標準のホストの中・バーを隠した・戻るを隠していない・離れる前の確認が要らない）。
    let enabled: Bool

    func body(content: Content) -> some View {
        #if os(iOS)
        content.background(SduiSwipeBackProbe(enabled: enabled).accessibilityHidden(true))
        #else
        content
        #endif
    }
}

#if os(iOS)
/// 画面のあるナビゲーションの、端から払う認識の `delegate` を、出ている間だけ自分のものに替える。UIKit の `delegate` はバーが隠れていると
/// 触れた時点でも断りうるので、一部だけ答えて残りを元へ渡すことはしない。認識はナビゲーションに 1 つなので、離れるときに元へ戻す。
private struct SduiSwipeBackProbe: UIViewControllerRepresentable {
    let enabled: Bool

    func makeUIViewController(context: Context) -> Controller { Controller() }

    func updateUIViewController(_ controller: Controller, context: Context) { controller.allows = enabled }

    static func dismantleUIViewController(_ controller: Controller, coordinator: ()) { controller.uninstall() }

    final class Controller: UIViewController {
        var allows = false {
            didSet {
                guard allows != oldValue, shown else { return }
                if allows { install() } else { uninstall() }
            }
        }
        private var shown = false
        private let relay = SduiSwipeBackRelay()
        private weak var installed: UIGestureRecognizer?

        override func viewDidAppear(_ animated: Bool) {
            super.viewDidAppear(animated)
            shown = true
            if allows { install() }
        }

        override func viewWillDisappear(_ animated: Bool) {
            super.viewWillDisappear(animated)
            // 払っている途中でもここに来る。やめて戻ったら viewDidAppear でまた立つ。
            shown = false
            uninstall()
        }

        private func install() {
            guard let navigation = navigationController, let swipe = navigation.interactivePopGestureRecognizer,
                  swipe.delegate !== relay else { return }
            relay.navigation = navigation
            // 同じ画面の描き直しで、前の中継が残っていることがある。その元を引き継ぐ（前の中継を元だと思うと、戻す先が無くなる）。
            relay.original = (swipe.delegate as? SduiSwipeBackRelay)?.original ?? swipe.delegate
            swipe.delegate = relay
            installed = swipe
        }

        func uninstall() {
            if let installed, installed.delegate === relay { installed.delegate = relay.original }
            installed = nil
        }
    }
}

private final class SduiSwipeBackRelay: NSObject, UIGestureRecognizerDelegate {
    @MainActor weak var navigation: UINavigationController?
    /// 離れるときに戻す、OS の `delegate`。
    @MainActor weak var original: (any UIGestureRecognizerDelegate)?

    /// 最初の画面や、画面が移っている途中では始めない（始めると、次の移り方が壊れて画面が固まる）。
    func gestureRecognizerShouldBegin(_ gesture: UIGestureRecognizer) -> Bool {
        guard let navigation else { return false }
        return navigation.viewControllers.count > 1 && navigation.transitionCoordinator == nil
    }
}
#endif
#endif
