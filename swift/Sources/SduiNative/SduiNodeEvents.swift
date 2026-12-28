#if canImport(SwiftUI)
@_spi(Renderer) import SduiNativeCore
import Foundation
import SwiftUI

/// ノードのイベント（押す・メニュー・引っ張って更新・末尾に近づく）と、そのゲートのキー。
extension SduiNodeView {
    /// このノードの押し方（`onTap`・`onLongPress`。仕様 13 節）。
    func pressPlan(_ component: SduiComponent) -> SduiPressPlan {
        let disabled: Bool = { if case let .button(button) = component { return button.disabled } else { return false } }()
        let isButton: Bool = { if case .button = component { return true } else { return false } }()
        return SduiPressPlan.resolve(
            tapsByFrame: component.tapsByFrame, isButton: isButton, disabled: disabled,
            hasTap: hasEvent("onTap"), hasLongPress: hasEvent("onLongPress"), insideLongPress: insideLongPress,
            // menu のあるノードは、押すとメニューが開く（onTap・onLongPress は走らない。仕様 13 節）。
            hasMenu: !node.menu.isEmpty
        )
    }

    /// 枠全体を押せるときの、読み上げでの形（``SduiPressReading``）。
    var pressReading: SduiPressReading {
        // 押せないノードでは使わないので、子孫をたどらない。
        guard hasEvent("onTap") || hasEvent("onLongPress") else { return .frame }
        return SduiPressReading.of(
            node, labels: SduiAccessibilityContainer.labels(props: node.propsBinding), insideCombined: accessibilityCombined
        )
    }

    /// 枠を読み上げの入れ物にするか（``SduiAccessibilityContainer``）。[component] が `nil`（パネルの中身）なら押せない枠とみなす。
    func containsAccessibility(_ component: SduiComponent?) -> Bool {
        SduiAccessibilityContainer.contains(
            mayHaveBackground: SduiAccessibilityContainer.mayHaveBackground(props: node.propsBinding, type: node.type, theme: context.theme),
            arranges: component != nil && SduiAccessibilityContainer.arranges(node),
            definesAccessibility: SduiAccessibilityContainer.definesAccessibility(props: node.propsBinding),
            pressable: component.map { pressPlan($0).framePressable } ?? false,
            hasMenu: !node.menu.isEmpty, insideGroup: accessibilityGrouped
        )
    }

    /// `event` のアクション列があるか（空の列は無いのと同じ）。
    func hasEvent(_ event: String) -> Bool {
        !(node.events[event]?.isEmpty ?? true)
    }

    /// イベントがあれば、その列を実行する（`concurrency`・`debounceMs` はモデルが扱う）。
    /// `extra` はこのイベントだけの一時スコープ（`onLink` の `link`）。外側の `item` などに重ねる。
    func fire(_ event: String, extra: [String: JsonValue] = [:]) {
        guard let list = node.events[event], !list.isEmpty else { return }
        context.model.events.trigger(
            list, at: "\(location).\(event)", gateKey: gateKey(event), locals: context.starting(locals).merging(extra) { _, new in new },
            runner: context.runner
        )
    }

    /// このノードを描くときのスコープ（外側の `item` などを重ねたもの）。
    /// `env`（`env.now` を含む）・`state`・画面の `data` を読むノードは、それを Store の今の値にしたもの（`refreshEnv`・`refreshState`・`refreshData`）。
    var nodeScope: SduiScope {
        locals.isEmpty ? baseScope : baseScope.adding(locals)
    }

    /// 一時スコープを含まないスコープ（`state`・`data`・`env`）。
    var baseScope: SduiScope {
        context.refreshing(env: refreshEnv, state: refreshState, data: refreshData).scope
    }

    /// `menu` の `index` 番目の項目が選ばれたら、その `onTap` を実行する（イベントと同じく同時に来たものは `concurrency` で扱う）。
    func fireMenu(_ index: Int) {
        guard node.menu.indices.contains(index) else { return }
        let list = node.menu[index].onTap
        guard !list.isEmpty else { return }
        let event = "menu.\(index).onTap"
        context.model.events.trigger(list, at: "\(location).\(event)", gateKey: gateKey(event), locals: context.starting(locals), runner: context.runner)
    }

    /// 引っ張って更新（`onRefresh`。仕様 14.1 節）の処理。列が無ければ `nil`（引っ張れない）。縦にスクロールするものだけが
    /// 引っ張れる。横の `list`・`scroll` に書いたら無視して報告する。
    func refreshAction(axis: SduiAxis) -> (@Sendable () async -> Void)? {
        switch SduiRefreshRule.of(events: node.events, axis: axis) {
        case .none:
            return nil
        case .ignoredHorizontal:
            context.report?(SduiIssue(
                .invalidNode, at: "\(location).onRefresh", "onRefresh works only on a vertical list, grid or scroll; ignored"
            ))
            return nil
        case .enabled:
            break
        }
        guard let list = node.events["onRefresh"] else { return nil }
        return context.model.events.refreshAction(
            list: list, at: "\(location).onRefresh", gateKey: gateKey("onRefresh"),
            locals: startingLocals, runner: context.runner
        )
    }

    /// 一覧の末尾に近づいたとき（`onEndReached`）・先頭に近づいたとき（`edge` が `.start` なら `onStartReached`。
    /// 仕様 14.1 節）の処理。列が無ければ `nil`。
    func endReachedAction(
        props: [String: JsonValue], propsLocation: String, edge: SduiEndReachedGate.Edge = .end
    ) -> SduiEndReached? {
        let event = edge == .end ? "onEndReached" : "onStartReached"
        guard let list = node.events[event], !list.isEmpty else { return nil }
        let threshold = SduiEndReachedGate.threshold(props: props, location: propsLocation, report: context.report, edge: edge)
        return SduiEndReached(
            model: context.model, threshold: threshold, edge: edge, list: list, location: "\(location).\(event)",
            gateKey: gateKey(event), locals: startingLocals, runner: context.runner
        )
    }

    /// 列を始めるたびに呼ぶ、今の一時スコープ（``SduiRenderContext/starting(_:)`` と同じ。文脈ごと＝モデルごとは掴まない）。
    private var startingLocals: @MainActor () -> [String: JsonValue] {
        let locals = locals, currentLocals = context.currentLocals
        return { currentLocals?(locals) ?? locals }
    }

    /// イベントのゲート（`concurrency`・`debounceMs`）を見分けるキー。テンプレートの中では項目ごとに別にする（仕様 10 節）。
    func gateKey(_ event: String) -> String {
        SduiDataScope.owner(location: location, itemKeys: itemKeys) + "#" + event
    }
}
#endif
