#if canImport(SwiftUI)
@_spi(Renderer) import SduiNativeCore
import Foundation
import SwiftUI

/// 並びを持つノード（`column`・`row`・`stack`・`scroll`）の、`transition` を持つ子の `visible` が変わったときに、
/// 出入りする子と周りの子を動かす（仕様 1.1 節）。そういう子が無ければ何もしない。動きは `transition` を持つ最初の子のもの。
struct TransitionAnimation: ViewModifier {
    let node: SduiNode
    let scope: SduiScope
    /// `row`・`column`・`stack` が繰り返す項目。
    let entries: [SduiListEntry]

    func body(content: Content) -> some View {
        if let animation = node.firstChildTransitionAnimation {
            if node.repeatsTemplate {
                content.animation(SduiMotion.unlessReduced(animation), value: node.hiddenTransitioningItems(in: scope, entries: entries))
            } else {
                content.animation(SduiMotion.unlessReduced(animation), value: node.transitioningVisibilities(in: scope))
            }
        } else {
            content
        }
    }
}

/// `transition` を持つ子の出入りを、その子の動きで動かす。無ければ何もしない。
private struct ChildTransitionAnimation: ViewModifier {
    let child: SduiNode
    let scope: SduiScope

    func body(content: Content) -> some View {
        if let transition = child.transition {
            content.animation(
                SduiMotion.unlessReduced(transition.animation.swiftUI),
                value: child.visible?.evaluate(in: scope, report: nil).isTruthy ?? true
            )
        } else {
            content
        }
    }
}

/// 1 回の描画でノードが共有するもの。`data` を持つノードの子孫には、その段を足したもの（`entering`）を渡す。
struct SduiRenderContext {
    let model: SduiScreenModel
    /// この場所の範囲で `reload` を引くランナー。
    var runner: SduiActionRunner
    /// 描画を始めた時点の `state`・`data`・`env`（`data` はこの場所から見えるもの）。
    var scope: SduiScope
    let theme: SduiTheme?
    let report: SduiIssueReporter?
    let imageProvider: SduiImageProvider?
    let asyncPlaceholder: SduiAsyncPlaceholder?
    /// アプリが登録したコンポーネント（仕様 13.3 節）。
    let components: SduiComponents
    /// この場所から見えるノードの `data`（仕様 11.1 節）。
    var dataScope: SduiDataScope
    /// 式を評価するスコープを作る（`data` の範囲ごと）。
    let makeScope: @MainActor (SduiDataScope) -> SduiScope
    /// その範囲で `reload` を引くランナーを作る。
    let makeRunner: @MainActor (SduiDataScope) -> SduiActionRunner
    /// 画面ごと描き直した回の番号（`SduiView` が描くたびに進める）。同じ番号の文脈を受け取った子は、親だけが描き直しても
    /// 描き直さない（`SduiNodeView` の `==`。`state`・`env.now`・画面の `data` を読む子は自分の合図で描き直す。仕様 2.2 節）。
    var generation = 0
    /// `firstFit` が入るかを測っている向き（仕様 13 節）。この向きに上限なしで測られた `column` / `row` は、分け合う子を、いちばん長い子の
    /// 長さで数える。中身をその向きに上限なしで並べるもの（同じ向きに動く `scroll` など）の中では外す（描くときの長さを変えない）。
    var fitAxes: Set<SduiAxis> = []
    /// 外側に重なった `firstFit` の数（``SduiComponent/FirstFit/maxDepth`` を超えたら測らない）。
    var fitDepth = 0
    /// 縦の `firstFit` の候補か（すぐ中の縦の `scroll` が、中身の幅を使ってよい幅で止める。``SduiCappedWidth``）。
    var capsScrollWidth = false
    /// 一時スコープの `args`・`let` を今の値にしたもの（ノードの `data` を取得するときと列を始めるときに読む。仕様 1.1・11.1 節）。
    /// 部品の外で `let` も無ければ `nil`。
    var currentLocals: (@MainActor ([String: JsonValue]) -> [String: JsonValue])?
    /// すぐ外側の `row`・`column` の並べ方が、`row` の折り返しの式で替わりうるか。すぐ中の子は、交わる向きをほかの子に
    /// 合わせるかが替わっても作り直されないよう、いつも同じ形で包む（``SduiProposedCross``）。
    var parentRearranges = false

    /// すぐ中の子に渡すもの（``parentRearranges``）。
    func rearranging(_ rearranges: Bool) -> SduiRenderContext {
        guard parentRearranges != rearranges else { return self }
        var context = self
        context.parentRearranges = rearranges
        return context
    }

    /// `owner` のノードの `data`（名前 `names`）に入った、子孫に渡すもの。
    @MainActor
    func entering(owner: String, names: some Sequence<String>) -> SduiRenderContext {
        var copy = self
        copy.dataScope = dataScope.entering(owner: owner, names: names)
        copy.scope = makeScope(copy.dataScope)
        copy.runner = makeRunner(copy.dataScope)
        return copy
    }

    /// 列を始めるときの一時スコープ。描いたときの `locals` の `args`・`let` を、今の `state` で評価し直す（仕様 1.1 節）。
    @MainActor
    func starting(_ locals: [String: JsonValue]) -> [String: JsonValue] {
        currentLocals?(locals) ?? locals
    }

    /// `let` を書いたか部品を使う `node` の中に入った、子孫に渡すもの。`locals` は `node` の外側の一時スコープ。
    @MainActor
    func naming(_ node: SduiNode, locals: [String: JsonValue]) -> SduiRenderContext {
        var copy = self
        let outer = currentLocals, makeScope = makeScope, dataScope = dataScope
        copy.currentLocals = { node.currentLocals($0, base: makeScope(dataScope), outside: outer?(locals) ?? locals) }
        return copy
    }
}

