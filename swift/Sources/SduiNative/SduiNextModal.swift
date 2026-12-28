#if canImport(SwiftUI)
@_spi(Renderer) import SduiNativeCore
import SwiftUI

/// ``SduiModalPlace`` を、並びとその中のパネルで分け合う入れ物。
@MainActor
final class SduiModalPlaces: ObservableObject {
    private var place = SduiModalPlace()

    func appeared(_ id: UUID, isOpen: @escaping @MainActor () -> Bool) { place.appeared(id, isOpen: isOpen) }

    func disappeared(_ id: UUID) {
        if place.disappeared(id) { objectWillChange.send() }
    }

    func keeps(_ id: UUID, under modal: Int) -> Bool { place.keeps(id, under: modal) }

    func panel(for modal: Int) -> UUID? { place.panel(for: modal) }
}

/// パネルの中から次のモーダルを出すのに要るもの（``SduiNavigationLayer`` が中の画面に渡す）。
struct SduiModalLayer {
    let model: SduiNavigationModel
    let layer: Int
    let places: SduiModalPlaces
    /// 並びの外側で、すでに上に乗られているか（``SduiScreenOverlaidModifier``）。
    let overlaid: Bool
    /// アプリがホストの外側で掛けた `disabled`（パネルを置いた所の値を持ち込まない）。
    let isEnabled: Bool
    let screen: @MainActor (SduiNavigationStack.Entry) -> AnyView

    /// この並びの上に出すモーダルの最初の画面。
    @MainActor
    var next: SduiNavigationStack.Entry? {
        let layers = model.stack.layers
        return layers.indices.contains(layer + 1) ? layers[layer + 1].first : nil
    }

    /// `entry` の画面の上に、同じ並びで別の画面を積んでいないか。並びごと閉じる動きの途中・ホストの外の画面（`nil`）なら真。
    @MainActor
    func isTop(_ entry: Int?) -> Bool {
        let layers = model.stack.layers
        guard let entry, layers.indices.contains(layer), layers[layer].contains(where: { $0.id == entry }) else { return true }
        return layers[layer].last?.id == entry
    }

    /// `entry` の画面が、まだ履歴にあるか（ホストの外の画面（`nil`）なら真）。``isTop(_:)`` は閉じる動きの途中の画面でも真なので、
    /// 利用者の操作か、画面ごと閉じたのかを見分けるときはこちらも見る。
    @MainActor
    func holds(_ entry: Int?) -> Bool {
        guard let entry else { return true }
        return model.stack.entries.contains { $0.id == entry }
    }
}

/// 部品が自分で出したシート（日付の暦）を、画面が移ったら閉じる：別のタブを選んだ・上に画面を積んだ・モーダルを開いた。残すと新しい
/// 画面の手前に出たままになり、モーダルは（1 つの並びから重ねられるのは 1 つだけなので）シートを閉じるまで出てこない。
struct SduiClosesWhenLeft: ViewModifier {
    @Binding var isPresented: Bool
    @Environment(\.sduiTabSelected) private var tabSelected
    @Environment(\.sduiModalLayer) private var layer
    @Environment(\.sduiNavigationEntry) private var entry
    /// 入れ子のホストの画面では、外側のホストがモーダルを開いたことがここに届く。
    @Environment(\.sduiScreenOverlaid) private var overlaid

    func body(content: Content) -> some View {
        content
            .onChange(of: tabSelected) { if !$0 { isPresented = false } }
            .onChange(of: overlaid) { if $0 { isPresented = false } }
            // 履歴の変化は、開いている間だけ見る。
            .background {
                if isPresented, let layer { Watcher(model: layer.model, layer: layer, entry: entry) { isPresented = false } }
            }
    }

    private struct Watcher: View {
        @ObservedObject var model: SduiNavigationModel
        let layer: SduiModalLayer
        let entry: Int?
        let left: () -> Void

        var body: some View {
            Color.clear.onChange(of: layer.next != nil || !layer.isTop(entry)) { if $0 { left() } }
        }
    }
}

private struct ModalLayerKey: EnvironmentKey {
    static let defaultValue: SduiModalLayer? = nil
}

private struct NavigationEntryKey: EnvironmentKey {
    static let defaultValue: Int? = nil
}

private struct BarTintKey: EnvironmentKey {
    static let defaultValue: Color? = nil
}

extension EnvironmentValues {
    /// 画面がいる並び（``SduiNavigationHost``・``SduiTabHost`` の外なら `nil`）。
    var sduiModalLayer: SduiModalLayer? {
        get { self[ModalLayerKey.self] }
        set { self[ModalLayerKey.self] = newValue }
    }

    /// 画面の履歴の項目の `id`（``SduiNavigationHost``・``SduiTabHost`` の外なら `nil`）。
    var sduiNavigationEntry: Int? {
        get { self[NavigationEntryKey.self] }
        set { self[NavigationEntryKey.self] = newValue }
    }

