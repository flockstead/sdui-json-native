#if canImport(SwiftUI)
@_spi(Renderer) import SduiNativeCore
import SwiftUI

/// 数で決めた幅・高さの枠。どちらも無ければ包まない（並びの包みが 1 段増えるだけで、スクロール中の CPU が増える）。[keeps] なら、値が
/// 付いたり消えたりしても形を変えないよう、いつも包む。
struct FixedFrame: ViewModifier {
    let width: CGFloat?
    let height: CGFloat?
    let alignment: Alignment
    let keeps: Bool

    @ViewBuilder
    func body(content: Content) -> some View {
        if width != nil || height != nil || keeps {
            content.frame(width: width, height: height, alignment: alignment)
        } else {
            content
        }
    }
}

/// `fill` の向きに広げる枠（`fill` の無い向きは中身の長さ）。[keepsProposal] が真なら ``SduiFillFrame``、偽なら SwiftUI の `frame`（何も描かないノードを包まない）。
/// どちらの向きも `fill` でない並びは包まない（``FixedFrame`` と同じ）。
struct FillFrame: ViewModifier {
    let maxWidth: CGFloat?
    let maxHeight: CGFloat?
    let alignment: Alignment
    let keepsProposal: Bool
    let keeps: Bool

    @ViewBuilder
    func body(content: Content) -> some View {
        if maxWidth == nil, maxHeight == nil, !keeps {
            content
        } else if keepsProposal {
            SduiFillFrame(fillsWidth: maxWidth != nil, fillsHeight: maxHeight != nil, alignment: alignment) { content }
        } else {
            content.frame(maxWidth: maxWidth, maxHeight: maxHeight, alignment: alignment)
        }
    }
}

/// 幅・高さの下限と上限（仕様 12 節。Compose の `sduiLimits` と同じ）。親が渡す大きさより広げず、上限までの大きさを中へ提案する。
/// 中身が下限より小さければ [alignment] で置く。数の幅・高さには、読むときに当て終わっている。
struct SduiSizeLimits: ViewModifier {
    let enabled: Bool
    let style: SduiStyle
    let alignment: Alignment

    // 掛けないときは包まない（``SduiProposedCross`` と同じ理由）。
    @ViewBuilder
    func body(content: Content) -> some View {
        if enabled {
            Frame(
                width: Limit(min: style.minWidth, max: style.maxWidth), height: Limit(min: style.minHeight, max: style.maxHeight),
                alignment: alignment
            ) { content }
        } else {
            content
        }
    }

    /// 1 つの向きの下限と上限。
    private struct Limit {
        let min: CGFloat?
        let max: CGFloat?

        init(min: Double?, max: Double?) {
            self.min = min.map { CGFloat($0) }
            self.max = max.map { CGFloat($0) }
        }

        /// 中へ提案する長さ。
        func proposal(_ offered: CGFloat?) -> CGFloat? {
            guard let max else { return offered }
            return offered.map { Swift.min($0, max) } ?? max
        }

        /// 中身の長さ [length] を、下限（親が渡す長さ [offered] まで）と上限に収めた長さ。
        func length(_ length: CGFloat, offered: CGFloat?) -> CGFloat {
            let floor = Swift.min(min ?? 0, offered ?? .infinity)
            return Swift.max(Swift.min(length, max ?? .infinity), floor)
        }
    }

    private struct Frame: Layout {
        let width: Limit
        let height: Limit
        let alignment: Alignment

        func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
            guard let child = subviews.first else { return .zero }
            let size = child.sizeThatFits(inner(proposal))
            return CGSize(
                width: width.length(size.width, offered: proposal.width), height: height.length(size.height, offered: proposal.height)
            )
        }

        func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
            guard let child = subviews.first else { return }
            // 測ったときと同じ提案で置く（下限まで広げた枠を提案し直すと、fill の子が広がる）。
            let proposal = inner(proposal)
            let size = child.sizeThatFits(proposal)
            child.place(at: alignment.origin(of: size, in: bounds), anchor: .topLeading, proposal: proposal)
        }

        private func inner(_ proposal: ProposedViewSize) -> ProposedViewSize {
            ProposedViewSize(width: width.proposal(proposal.width), height: height.proposal(proposal.height))
        }
    }
}

/// [parentAxis] の向きに並べる親の交わる向き（横なら高さ、縦なら幅）を、親の提案ちょうどにする（提案が無い・無限のときは
/// 中身の長さ）。中身には同じ提案を渡し、左上に置く。`padding` の内側に掛けると padding が縮まないので、padding の外（枠の段）に
/// 掛ける（Compose の制約と同じく、中身は 0 まで縮む）。
struct SduiProposedCross: ViewModifier {
    let parentAxis: SduiAxis?
    let keeps: Bool

    // 掛けないときは包まない（自前の Layout で包むと、何も描かないノード（EmptyView）も枠を持って描かれてしまう）。
    // 大きさの指定が式で変わりうるなら、合わせない間も包んだままにして、提案をそのまま渡す（``SduiStyleSwitches``）。
    // 項目の有無で切り替わるときは、中身も描き直す。
    @ViewBuilder
    func body(content: Content) -> some View {
        if parentAxis != nil || keeps {
            Frame(parentAxis: parentAxis) { content }
        } else {
            content
        }
    }