extension SduiNodeView: @preconcurrency Equatable {
    /// 同じ画面（モデル）の同じ回（`generation`）の文脈で、同じ場所・同じ一時スコープのノードなら同じとみなす（SwiftUI が子の
    /// body を評価し直さない）。ノードは画面の中の場所で決まる（同じモデルのドキュメントは変わらない）ので、木を中まで比べない。
    /// 一時スコープ（`item`・部品の `args`）はコードポイントの並びで比べる（`==` は NFC と NFD を同じとみなす）。
    static func == (a: SduiNodeView, b: SduiNodeView) -> Bool {
        a.context.model === b.context.model && a.context.generation == b.context.generation && a.context.fitAxes == b.context.fitAxes
            && a.context.capsScrollWidth == b.context.capsScrollWidth
            && sameText(a.location, b.location) && a.itemKeys == b.itemKeys
            && a.parentAxis == b.parentAxis && a.parentHugsCross == b.parentHugsCross && a.parentSwitchesCross == b.parentSwitchesCross
            && a.parentIsRow == b.parentIsRow && a.parentIsStack == b.parentIsStack
            && a.enteredComponent == b.enteredComponent && a.liveRefreshed == b.liveRefreshed
            && a.refreshEnv == b.refreshEnv && a.refreshState == b.refreshState && a.refreshData == b.refreshData && a.refreshTick == b.refreshTick
            && JsonValue.object(a.locals).strictlyEquals(.object(b.locals))
    }
}

/// ノード 1 つを描く。`props` を評価して `SduiComponent`・`SduiStyle`・`SduiTextStyle` に読み、SwiftUI に写す。
///
/// 読み方（何を報告し、何を既定値にするか）はコアが決める。ここは写すだけにする。
struct SduiNodeView: View {
    let node: SduiNode
    /// ノードの場所（`body.children.0`）。報告とイベントの場所に使う。
    let location: String
    /// 一時スコープ（繰り返しの `item`・`index`）。
    let locals: [String: JsonValue]
    /// 囲む `list` / `grid` の項目のキー（外側から順）。同じテンプレートの項目どうしでイベントのゲートを分けるのに使う。
    let itemKeys: [String]
    var context: SduiRenderContext
    /// 親が子を並べる向き（`column` は縦、`row` は横、`scroll` はその向き）。`stack` の中とルートでは nil。
    /// `spacer` は `column` / `row` の中で残りを埋める。`scroll` の中では主軸の提案が無いので `minLength` になる。
    /// nil（`stack` の中・ルート）では `minLength` の大きさだけを取る（仕様 13 節）。
    var parentAxis: SduiAxis? = nil
    /// 親（`parentAxis` の向きに並べる `column` / `row`）の交わる向きの長さが決まっていないか（`height` の無い `row`、
    /// `row` の直接の子で `width` の無い `column`）。真なら、交わる向きをほかの子に合わせる子になりうる（仕様 13 節）。
    var parentHugsCross = false
    /// ``parentHugsCross`` が、親の大きさの式の値で変わりうるか（変わっても、合わせる子の形を変えない）。
    var parentSwitchesCross = false
    /// 親が `row` か（横の `scroll`・`marquee` では偽）。`row` の直接の子で `width` の無い `column` だけが、幅をほかの子に合わせる子で
    /// 広がらない並べ方になる（仕様 13 節「縦横を入れ替えた形」）。
    var parentIsRow = false
    /// 親が `stack` か（すぐ中の子だけが `stackAlignment` で自分の置き場所を決める。仕様 12 節）。
    var parentIsStack = false
    /// 部品を展開したノード・`let` を書いたノード（``SduiNode/changesLocals``）の中に入ったところか。入ったら `visible` と出入りの動きは外側で済んでいる。
    var enteredComponent = false
    /// `env`・`state`・画面の `data` を読むノードを、それが変わったときに自分だけ描き直す包み（`SduiLiveRefresh`）の中か。
    var liveRefreshed = false
    /// 式を評価するとき、`env`・`state` を Store の今の値にするか（`SduiLiveRefresh` が決める）。子に渡す `context` は
    /// 受け取ったままにする（親だけが描き直したときに、子を描き直さないため。仕様 2.2 節）。
    var refreshEnv = false
    var refreshState = false
    /// 式を評価するとき、`data` を Store の今の値にするか（`SduiLiveRefresh` が決める）。
    var refreshData = false
    /// 包みが購読する合図の進み（`SduiLiveRefresh` が入れる。進むと `==` が違うとみなし、描き直す）。
    var refreshTick = 0
    // 環境の値を足したら、``rereadingEnvironment`` にも足す。
    /// 外側の `scroll` がスクロールさせている向き。同じ向きの `scroll` はスクロールさせずに並べる（仕様 13 節）。
    @Environment(\.sduiScrollingAxes) var scrollingAxes
    /// 外側の `scroll` が並べていて、大きさに上限の無い向き（間の固定の大きさのノードで外れる）。同じ向きの `scroll`・`list`・`grid` は
    /// 自分ではスクロールしない（``unscrolledAxes(_:)``）。
    @Environment(\.sduiUnboundedAxes) var unboundedAxes
    /// 上限の無い向きのうち、ほかの子に合わせて長さの決まった枠の中の向き（並べ方だけが読む）。
    @Environment(\.sduiFollowedAxes) var followedAxes
    /// 祖先に長押し（`onLongPress`）を持つノードがあるか。
    @Environment(\.sduiInsideLongPress) var insideLongPress
    /// 祖先が子孫の読み上げをまとめる・役割を足すか（``SduiAccessibilityContainer``）。
    @Environment(\.sduiAccessibilityGrouped) var accessibilityGrouped
    /// 祖先が子孫を 1 つの読み上げの要素にまとめているか（``SduiPressReading``）。
    @Environment(\.sduiAccessibilityCombined) var accessibilityCombined

