#if canImport(SwiftUI)
@_spi(Renderer) import SduiNativeCore
import SwiftUI

/// 画面の中の `SduiView` が、ホストに伝えること。
@MainActor
final class SduiNavigationPageState: ObservableObject {
    /// 画面の `navigation.back` が `hidden`。
    @Published var backHidden = false
    /// 画面が左のボタン（`navigation.leadingActions`）と一緒に × を描く（並び順を決めるため。ホストは描かない）。
    @Published var drawsClose = false
}

/// この画面が、まだ履歴にあるか。入れ子のホストの中の画面は、外のホストの画面が閉じたら一緒に閉じたことになる。
///
/// SwiftUI は、閉じたモーダルの画面をすぐに手放すとは限らない（閉じてすぐ次の画面を積むと、持ち続けることがある）。
/// 画面のモデルの破棄を待つと、閉じた画面の列（返事を待つ `request` など）が続くので、見えなくなったときにこれで見分けて止める。
struct SduiScreenHistory: Equatable {
    private struct Place {
        let model: SduiNavigationModel
        let entry: Int
    }

    /// 外側のホストから順に、この画面のいる所。ホストの外なら空（閉じたことにはならない）。
    private var places: [Place] = []

    func adding(_ model: SduiNavigationModel, entry: Int) -> SduiScreenHistory {
        var next = self
        next.places.append(Place(model: model, entry: entry))
        return next
    }

    /// 画面が見えなくなった。もう履歴に無ければ止め、まだあれば、見えないまま履歴から消えたときに止める。
    @MainActor
    func hidden(_ screen: SduiScreenModel) {
        guard !isClosed else { return screen.close() }
        for place in places { place.model.watchHidden(screen, history: self) }
    }

    @MainActor
    var isClosed: Bool {
        places.contains { place in !place.model.stack.entries.contains { $0.id == place.entry } }
    }

    static func == (a: SduiScreenHistory, b: SduiScreenHistory) -> Bool {
        a.places.elementsEqual(b.places) { $0.model === $1.model && $0.entry == $1.entry }
    }
}

private struct ScreenHistoryKey: EnvironmentKey {
    static let defaultValue = SduiScreenHistory()
}

private struct NestedScreenKey: EnvironmentKey {
    static let defaultValue = false
}

/// 画面の `navigation.appearance` で固定した見た目を、ホストに伝える口（仕様 1.4 節）。
struct SduiScreenSchemeSink {
    let report: @MainActor (SduiColorScheme?) -> Void

    init(_ report: @escaping @MainActor (SduiColorScheme?) -> Void) {
        self.report = report
    }
}

private struct ScreenSchemeSinkKey: EnvironmentKey {
    static let defaultValue: SduiScreenSchemeSink? = nil
}

private struct ScreenOverlaidKey: EnvironmentKey {
    static let defaultValue = false
}

private struct NavigationPageKey: EnvironmentKey {
    static let defaultValue: SduiNavigationPageState? = nil
}

private struct NavigationCloseKey: EnvironmentKey {
    static let defaultValue: (@MainActor () -> Void)? = nil
}

extension EnvironmentValues {
    /// この画面のいる履歴の項目（入れ子のホストの分も）。
    var sduiScreenHistory: SduiScreenHistory {
        get { self[ScreenHistoryKey.self] }
        set { self[ScreenHistoryKey.self] = newValue }
    }

    /// モーダルの最初の画面を閉じる（そうでない画面は `nil`）。左のボタンのある画面が、× を自分で描くのに使う。
    var sduiNavigationClose: (@MainActor () -> Void)? {
        get { self[NavigationCloseKey.self] }
        set { self[NavigationCloseKey.self] = newValue }
    }

    /// 画面（`SduiView`）の中の部品として描いているか。入れ子の `SduiView` はバーに何も付けない（Compose と同じ）。
    var sduiNestedScreen: Bool {
        get { self[NestedScreenKey.self] }
        set { self[NestedScreenKey.self] = newValue }
    }

    /// ホストの画面の上に、シートの画面が乗っているか（Compose の `SduiScreenVisibility.OVERLAID`）。
    var sduiScreenOverlaid: Bool {
        get { self[ScreenOverlaidKey.self] }
        set { self[ScreenOverlaidKey.self] = newValue }
    }

    /// ホストの下の層の 1 項目の画面が、見た目を伝える口（ホストの外・シートの中なら `nil`）。
    var sduiScreenSchemeSink: SduiScreenSchemeSink? {
        get { self[ScreenSchemeSinkKey.self] }
        set { self[ScreenSchemeSinkKey.self] = newValue }
    }

    /// ホストの 1 項目の画面（ホストの外なら `nil`）。
    var sduiNavigationPage: SduiNavigationPageState? {
        get { self[NavigationPageKey.self] }
        set { self[NavigationPageKey.self] = newValue }
    }
}
#endif