    /// 骨格の `navigationBar.tint`（`tint` は環境から読めないので、パネルから出すモーダルに掛け直すために持つ）。
    var sduiNavigationBarTint: Color? {
        get { self[BarTintKey.self] }
        set { self[BarTintKey.self] = newValue }
    }
}

/// 並びの上にモーダルがあれば、シートで次の並びを出す。`panel` は出すパネル（`nil` は並びそのもの）で、
/// ``SduiModalPlace`` が選んだ方だけが出す。
struct SduiNextModal: ViewModifier {
    @ObservedObject private var model: SduiNavigationModel
    @ObservedObject private var places: SduiModalPlaces
    private let layer: SduiModalLayer
    private let panel: UUID?

    init(layer: SduiModalLayer, panel: UUID?) {
        _model = ObservedObject(wrappedValue: layer.model)
        _places = ObservedObject(wrappedValue: layer.places)
        self.layer = layer
        self.panel = panel
    }

    func body(content: Content) -> some View {
        let next = layer.next.flatMap { places.panel(for: $0.id) == panel ? $0 : nil }
        content.sheet(item: Binding(
            get: { next },
            set: { [weak model, places, panel] entry in
                // 出す場所を移しただけの合図では閉じない。
                guard entry == nil, let next, places.panel(for: next.id) == panel else { return }
                model?.remove(from: next.id, moves: false)
            }
        )) { item in
            SduiNavigationLayer(model: layer.model, layer: layer.layer + 1, fallback: item, screen: layer.screen)
                .modifier(SduiStaysSheet())
                // presentation: "sheet" は、止まれる高さを決めたシート。modal は止まれる高さを付けない（いちばん上まで）。
                .modifier(SduiSheetDetentsModifier(sheet: item.sheet))
                .modifier(SduiLeaveBlocksSwipe(model: layer.model, start: item.id))
                .modifier(LeavesPanel(layer: panel == nil ? nil : layer))
        }
    }

    /// パネルの中から出したモーダルに、パネルを置いた所の環境を持ち込まない（並びから出したときと同じにする）。
    private struct LeavesPanel: ViewModifier {
        /// パネルの中から出したときの並び（並びから出したときは `nil`）。
        let layer: SduiModalLayer?
        @Environment(\.sduiSystemTypeSize) private var system
        @Environment(\.dynamicTypeSize) private var typeSize
        @Environment(\.sduiNavigationBarTint) private var barTint

        @ViewBuilder
        func body(content: Content) -> some View {
            if let layer {
                content
                    .transformEnvironment(\.self) { values in Self.reset(&values) }
                    .environment(\.sduiScreenOverlaid, layer.overlaid)
                    .environment(\.dynamicTypeSize, system ?? typeSize)
                    .environment(\.sduiSystemTypeSize, nil)
                    .environment(\.isEnabled, layer.isEnabled)
                    // 骨格のバーの色があるときは、画面の中身にアプリの既定の色が掛かっているので、バーのボタンの色に戻す
                    // （無ければ何も掛けない。アプリが外で掛けた tint を消さない）。
                    .modifier(SduiNavigationBarTint(tint: barTint))
            } else {
                content
            }
        }

        private nonisolated static func reset(_ values: inout EnvironmentValues) {
            let fresh = EnvironmentValues()
            func clear<Value>(_ key: WritableKeyPath<EnvironmentValues, Value>) { values[keyPath: key] = fresh[keyPath: key] }
            clear(\.sduiAccessibilityCombined)
            clear(\.sduiAccessibilityGrouped)
            clear(\.sduiPressPiece)
            clear(\.sduiInsideLongPress)
            clear(\.sduiAppearViewport)
            clear(\.sduiScrollBounds)
            clear(\.sduiRowShown)
            clear(\.sduiScreenCovered)
            clear(\.sduiRowInBounds)
            clear(\.sduiScrollingAxes)
            clear(\.sduiUnboundedAxes)
            clear(\.sduiFollowedAxes)
            clear(\.sduiScrollHold)
            clear(\.sduiScrollEdge)
            clear(\.sduiScrollEdgeRestTop)
            clear(\.sduiScrollStateTracker)
            clear(\.sduiScrollEffectRestTop)
            clear(\.sduiScrollEffectBottomExcess)
            clear(\.sduiScrollEffectOffset)
            clear(\.sduiScrollEffectContent)
            clear(\.sduiStickyInsetTracker)
            clear(\.sduiHidesTopScrollEdgeEffect)
            clear(\.sduiBarBackground)
            clear(\.sduiClipsTopSafeArea)
            clear(\.sduiExtendsBackgroundToTop)
            clear(\.sduiLayoutOwner)
        }
    }
}
#endif