    var body: some View {
        // env（env.now を含む）・state・画面の data を読むノードは、それが変わったときに自分だけ描き直す（画面全体は描き直さない。仕様 2.2・5.4 節。
        // Kotlin と同じ）。
        let model = context.model
        let readsNow = model.document.readsNow && node.readsNow
        let readsEnv = !node.envReads.isEmpty
        let readsState = !node.stateReads.isEmpty
        let readsData = !node.dataReads.isEmpty
        if !liveRefreshed && (readsNow || readsEnv || readsState || readsData) {
            SduiLiveRefresh(
                now: readsNow ? model.nowTicker : model.idleTicker,
                env: readsEnv ? model.envTickers.ticker(for: node.envReads) : model.idleTicker,
                state: readsState ? model.stateTickers.ticker(for: node.stateReads) : model.idleTicker,
                data: readsData ? model.dataTickers.ticker(for: node.dataReads) : model.idleTicker,
                readsEnv: readsNow || readsEnv,
                readsState: readsState,
                readsData: readsData,
                view: rereadingEnvironment
            )
        } else {
            content
        }
    }

    /// 環境の値を、描く所で読み直すようにした自分。`body` の中の `self` の `@Environment` は読み終えた値を持つので、そのまま別の View の中で
    /// 描くと、祖先の環境の値だけが後から変わっても（外側の高さが決まるなど）届かない。
    private var rereadingEnvironment: SduiNodeView {
        var copy = self
        copy._scrollingAxes = Environment(\.sduiScrollingAxes)
        copy._unboundedAxes = Environment(\.sduiUnboundedAxes)
        copy._followedAxes = Environment(\.sduiFollowedAxes)
        copy._insideLongPress = Environment(\.sduiInsideLongPress)
        copy._accessibilityGrouped = Environment(\.sduiAccessibilityGrouped)
        copy._accessibilityCombined = Environment(\.sduiAccessibilityCombined)
        return copy
    }

    @ViewBuilder
    private var content: some View {
        let scope = nodeScope
        let report = context.report
        if enteredComponent {
            visibleBody(scope: scope, report: report)
        } else if node.visible?.evaluate(in: scope, report: report).isTruthy ?? true {
            // 出入りの動き（仕様 1.1 節）は、出入りするこの塊に掛ける。動かすのは、並びを持つ親が visible の変化を見て掛ける animation。
            Group {
                if node.changesLocals {
                    // 部品の中は使う側のスコープで評価した args だけを一時スコープにし（仕様 1.6 節）、let の名前を足して描く（1.1 節）。
                    SduiNodeView(
                        node: node, location: location, locals: node.innerLocals(base: baseScope, locals: locals, report: report), itemKeys: itemKeys,
                        context: context.naming(node, locals: locals), parentAxis: parentAxis, parentHugsCross: parentHugsCross, parentSwitchesCross: parentSwitchesCross, parentIsRow: parentIsRow, parentIsStack: parentIsStack, enteredComponent: true, liveRefreshed: liveRefreshed,
                        refreshEnv: refreshEnv, refreshState: refreshState, refreshData: refreshData, refreshTick: refreshTick
                    )
                } else {
                    visibleBody(scope: scope, report: report)
                }
            }
            .sduiTransition(node.transition)
        }
    }

