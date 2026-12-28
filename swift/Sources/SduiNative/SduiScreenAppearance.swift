#if canImport(SwiftUI)
@_spi(Renderer) import SduiNativeCore
import SwiftUI
#if os(iOS)
import UIKit
#endif

/// ホストの画面全体（ウィンドウ・シート）の見た目（`preferredColorScheme`）。`scheme` が `nil` なら端末の見た目。
///
/// 一度見た目を固定したウィンドウは、`preferredColorScheme(nil)` に戻しても固定した見た目のまま残る（iOS で確かめた）。
/// そのため、固定したことがあれば、外すときは端末の見た目（画面の traitCollection。ウィンドウの上書きを受けない）を明示する。
/// 端末の見た目を切り替えたとき（コントロールセンターなど。アプリは一度非アクティブになる）にも読み直す。
struct SduiHostColorScheme: ViewModifier {
    let scheme: SduiColorScheme?
    @State private var overridden = false
    @Environment(\.scenePhase) private var scenePhase

    func body(content: Content) -> some View {
        let fixed: ColorScheme? = scheme.map { $0 == .dark ? .dark : .light }
        // scenePhase を読む（戻ったときに端末の見た目を読み直す）。
        let _ = scenePhase
        content
            .preferredColorScheme(fixed ?? (overridden ? Self.deviceScheme : nil))
            .onAppear { if fixed != nil { overridden = true } }
            .onChange(of: scheme) { if $0 != nil { overridden = true } }
    }

    /// 端末の見た目（アプリの上書きを受けない、画面の traitCollection）。分からなければ `nil`。
    @MainActor
    private static var deviceScheme: ColorScheme? {
        #if os(iOS)
        let screen = UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.screen }.first
        switch screen?.traitCollection.userInterfaceStyle {
        case .dark?: return .dark
        case .light?: return .light
        default: return nil
        }
        #else
        return nil
        #endif
    }
}

/// 画面の見た目をホストに伝える（出たとき・変わったとき。`sink` が無ければ何もしない）。
struct SduiScreenSchemeReporter: ViewModifier {
    let scheme: SduiColorScheme?
    let sink: SduiScreenSchemeSink?

    func body(content: Content) -> some View {
        content
            .onAppear { sink?.report(scheme) }
            .onChange(of: scheme) { sink?.report($0) }
    }
}

/// 固定した見た目（`nil` なら端末のまま。何も付けない）を、中のビューの `colorScheme` にする。
struct SduiFixedColorScheme: ViewModifier {
    let scheme: SduiColorScheme?

    @ViewBuilder
    func body(content: Content) -> some View {
        if let scheme {
            content.environment(\.colorScheme, scheme == .dark ? .dark : .light)
        } else {
            content
        }
    }
}
#endif
