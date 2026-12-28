#if canImport(SwiftUI)
@_spi(Renderer) import SduiNativeCore
import SwiftUI

/// `NavigationStack` の path の要素（アプリの `NavigationLink(value:)`・`navigationDestination(for:)` とぶつけない型）。
struct SduiNavigationDestination: Hashable {
    let entry: SduiNavigationStack.Entry
}

/// モーダル 1 枚分（`layer` 番目の並び）の `NavigationStack`。上にモーダルがあれば、シートで次の並びを出す（``SduiNextModal``）。
/// 並びがもう無い（閉じるアニメーションの途中）ときは、`fallback`（シートを開いたときの最初の画面）を描き続ける。
struct SduiNavigationLayer: View {
    @ObservedObject var model: SduiNavigationModel
    let layer: Int
    let fallback: SduiNavigationStack.Entry?
    let screen: @MainActor (SduiNavigationStack.Entry) -> AnyView
    /// 次のモーダルを、ここと、開いているパネルのどちらから出すか。
    @StateObject private var places = SduiModalPlaces()
    @Environment(\.sduiScreenOverlaid) private var overlaid
    @Environment(\.sduiScreenHistory) private var outerHistory
    @Environment(\.isEnabled) private var isEnabled

    var body: some View {
        let layers = model.stack.layers
        let entries = layers.indices.contains(layer) ? layers[layer] : fallback.map { [$0] } ?? []
        if let first = entries.first {
            let rest = Array(entries.dropFirst())
            let modalLayer = SduiModalLayer(
                model: model, layer: layer, places: places, overlaid: overlaid, isEnabled: isEnabled, screen: screen
            )
            NavigationStack(path: Binding(
                get: { rest.map(SduiNavigationDestination.init) },
                set: { [weak model] path in model?.pathChanged(rest: rest, path: path) }
            )) {
                page(first)
                    .navigationDestination(for: SduiNavigationDestination.self) { page($0.entry) }
            }
            .environment(\.sduiModalLayer, modalLayer)
            .modifier(SduiNextModal(layer: modalLayer, panel: nil))
            .modifier(SduiLeaveAlert(model: model, layer: layer))
        }
    }

    /// 1 項目の画面。項目ごとに作り直す（`root` で入れ替えた最初の画面に、前の画面の状態を残さない）。
    private func page(_ entry: SduiNavigationStack.Entry) -> some View {
        let leading = model.stack.entries.firstIndex(where: { $0.id == entry.id }).map { model.stack.leading(at: $0) } ?? (entry.modal ? SduiNavigationStack.Leading.close : SduiNavigationStack.Leading.none)
        var close: (@MainActor () -> Void)?
        if leading == .close {
            close = { [weak model] in
                model?.leave(from: entry.id)
            }
        }
        var back: (@MainActor () -> Void)?
        if leading == .back {
            back = { [weak model] in
                model?.leave(from: entry.id)
            }
        }
        let link = SduiLeaveLink(report: { [weak model] in model?.setConfirmLeave($0, entry: entry.id) }, back: back)
        // 下の層の画面だけが、自分の見た目をホストに伝える（シートの中の画面は、シートの中だけを自分の見た目にする）。
        let reportScheme: SduiScreenSchemeSink? = layer == 0 ? SduiScreenSchemeSink { [weak model] in model?.setScreenScheme($0, entry: entry.id) } : nil
        return SduiNavigationPage(content: screen(entry), close: close)
            .environment(\.sduiScreenSchemeSink, reportScheme)
            .environment(\.sduiNavigationLeave, link)
            .environment(\.sduiNavigationEntry, entry.id)
            .environment(\.sduiScreenHistory, outerHistory.adding(model, entry: entry.id))
            // この画面の back は、この画面から上を閉じる。この画面が開いた画面から返った結果は、中の SduiView が受け取る。
            .environment(\.sduiActionHandler, SduiNavigationEntryHandler(model: model, from: entry.id))
            .environment(\.sduiNavigationResultSource, .host(SduiHostNavigationResults(model: model, id: entry.id)))
            .modifier(SduiScreenOverlaidModifier(model: model, layer: layer, entry: entry.id))
            .id(entry.id)
    }
}