    @ViewBuilder
    private func visibleBody(scope: SduiScope, report: SduiIssueReporter?) -> some View {
        let propsLocation = "\(location).props"
        // 名前付きのスタイル（props.style）をテーマから重ねてから読む（仕様 15.1 節）。
        let props = node.resolvedProps(in: scope, location: propsLocation, theme: context.theme, report: report)
        let component = SduiComponent.resolve(
            type: node.type, props: props, location: propsLocation, theme: context.theme, report: report,
            entrySlot: context.model.listEntries.slot(node: node, location: location, itemKeys: itemKeys)
        ).lockedWhenOnlyShowing(onChange: node.events["onChange"])
        if case let .unknown(type) = component, context.components.builder(for: type) == nil {
            // 登録の無い未知の type は何も描かず、イベント（onAppear を含む）も実行しない。
            // 登録が無いことを type の場所に報告する（同じ報告は画面ごとに 1 回。仕様 13.3 節）。
            let _ = report?(SduiIssue(.invalidNode, at: "\(location).type", "no component is registered for this type"))
            EmptyView()
        } else {
            // wrap の row は width が無ければ fill（仕様 13 節「折り返しの並び」）。
            let style = component.layoutStyle(SduiStyle.resolve(props, location: propsLocation, theme: context.theme, report: report))
            // button はスタイルをラベルの側に掛ける（枠全体を押せるように）。
            let isButton: Bool = { if case .button = component { return true } else { return false } }()
            // ノードの data は初めて描くときに作り、出たら読む（onAppear の列より先。仕様 11.1 節）。
            let _ = prepareData()
            // 子孫に渡すもの（data を持てばその段を足す）。子ごとに作り直さないよう、ここで 1 回だけ作る。
            let inner = (node.data.isEmpty ? context : context.entering(owner: owner, names: node.data.keys)).fitting(inside: component)
                .rearranging(rearrangesChildren(component, style: style))
            // text は、広い枠の中で文字のかたまりを textAlign の向きに寄せる（仕様 12 節）。報告は content の側で出す。
            let textAlign: SduiTextAlign? = {
                guard case .text = component else { return nil }
                return SduiTextStyle.resolve(props, location: propsLocation, theme: context.theme, report: nil).textAlign
            }()
            let isPager: Bool = { if case .pager = component { return true } else { return false } }()
            // 項目も empty も無い pager は何も描かず場所も取らない（Compose と同じ）。比の枠は自前の Layout なので空でも枠ができる。
            // 比を外すと View が無くなって onAppear・onExpire が走らないので、大きさ 0・並べ方の外の View として残す。
            let vanishes: Bool = {
                guard case let .pager(pager) = component else { return false }
                return style.aspectRatio != nil && pager.entries.isEmpty && node.slots["empty"] == nil
            }()
            // list・grid の padding はスクロールの内側に付ける（content の側で掛ける。仕様 14.1 節）。
            let framed: SduiStyle = {
                if isButton { return SduiStyle() }
                var outer = style
                if component.padsInsideScroll { outer.padding = nil }
                if vanishes {
                    outer = outer.withoutLimits
                    outer.width = .fixed(0)
                    outer.height = .fixed(0)
                }
                return outer
            }()
            let writesTextScaling = SduiTextScaling.mayBeWritten(node: node, props: props, theme: context.theme)
            // 値が付いたり消えたりしても中身を作り直さないスタイルのキー。
            // `async` は、枠を持たない間は中身が親の並びで大きさを決める（仕様 14.2 節）。自前の並べ方で包むと、残りを分け合う印が親に
            // 届かなくなるので、大きさのキーは数えない。
            let switches = SduiStyleSwitches(props: node.propsBinding, theme: context.theme)
                .subtracting(node.type == "async" ? [.limits, .lengths, .aspectRatio] : [])
            // 折り返す row は、width も比も無い間だけ fill になる（SduiComponent.layoutStyle）。width を書いていなくても替わりうる。
            let foldedWidth: SduiStyleSwitches = node.type == "row" && node.props.objectValue?["wrap"] != nil ? .width : []
            if case let .panel(panel) = component {
                // パネルは置いた場所で大きさを取らず、スタイル・押す操作・読み上げは重ねて出す中身の側に掛ける（仕様 13 節）。
                panelNode(panel, style: style, writesTextScaling: writesTextScaling, propsLocation: propsLocation, inner: inner)
            } else {
                content(component, style: style, props: props, propsLocation: propsLocation, inner: inner)
                    // 固定の大きさの向きは、中身には上限がある（外側の scroll の中でも、中の scroll・list・grid は自分でスクロールする。仕様 13 節）。
                    .environment(\.sduiUnboundedAxes, unscrolledAxes(style))
                    .environment(\.sduiFollowedAxes, innerFollowedAxes(component, style: style))
                    .sduiStyle(
                        framed, alignment: component.contentAlignment(textAlign: textAlign),
                        // 背景を持ちうる枠を読み上げの入れ物にする（ノードの定義で決める）。
                        containsAccessibility: containsAccessibility(component),
                        // 交わる向きをほかの子に合わせるなら、padding を含めた外枠をその長さちょうどにする（仕様 13 節）。
                        followsCross: followsCross(component, style: style) ? parentAxis : nil,
                        keepsCross: !drawsNothing(component) && keepsCross(component, style: style, switches: switches),
                        // 何も描かない並びは包まない（包むと大きさ 0 の子として並びの間隔を取る。Compose は何も置かない）。
                        limits: !isButton && (SduiStyle.writesLimits(props) || switches.contains(.limits)) && !drawsNothing(component),
                        switches: isButton || drawsNothing(component) ? [] : switches.union(foldedWidth),
                        keepsProposal: component.wrapsChildren
                    )
                    // 使えない入力は、背景・枠線を含めて全体を薄くする（仕様 13.1 節。button と同じ。Compose と同じ形）。
                    .opacity(component.dimsWhenDisabled ? 0.4 : 1)
                    // 描いたものは、空いた所も含めて枠全体（padding を含む）で押す操作を止める（stack の下の兄弟に届けない。仕様 13 節）。
                    .modifier(SduiBlocksTapsBelow(enabled: component.blocksTapsBelow(style: style)))
                    // icon の menu は枠全体を押すと開く（button は content の側で Menu にする。仕様 13 節）。
                    .modifier(SduiMenuTarget(
                        items: isButton ? [] : node.menu, scope: scope, location: "\(location).menu", report: report,
                        swallowsLongPress: pressPlan(component).swallowsLongPress, select: { fireMenu($0) }
                    ))
                    // button 以外でも、text・image・icon・column・row・stack に onTap・onLongPress があれば枠全体を押せる（仕様 13 節）。
                    .modifier(SduiTapTarget(
                        plan: pressPlan(component), reading: pressReading,
                        tap: { fire("onTap") },
                        longPress: { fire("onLongPress") }
                    ))
                    // 長押しを持つノードの子孫には、そのことを伝える（入れ子では内側だけが走るように。仕様 13 節）。
                    .environment(\.sduiInsideLongPress, insideLongPress || pressPlan(component).longPress)
                    // 読み上げをまとめる・役割を足すノードの子孫は、読み上げの入れ物にしない。
                    .environment(\.sduiAccessibilityGrouped, SduiAccessibilityContainer.groupsDescendants(
                        definesAccessibility: SduiAccessibilityContainer.definesAccessibility(props: node.propsBinding),
                        pressable: pressPlan(component).framePressable, hasMenu: !node.menu.isEmpty, insideGroup: accessibilityGrouped
                    ))
                    // 読み上げ（仕様 12.1 節）。何を掛けるかはコアの applied が決める。
                    .sduiAccessibility(
                        SduiAccessibility.resolve(props, location: propsLocation, report: report).applied(toType: node.type),
                        // progress も元から 1 つの要素（進み具合の値を持つ）なので、button と同じくまとめ直さない。
                        // menu のある icon もボタンとして読み、押す操作を残す（まとめ直すと Menu の押す操作が消える。仕様 13 節）。
                        isButton: isButton || !node.menu.isEmpty || { if case .progress = component { return true } else { return false } }(),
                        isImage: node.menu.isEmpty && { switch component { case .image, .icon: return true; default: return false } }(),
                        isInput: component.isNamedInput,
                        keepsElement: switches.contains(.traits) && (isButton || (pressPlan(component).framePressable && !SduiAccessibilityPlan.hasOperableDescendant(node))),
                        pressesPieces: pressPlan(component).framePressable && pressReading == .pieces
                    )
                    // 読み上げの操作で onTap を走らせる（読み上げの指定より外）。
                    .modifier(SduiTapAccessibilityAction(plan: pressPlan(component), reading: pressReading, tap: { fire("onTap") }))
                    // 中に部品のある押せる枠の、文字と絵（枠の代わりに押せるようにする）。
                    .modifier(SduiPressPiece(enabled: accessibilityGrouped && SduiPressReading.isPiece(node)))
                    // 傾き（仕様 12 節）。押す操作・読み上げより外（一緒に回る）、animation より内（変わった角度を動かす）。
                    .modifier(SduiRotationModifier(rotation: style.rotation, keeps: switches.contains(.rotation)))
                    // スタイルの値が変わったときの動き（仕様 12 節）。
                    .sduiAnimation(style)
                    // 描く位置のずらし（仕様 12 節）。押す操作・読み上げ・animation より外（一緒に動き、animation では動かさない）。
                    .modifier(SduiOffsetModifier(offset: style.offset, keeps: switches.contains(.offset)))
                    // 子の出入りで、周りの子と自分の背景・枠の大きさも動かす（仕様 1.1 節）。
                    .modifier(TransitionAnimation(node: node, scope: childScope(inner), entries: Self.repeatedEntries(component)))
                    // 初めて見える範囲に入ったときの動き（仕様 1.1 節「出現の動き」）。レイアウトのテストが測る枠より内側に掛ける。
                    // 書いたノードにだけ掛ける（書いていないノードに状態・環境の購読を作らない。Compose と同じ方針）。
                    .modifier(SduiAppearIfNeeded(appear: node.appear, key: owner, model: context.model))
                    // 文字の拡大の指定（仕様 12 節の textScaling）。自分の文字と子孫に効くよう、中身とスタイルより外に掛ける。
                    .modifier(SduiTextScalingIfNeeded(writes: writesTextScaling, scaling: style.textScaling))
                    .background { if !vanishes, let id = node.id { SduiFrameProbe(id: id) } }
                    // 配置の検査の記録（テストで記録係を入れたときだけ）。
                    .background {
                        SduiLayoutProbe(
                            location: location, itemKeys: itemKeys, type: node.type, id: node.id, props: props,
                            propsLocation: propsLocation, theme: context.theme, style: style
                        )
                    }
                    // data・onAppear・onDisappear のどれかを書いたノードにだけ、出入りを見る。
                    .modifier(SduiNodeLifecycle(
                        observes: !node.data.isEmpty || hasEvent("onAppear") || hasEvent("onDisappear"),
                        appear: {
                            // 隠れている間に捨てられていたら作り直す（SwiftUI は、出直した行の body を評価し直すとは限らない）。
                            prepareData()
                            if !node.data.isEmpty { context.model.data.startNode(owner) }
                            fire("onAppear")
                        },
                        disappear: {
                            if !node.data.isEmpty { context.model.data.stopNode(owner) }
                            fire("onDisappear")
                        }
                    ))
                    // 締め切りに達したら onExpire を 1 回だけ実行する（仕様 1.1 節）。
                    .modifier(expiryWatch(scope: scope))
                    // column / row の中で、ほかの子を測った残りを分け合うか（SduiLinearLayout が読む）。
                    .layoutValue(key: SduiStretchKey.self, value: component.stretches(
                        style: style, parentAxis: parentAxis, emptyFills: emptySlotFills(component, inner: inner)
                    ))
                    .layoutValue(key: SduiStretchWeightKey.self, value: CGFloat(style.weight ?? 1))
                    .layoutValue(key: SduiStretchLimitKey.self, value: style.maxLength(parentAxis) ?? .infinity)
                    // stack の中での自分の置き場所（SduiStackLayout が読む）。
                    .modifier(SduiStackPlace(inStack: parentIsStack, style: style))
                    .modifier(SduiPagerFlow(isPager: isPager, vanishes: vanishes))
                    // 交わる向きの大きさをほかの子に合わせるか（交わる向きの長さの無い SduiLinearLayout が読む）。
                    .layoutValue(key: SduiCrossFollowKey.self, value: followsCross(component, style: style))
            }
        }
    }