    private struct Frame: Layout {
        let parentAxis: SduiAxis?

        func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
            guard let child = subviews.first else { return .zero }
            let size = child.sizeThatFits(proposal)
            guard let parentAxis else { return size }
            if parentAxis == .horizontal {
                guard let height = proposal.height, height.isFinite else { return size }
                return CGSize(width: size.width, height: max(0, height))
            }
            guard let width = proposal.width, width.isFinite else { return size }
            return CGSize(width: max(0, width), height: size.height)
        }

        func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
            // 交わる向きは外枠の長さ、並べる向きは親の提案のまま（測ったときと同じ）にする。
            var inner = proposal
            switch parentAxis {
            case .horizontal: inner = ProposedViewSize(width: proposal.width ?? bounds.width, height: bounds.height)
            case .vertical: inner = ProposedViewSize(width: bounds.width, height: proposal.height ?? bounds.height)
            case nil: break
            }
            subviews.first?.place(at: bounds.origin, anchor: .topLeading, proposal: inner)
        }
    }
}

struct AspectRatio: ViewModifier {
    let ratio: Double?
    /// 比の枠の中の置き場所（`sduiStyle` の `alignment` と同じ）。
    let alignment: Alignment
    let keeps: Bool

    func body(content: Content) -> some View {
        if ratio != nil || keeps {
            // 中身を伸び縮みする枠に入れてから比の枠に置き、文字などでも枠の大きさが比になるようにする（Compose と同じ）。
            // 枠の大きさはコアの `SduiAspectRatioFit` で決める（`aspectRatio(_:contentMode: .fit)` と同じ決め方で、比で決まる長さを
            // 長さの上限までに抑える）。
            AspectRatioFrame(ratio: ratio) {
                SduiFillFrame(fillsWidth: ratio != nil, fillsHeight: ratio != nil, alignment: alignment) { content }
            }
        } else {
            content
        }
    }
}

/// 比の枠（``AspectRatio``）。提案された幅・高さ（無い・無限は決まっていない）から、コアの `SduiAspectRatioFit` で大きさを決め、
/// 中身をその大きさちょうどで左上に置く。比が無い間は、提案をそのまま中身に渡して中身の大きさになる（包んでいないのと同じ）。
struct AspectRatioFrame: Layout {
    let ratio: Double?

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        guard let ratio else { return subviews.first?.sizeThatFits(proposal) ?? .zero }
        let size = SduiAspectRatioFit.size(ratio: ratio, width: proposal.width.map(Double.init), height: proposal.height.map(Double.init))
        return CGSize(width: size.width, height: size.height)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        for subview in subviews {
            subview.place(at: bounds.origin, anchor: .topLeading, proposal: ratio == nil ? proposal : ProposedViewSize(bounds.size))
        }
    }
}

/// 描く位置のずらし（仕様 12 節の `offset`）。並びの大きさは変えず、描く所・押せる所・読み上げの枠を動かす。ノードの押す操作・
/// 読み上げ・`animation` より外、出現の動き・枠を測る目印より内に掛ける（Compose と同じ順）。`.offset(x:)` は書字方向で左右を
/// 返さないので、右から左の画面では符号を返す（x の正は書き終わり側）。
struct SduiOffsetModifier: ViewModifier {
    let offset: SduiOffset?
    /// 値が無い間も形を変えない（``SduiStyleSwitches``）。
    let keeps: Bool
    @Environment(\.layoutDirection) private var layoutDirection

    @ViewBuilder
    func body(content: Content) -> some View {
        if offset != nil || keeps {
            let sign: CGFloat = layoutDirection == .rightToLeft ? -1 : 1
            content.offset(x: CGFloat(offset?.x ?? 0) * sign, y: CGFloat(offset?.y ?? 0))
        } else {
            content
        }
    }
}

/// 傾き（仕様 12 節の `rotation`）。並びの大きさは変えず、描いたもの・押せる所・読み上げの枠を、枠の真ん中を中心に時計回りに回す。
/// [keeps] なら、値が無い間も形を変えない（``SduiStyleSwitches``）。
struct SduiRotationModifier: ViewModifier {
    let rotation: Double?
    let keeps: Bool
    @Environment(\.layoutDirection) private var layoutDirection

    @ViewBuilder
    func body(content: Content) -> some View {
        // SwiftUI の `rotationEffect` は右から左の画面で逆に回るので、符号を戻す（仕様はいつも時計回り。Compose と同じ）。
        let sign: Double = layoutDirection == .rightToLeft ? -1 : 1
        if rotation != nil || keeps { content.rotationEffect(.degrees((rotation ?? 0) * sign)) } else { content }
    }
}

extension SduiEdgeInsets {
    var swiftUI: EdgeInsets {
        EdgeInsets(top: top, leading: start, bottom: bottom, trailing: end)
    }
}

extension SduiSize {
    var fixed: Double? {
        if case let .fixed(value) = self { return value }
        return nil
    }

    var isFill: Bool {
        if case .fill = self { return true }
        return false
    }
}
#endif
