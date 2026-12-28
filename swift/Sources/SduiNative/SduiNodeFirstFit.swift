#if canImport(SwiftUI)
@_spi(Renderer) import SduiNativeCore
import SwiftUI

/// `firstFit`（仕様 13 節）を描く。
extension SduiNodeView {
    /// 出ている子（`visible`）を候補にし、前から順に中身の大きさのまま入る最初の 1 つを描く。どれも入らなければ最後の候補。
    /// 描かなかった候補は出ない（`onAppear`・`data` の取得・読み上げは走らない）。
    @ViewBuilder
    func firstFitContent(_ fit: SduiComponent.FirstFit, style: SduiStyle, inner: SduiRenderContext) -> some View {
        let scope = childScope(inner)
        let shown = node.children.indices.filter { node.children[$0].visible?.evaluate(in: scope, report: context.report).isTruthy ?? true }
        let tooDeep = inner.fitDepth > SduiComponent.FirstFit.maxDepth
        // 外側の scroll の中などで上限が無ければ、いつも最初の候補を描くので測らない。
        let unlimited = unscrolledAxes(style).contains(fit.axis)
        let capped = !unscrolledAxes(style).contains(.horizontal)
        let _ = tooDeep ? context.report?(SduiIssue(.invalidNode, at: location, SduiComponent.FirstFit.tooDeep)) : nil
        if let last = shown.last, let first = shown.first {
            if tooDeep {
                fitCandidate(last, fit: fit, inner: inner, capped: capped)
            } else if unlimited {
                fitCandidate(first, fit: fit, inner: inner, capped: capped)
            } else {
                ViewThatFits(in: fit.axis == .horizontal ? .horizontal : .vertical) {
                    ForEach(shown, id: \.self) { index in
                        // 最後の候補は、入らなくても描くので測らない（中の scroll は、いつもどおり見える所から組む）。
                        fitCandidate(index, fit: fit, inner: index == last ? inner : inner.measuring(fit.axis), capped: capped)
                    }
                }
            }
        } else {
            // 描くものが無くても、枠は大きさ 0 で残す（Compose と同じ）。
            Color.clear.frame(width: 0, height: 0)
        }
    }

    /// 候補 1 つ。測る向きと交わる向きに並べる column / row に 1 つだけ置いたのと同じに描く（横の scroll は中身の高さになる）。
    /// 何も描かない候補（項目の無い list など）も大きさ 0 の候補に数えるよう、いつも 1 つの View にする（Compose と同じ）。
    private func fitCandidate(_ index: Int, fit: SduiComponent.FirstFit, inner: SduiRenderContext, capped: Bool) -> some View {
        var candidate = inner
        // 縦の firstFit の候補は、使ってよい幅までの中身の幅にする（Compose と同じ）。上限の無い所（横の scroll の中）では中身の幅のまま。
        candidate.capsScrollWidth = fit.axis == .vertical && capped
        return SduiFillFrame(fillsWidth: false, fillsHeight: false, alignment: .topLeading) {
            child(index, axis: fit.axis == .horizontal ? .vertical : .horizontal, inner: candidate)
        }
    }
}

/// 縦の `firstFit` の候補の縦の `scroll` の幅：中身の幅を、使ってよい幅（と `limit`）で止める。中身が幅いっぱいに広がるなら、使ってよい幅。
///
/// `ScrollView` は、使ってよい幅を渡すといつもその幅になるので、幅を決めずに測った中身の幅を使う。その測りでは `width: fill`・`spacer`・
/// 区切り線の幅は 0 に、長い文字は 1 行になるので、中身を ``SduiProbedWidth`` で包み、とても広い幅を渡したときの幅を返させる。
struct SduiCappedWidth: Layout {
    let limit: CGFloat?

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        subviews.first?.sizeThatFits(inner(proposal, subviews)) ?? .zero
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        subviews.first?.place(at: bounds.origin, anchor: .topLeading, proposal: inner(proposal, subviews))
    }

    private func inner(_ proposal: ProposedViewSize, _ subviews: Subviews) -> ProposedViewSize {
        let content = subviews.first?.sizeThatFits(ProposedViewSize(width: nil, height: proposal.height)).width ?? 0
        let cap = min(limit ?? .infinity, proposal.width ?? .infinity)
        // 中身の大きさを聞かれているだけ（幅の提案が無い）で、中身が広がるなら、中身から決まる幅は無い。
        let width = proposal.width == nil && content >= SduiProbedWidth.wide ? (limit ?? 0) : min(content, cap)
        return ProposedViewSize(width: width, height: proposal.height)
    }
}

/// 幅の提案が無いときに、とても広い幅を渡したときの大きさを返す（広がる中身は ``wide``、広がらない中身はその幅）。ほかの提案はそのまま渡す。
struct SduiProbedWidth: Layout {
    /// 画面より十分に広い幅。
    static let wide: CGFloat = 10_000

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        subviews.first?.sizeThatFits(ProposedViewSize(width: proposal.width ?? Self.wide, height: proposal.height)) ?? .zero
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        subviews.first?.place(at: bounds.origin, anchor: .topLeading, proposal: ProposedViewSize(width: proposal.width ?? bounds.width, height: proposal.height))
    }
}

/// ``SduiCappedWidth`` の中の `scroll` の中身を ``SduiProbedWidth`` で包む（ほかの `scroll` は包まず、描き方を変えない）。
struct SduiProbedWidthModifier: ViewModifier {
    let enabled: Bool

    @ViewBuilder
    func body(content: Content) -> some View {
        if enabled { SduiProbedWidth { content } } else { content }
    }
}

extension SduiRenderContext {
    /// [component] の子孫に渡す文脈。``fitAxes`` から、中身を上限なしで並べる向きを外す（同じ向きに動く `scroll`・`list`・`grid`・`marquee`）。
    /// `firstFit` の中では、重なりの数を 1 つ増やす。
    func fitting(inside component: SduiComponent) -> SduiRenderContext {
        var copy = self
        copy.capsScrollWidth = false
        switch component {
        case .firstFit: copy.fitDepth += 1
        case let .scroll(scroll): copy.fitAxes.remove(scroll.axis)
        case let .list(list): copy.fitAxes.remove(list.axis)
        case .grid: copy.fitAxes.remove(.vertical)
        case .marquee: copy.fitAxes.remove(.horizontal)
        default: break
        }
        return copy
    }

    /// `axis` の向きに入るかを測る候補に渡す文脈。
    func measuring(_ axis: SduiAxis) -> SduiRenderContext {
        var copy = self
        copy.fitAxes.insert(axis)
        return copy
    }
}
#endif