    @ViewBuilder
    private func content(
        _ component: SduiComponent, style: SduiStyle, props: [String: JsonValue], propsLocation: String,
        inner: SduiRenderContext
    ) -> some View {
        switch component {
        case let .text(text):
            textContent(text, props: props, propsLocation: propsLocation)
        case let .markdown(markdown):
            markdownContent(markdown, props: props, propsLocation: propsLocation)
        case let .image(image):
            imageContent(image, style: style, propsLocation: propsLocation)
        case let .video(video):
            videoContent(video, style: style, propsLocation: propsLocation)
        case let .map(map):
            mapContent(map, style: style, propsLocation: propsLocation)
        case let .icon(icon):
            SduiIconView(icon: icon, location: propsLocation, report: context.report)
        case let .button(button):
            buttonContent(button, component: component, style: style, props: props, propsLocation: propsLocation)
        case let .column(column):
            // row の直接の子で width の無い column は、幅をほかの子に合わせる子では広がらない（仕様 13 節。横の scroll・marquee の子は除く）。
            let hugs = parentIsRow && style.width == nil && style.aspectRatio == nil
            SduiContainerFrame(alignment: component.contentAlignment(), parentAxis: parentAxis) {
                SduiLinearLayout(
                    axis: .vertical, spacing: column.spacing, crossAlignment: Alignment(horizontal: column.alignment.horizontal, vertical: .top),
                    hugsCross: hugs, sharesEvenly: inner.fitAxes.contains(.vertical),
                    mainUnbounded: isUnbounded(.vertical, component, style: style)
                ) { children(axis: .vertical, hugsCross: hugs, entries: column.entries, inner: inner) }
            }
        case let .row(row):
            // 折り返すかが値で替わっても子を作り直さないよう、同じ所に並べ方だけを替えて描く（別の枝にすると、入力欄のフォーカスや
            // 中のスクロールの位置が消え、onAppear がもう一度走る）。
            let hugs = style.height == nil && style.aspectRatio == nil
            let layout = rowLayout(row, hugs: hugs, unbounded: isUnbounded(.horizontal, component, style: style), inner: inner)
            SduiContainerFrame(alignment: component.contentAlignment(), parentAxis: parentAxis) {
                layout {
                    // 折り返しの並び（仕様 13 節）では、子は重ねる並べ方と同じに測り（fill は行の幅いっぱい）、spacer は描かない。
                    children(
                        axis: row.wrap ? nil : .horizontal, hugsCross: hugs && !row.wrap, inRow: !row.wrap, skipsSpacers: row.wrap,
                        entries: row.entries, inner: inner
                    )
                }
            }
        case let .stack(stack):
            if node.mayPlaceChildren(theme: context.theme) {
                SduiStackLayout(
                    alignment: stack.alignment, style: style, parentAxis: parentAxis, followsCross: followsCross(component, style: style)
                ) { children(axis: nil, inStack: true, entries: stack.entries, inner: inner) }
            } else {
                SduiContainerFrame(alignment: component.contentAlignment(), parentAxis: parentAxis) {
                    children(axis: nil, entries: stack.entries, inner: inner)
                }
            }
        case let .firstFit(fit):
            SduiContainerFrame(alignment: component.contentAlignment(), parentAxis: parentAxis) { firstFitContent(fit, style: style, inner: inner) }
        case let .spacer(spacer):
            spacerContent(spacer)
        case let .scroll(scroll):
            scrollNode(scroll, component: component, style: style, inner: inner)
        case let .divider(divider):
            Rectangle()
                .fill(divider.color.map(\.swiftUI) ?? Color.secondary.opacity(0.3))
                .frame(height: divider.thickness)
                .frame(maxWidth: .infinity)
        case let .progress(progress):
            SduiProgressView(progress: progress)
        case let .skeleton(skeleton):
            SduiSkeletonView(
                skeleton: skeleton,
                sizedHeight: style.height != nil || style.aspectRatio != nil,
                sized: style.width != nil || style.height != nil || style.aspectRatio != nil,
                rectHeight: style.fitted(SduiComponent.Skeleton.rectHeight, .vertical),
                circleSize: CGSize(
                    width: style.fitted(SduiComponent.Skeleton.circleSize, .horizontal),
                    height: style.fitted(SduiComponent.Skeleton.circleSize, .vertical)
                )
            )
        case let .qrCode(qrCode):
            SduiQRCodeView(
                qrCode: qrCode, sized: style.width != nil || style.height != nil || style.aspectRatio != nil,
                defaultSize: CGSize(
                    width: style.fitted(SduiComponent.QRCode.defaultSize, .horizontal), height: style.fitted(SduiComponent.QRCode.defaultSize, .vertical)
                )
            )
        case let .barcode(barcode):
            SduiBarcodeView(
                barcode: barcode, sizedWidth: style.width != nil || style.aspectRatio != nil, sizedHeight: style.height != nil || style.aspectRatio != nil,
                defaultSize: CGSize(
                    width: style.fitted(SduiComponent.Barcode.defaultWidth, .horizontal), height: style.fitted(SduiComponent.Barcode.defaultHeight, .vertical)
                )
            )
        case let .table(table):
            tableContent(table, props: props, propsLocation: propsLocation)
        case let .chart(chart):
            SduiChartView(chart: chart, sizedHeight: style.height != nil || style.aspectRatio != nil, defaultHeight: style.fitted(SduiComponent.Chart.defaultHeight, .vertical))
        case let .confetti(confetti):
            SduiConfettiView(
                confetti: confetti, sizedWidth: style.width != nil || style.aspectRatio != nil, sizedHeight: style.height != nil || style.aspectRatio != nil
            )
        case let .marquee(marquee):
            SduiMarqueeView(marquee: marquee) {
                SduiLinearLayout(
                    axis: .horizontal, spacing: marquee.spacing, crossAlignment: Alignment(horizontal: .leading, vertical: marquee.alignment.vertical),
                    mainUnbounded: true
                ) { children(axis: .horizontal, inner: inner) }
                // 中身は横に上限なしで測る（`scroll` の横の中と同じ。同じ向きの scroll はスクロールさせずに並べる）。
                .environment(\.sduiScrollingAxes, scrollingAxes.union([.horizontal]))
                .environment(\.sduiUnboundedAxes, unscrolledAxes(style).union([.horizontal]))
                .environment(\.sduiFollowedAxes, innerFollowedAxes(component, style: style).subtracting([.horizontal]))
            }
        case let .textField(field):
            textFieldContent(field, props: props, propsLocation: propsLocation)
        case let .toggle(toggle):
            toggleContent(toggle, props: props, propsLocation: propsLocation, hugs: SduiHugWidth(component, style: style))
        case let .datePicker(picker):
            datePickerContent(picker, props: props, propsLocation: propsLocation, hugs: SduiHugWidth(component, style: style))
        case let .calendar(calendar):
            calendarContent(calendar, propsLocation: propsLocation)
        case let .slider(slider):
            sliderContent(slider, props: props, propsLocation: propsLocation)
        case let .picker(picker):
            pickerContent(picker, props: props, propsLocation: propsLocation, hugs: SduiHugWidth(component, style: style))
        case let .list(list):
            listContent(list, style: style, props: props, propsLocation: propsLocation, inner: inner)
        case let .grid(grid):
            gridContent(grid, style: style, props: props, propsLocation: propsLocation, inner: inner)
        case let .pager(pager):
            pagerContent(pager, propsLocation: propsLocation, inner: inner)
        case let .swipeCards(cards):
            swipeCardsContent(cards, propsLocation: propsLocation, inner: inner)
        case .async:
            asyncContent(style: style, inner: inner)
        case .panel:
            // visibleBody が panelNode で描く（ここには来ない）。
            EmptyView()
        case let .unknown(type):
            customContent(type, props: props, propsLocation: propsLocation, inner: inner)
        }
    }