/// `layer` 番目の並びの画面に、上にシートの画面が乗っているかを伝える（後ろに見えているので動かし続け、動画だけを止める。仕様 13 節）。
/// 同じ並びの上に積まれているか（``EnvironmentValues/sduiScreenCovered``）も伝える。
struct SduiScreenOverlaidModifier: ViewModifier {
    @ObservedObject var model: SduiNavigationModel
    let layer: Int
    /// この画面の履歴の項目。
    let entry: Int
    /// 外のホストの画面として、すでに上に乗られているか。
    @Environment(\.sduiScreenOverlaid) private var outer
    @Environment(\.sduiScreenCovered) private var outerCovered

    func body(content: Content) -> some View {
        let layers = model.stack.layers
        let top = layers.indices.contains(layer) ? layers[layer].last?.id : nil
        content.environment(\.sduiScreenOverlaid, outer || layers.count > layer + 1)
            // 同じ並びのいちばん上でない（上に積まれた・もう閉じた）画面は、出始めない（``SduiShownLifecycle``）。
            .environment(\.sduiScreenCovered, outerCovered || top != entry)
            // 移っていく画面は押しを受けない。次の画面を作る間に溜まった 2 回目の押しで、同じ画面を 2 枚開かない。
            .allowsHitTesting(model.stack.entries.last?.id == entry)
    }
}

/// シートの止まれる高さ（`sheet` が `nil` なら何もしない）。開いたときは、いちばん低い高さ（仕様 1.3 節）。
/// 2 つ以上の高さがあれば、掴む所（grabber）を出す（iOS の標準と同じ）。iPad の幅の広い画面では、OS がシートを中央のカードとして
/// 出し、高さは使わない（OS の出し方に従う。仕様 1.3 節）。
struct SduiSheetDetentsModifier: ViewModifier {
    let sheet: SduiSheet?
    @State private var selection: PresentationDetent?

    @ViewBuilder
    func body(content: Content) -> some View {
        if let sheet {
            let detents = sheet.detents.map(Self.detent)
            content
                .presentationDetents(Set(detents), selection: Binding(
                    get: { selection ?? Self.detent(sheet.initial) },
                    set: { selection = $0 }
                ))
                .presentationDragIndicator(detents.count > 1 ? .visible : .hidden)
        } else {
            content
        }
    }

    static func detent(_ detent: SduiSheet.Detent) -> PresentationDetent {
        switch detent {
        case .medium: .medium
        case .large: .large
        }
    }
}

/// 履歴の 1 項目の画面。モーダルの最初の画面には閉じるボタン（×）を出す。中の `SduiView` の `navigation.back` が
/// `hidden` なら出さない（`SduiView` が ``SduiNavigationPageState`` に書く）。
struct SduiNavigationPage: View {
    let content: AnyView
    let close: (@MainActor () -> Void)?
    @StateObject private var state = SduiNavigationPageState()

    var body: some View {
        content
            // ホストの画面は、入れ子の部品の中に置いても画面として扱う（バーを出す）。
            .environment(\.sduiNestedScreen, false)
            .environment(\.sduiNavigationPage, state)
            .environment(\.sduiNavigationClose, close)
            .toolbar {
                if let close, !state.backHidden, !state.drawsClose {
                    ToolbarItem(placement: .cancellationAction) { SduiCloseButton(action: close) }
                }
            }
    }
}

/// モーダルの最初の画面の閉じるボタン（×）。
struct SduiCloseButton: View {
    let action: @MainActor () -> Void

    var body: some View {
        // SF Symbols の xmark は、VoiceOver が端末の言語の「閉じる」と読む。
        Button(action: action) { Image(systemName: "xmark") }
    }
}
#endif