    /// 子の並べ方が、描いている間に替わりうるか（折り返すかを式で書いた `row` と、そのすぐ中の `column`・自分の枠を持たない
    /// `async`）。`column` の中身は並びの向きが替わらないが、中身の幅を子に合わせるかが替わる。交わる向きの長さが替わりうるものは
    /// ``switchesCross``。
    private func rearrangesChildren(_ component: SduiComponent, style: SduiStyle) -> Bool {
        switch component {
        case .row:
            if case let .object(fields) = node.propsBinding, let wrap = fields["wrap"], !wrap.isConstant { return true }
        case .column:
            return context.parentRearranges
        case .async:
            return context.parentRearranges && !style.ownsFrame
        default:
            break
        }
        return false
    }

    /// `row` の並べ方。
    private func rowLayout(_ row: SduiComponent.Row, hugs: Bool, unbounded: Bool, inner: SduiRenderContext) -> AnyLayout {
        if row.wrap {
            return AnyLayout(SduiWrapLayout(
                spacing: row.spacing, lineSpacing: row.lineSpacing, alignment: row.alignment, lineAlignment: row.lineAlignment,
                minColumnWidth: row.minColumnWidth.map { CGFloat($0) }, widthUnbounded: unbounded
            ))
        }
        return AnyLayout(SduiLinearLayout(
            axis: .horizontal, spacing: row.spacing, crossAlignment: Alignment(horizontal: .leading, vertical: row.alignment.vertical),
            hugsCross: hugs, sharesEvenly: inner.fitAxes.contains(.horizontal), mainUnbounded: unbounded
        ))
    }

    /// 子を順に描く。子の View の型は再帰するので AnyView で包む。[axis] は子を並べる向き（`stack` は nil）。
    /// [hugsCross] は、並べ方の交わる向きの長さが決まっていないか（``parentHugsCross``）。[inRow] は並べ方が `row` か（``parentIsRow``）。
    /// `template` を繰り返す `row`・`column`・`stack`（仕様 13 節「並びの繰り返し」）では、子の代わりに `template` を [entries] の数だけ、項目の
    /// `item`・`index` を足して描く（描画の状態は項目のキーで引き継ぐ）。[skipsSpacers] なら `spacer` を描かない（折り返しの並び）。
    @ViewBuilder
    func children(
        axis: SduiAxis?, hugsCross: Bool = false, inRow: Bool = false, inStack: Bool = false, skipsSpacers: Bool = false, entries: [SduiListEntry] = [],
        inner: SduiRenderContext
    ) -> some View {
        if node.repeatsTemplate, let template = node.slots["template"] {
            if !(skipsSpacers && Self.isSpacer(template)) {
                ForEach(entries) { entry in
                    arranged(
                        template, location: "\(location).template", locals: locals.merging(entry.locals) { _, inner in inner },
                        itemKeys: itemKeys + [entry.key], axis: axis, hugsCross: hugsCross, inRow: inRow, inStack: inStack, inner: inner
                    )
                }
            }
        } else {
            ForEach(node.children.indices.filter { !(skipsSpacers && Self.isSpacer(node.children[$0])) }, id: \.self) { index in
                child(index, axis: axis, hugsCross: hugsCross, inRow: inRow, inStack: inStack, inner: inner)
            }
        }
    }

    private static func repeatedEntries(_ component: SduiComponent) -> [SduiListEntry] {
        switch component {
        case let .row(row): row.entries
        case let .column(column): column.entries
        case let .stack(stack): stack.entries
        default: []
        }
    }

    private static func isSpacer(_ node: SduiNode) -> Bool {
        sameText(node.type, "spacer")
    }

    /// 交わる向きをほかの子に合わせるか（親がそれを許す並べ方のときだけ。仕様 13 節）。
    private func followsCross(_ component: SduiComponent, style: SduiStyle) -> Bool {
        parentHugsCross && component.followsCrossAxis(style: style, parentAxis: parentAxis)
    }

    /// 中の並べ方に渡す ``followedAxes``。このノードがほかの子に合わせるなら、その向きも長さが決まっている。
    private func innerFollowedAxes(_ component: SduiComponent, style: SduiStyle) -> Set<SduiAxis> {
        guard followsCross(component, style: style), let parentAxis else { return followedAxes }
        return followedAxes.union([parentAxis == .horizontal ? .vertical : .horizontal])
    }

    /// このノードの並べ方の [axis] に上限が無いか（``SduiLinearLayout/mainUnbounded``）。
    private func isUnbounded(_ axis: SduiAxis, _ component: SduiComponent, style: SduiStyle) -> Bool {
        unscrolledAxes(style).contains(axis) && !innerFollowedAxes(component, style: style).contains(axis)
    }

    /// ``followsCross(_:style:)`` が、親か自分の大きさの式の値で変わりうるか。変わりうるなら、合わせない間も同じ形で包む。
    private func keepsCross(_ component: SduiComponent, style: SduiStyle, switches: SduiStyleSwitches) -> Bool {
        // 並べ方が替わると、合わせるかも替わる（``SduiRenderContext/parentRearranges``）。自分の枠を持たない `async` は包まない
        // （包むと、残りを分け合う印が親に届かない）。
        if context.parentRearranges { return node.type != "async" || style.ownsFrame }
        guard parentHugsCross || parentSwitchesCross else { return false }
        // 折り返す間の `row` は行の幅いっぱいを取るので、折り返すかで合わせるかも替わる。
        if case .row = component, rearrangesChildren(component, style: style) { return true }
        return !switches.isDisjoint(with: [.limits, .lengths, .aspectRatio])
            || (parentSwitchesCross && component.followsCrossAxis(style: style, parentAxis: parentAxis))
    }

    /// 交わる向きの長さが決まっているかが、自分の大きさの式の値で変わりうる並べ方か（`row` と、`row` の直接の子の `column`）。
    private var switchesCross: Bool {
        guard node.type == "row" || (node.type == "column" && parentIsRow) else { return false }
        return !SduiStyleSwitches(props: node.propsBinding, theme: context.theme)
            .isDisjoint(with: [node.type == "row" ? .height : .width, .aspectRatio])
    }

    /// [index] 番目の子を描く。
    /// 不変条件: [index] は `node.children` の添字（`children` の `indices` と、`children` から作った `SduiScrollSection` だけが渡す）。
    func child(_ index: Int, axis: SduiAxis?, hugsCross: Bool = false, inRow: Bool = false, inStack: Bool = false, inner: SduiRenderContext) -> some View {
        arranged(
            node.children[index], location: "\(location).children.\(index)", locals: locals, itemKeys: itemKeys,
            axis: axis, hugsCross: hugsCross, inRow: inRow, inStack: inStack, inner: inner
        )
    }

    /// 場所 [location] の子 [child] を、並べ方の中の 1 つとして描く。
    private func arranged(
        _ child: SduiNode, location: String, locals: [String: JsonValue], itemKeys: [String],
        axis: SduiAxis?, hugsCross: Bool, inRow: Bool, inStack: Bool = false, inner: SduiRenderContext
    ) -> some View {
        // 親だけが描き直したとき（子の visible・sticky が読む state が変わった）は、子を描き直さない（`Equatable` の `==`。仕様 2.2 節）。
        // EquatableView では包まない（包むと、描かない子も並びの 1 つになり、レイアウトの値も親に届かない）。
        return AnyView(SduiNodeView(
            node: child, location: location, locals: locals, itemKeys: itemKeys, context: inner,
            parentAxis: axis, parentHugsCross: hugsCross, parentSwitchesCross: axis != nil && switchesCross, parentIsRow: inRow, parentIsStack: inStack
        ))
        // 子ごとの長さ・速さで出入りさせる（周りの子は TransitionAnimation が最初の子の動きで動かす）。
        .modifier(ChildTransitionAnimation(child: child, scope: childScope(inner, locals: locals)))
    }

    /// 項目の無い `list`・`grid`・`pager` の `empty` が、親の並べる向き（[parentAxis]）に `fill` か（仕様 14.1 節）。
    /// 真なら、主軸の大きさの無い空の並びは残りを分け合う（`empty` を親の並びに直に置いたときと同じ大きさ）。
    /// `empty` の `visible`・`props` は子を描くときと同じ範囲で評価する（部品なら `args` を評価して差し替える）。
    /// `panel`（開閉によらず並べ方の外）・隠れた `empty` は場所を取らないので偽。報告は `empty` を描くときに出すので、ここでは出さない
    /// （Compose の `emptySlotFills` と同じ）。
    func emptySlotFills(_ component: SduiComponent, inner: SduiRenderContext) -> Bool {
        guard let parentAxis else { return false }
        let showsEmpty: Bool = {
            switch component {
            case let .list(list): return list.entries.isEmpty
            case let .grid(grid): return grid.entries.isEmpty
            case let .pager(pager): return pager.entries.isEmpty
            default: return false
            }
        }()
        guard showsEmpty, let empty = node.slots["empty"], !sameText(empty.type, "panel")
        else { return false }
        let scope = childScope(inner)
        guard empty.visible?.evaluate(in: scope, report: nil).isTruthy ?? true else { return false }
        let base = inner.refreshing(env: refreshEnv, state: refreshState, data: refreshData).scope
        let propsScope = empty.changesLocals ? base.adding(empty.innerLocals(base: base, locals: locals, report: nil)) : scope
        let props = empty.resolvedProps(in: propsScope, location: "", theme: inner.theme, report: nil)
        let style = SduiStyle.resolve(props, location: "", theme: inner.theme, report: nil)
        return (parentAxis == .horizontal ? style.width : style.height) == .fill
    }

    /// 子が式を評価するスコープ（子の SduiNodeView の body と同じ）。
    /// [locals] は子に見せる一時スコープ（書かなければこのノードのもの）。
    func childScope(_ inner: SduiRenderContext, locals: [String: JsonValue]? = nil) -> SduiScope {
        let locals = locals ?? self.locals
        let base = inner.refreshing(env: refreshEnv, state: refreshState, data: refreshData).scope
        return locals.isEmpty ? base : base.adding(locals)
    }

    /// このノードを区別する文字列（ノードの data の持ち主。仕様 11.1 節）。
    var owner: String { SduiDataScope.owner(location: location, itemKeys: itemKeys) }

    /// ノードの data のデータソースを作る（初めてのときだけ。取得前の値を最初の描画から見せる）。
    func prepareData() {
        guard !node.data.isEmpty else { return }
        context.model.data.prepareNode(
            owner: owner, sources: node.data, outer: context.dataScope, locals: locals, location: "\(location).data",
            currentLocals: context.currentLocals
        )
    }
}
#endif
