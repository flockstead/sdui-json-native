#if canImport(SwiftUI)
@_spi(Renderer) import SduiNativeCore
import SwiftUI

/// `stack` のすぐ中の子が、自分で決めた置き場所（`stackAlignment`。仕様 12 節）。書いていなければ `nil`（`stack` の揃え）。
struct SduiStackPlaceKey: LayoutValueKey {
    static let defaultValue: Place? = nil

    /// 名前か、割合（`{x, y}`）か。
    enum Place: Equatable {
        case named(SduiStackAlignment)
        case point(SduiStackPoint)
    }
}

/// `stack` のすぐ中の子にだけ ``SduiStackPlaceKey`` を付ける。ほかの子には掛けない（枠を持たない `async` の中身の値は、外側の `async` が
/// 付けた値に勝つので、付けると `async` の置き場所が消える）。
struct SduiStackPlace: ViewModifier {
    let inStack: Bool
    let place: SduiStackPlaceKey.Place?

    init(inStack: Bool, style: SduiStyle) {
        self.inStack = inStack
        place = style.stackPoint.map { .point($0) } ?? style.stackAlignment.map { .named($0) }
    }

    @ViewBuilder
    func body(content: Content) -> some View {
        if inStack { content.layoutValue(key: SduiStackPlaceKey.self, value: place) } else { content }
    }
}

/// 子ごとに置き場所の違う `stack`（仕様 13 節）。大きさの決め方は `ZStack` を ``SduiContainerFrame`` に入れたものと同じで、
/// 子を 1 つずつ、`stackAlignment`（無ければ [alignment]）で自分の枠の中に置く。Compose の `Box` と `Modifier.align` に当たる。
///
/// `ZStack` は子の揃えの合うところまで縮んだ枠を返し、余った所は外側の枠が 1 つの揃えで決めるので、子ごとに別の角へ置けない。
/// そこで、大きさの決まっている向き（[fillsWidth]・[fillsHeight]）は渡された大きさいっぱいになり、下限（[minWidth]・[minHeight]）も
/// ここで当てる。
struct SduiStackLayout: Layout {
    let alignment: SduiStackAlignment
    let parentAxis: SduiAxis?
    let fillsWidth: Bool
    let fillsHeight: Bool
    /// `stack` の大きさの下限から余白を引いた長さ（無ければ 0）。
    let minWidth: CGFloat
    let minHeight: CGFloat

    init(alignment: SduiStackAlignment, style: SduiStyle, parentAxis: SduiAxis?, followsCross: Bool) {
        self.alignment = alignment
        self.parentAxis = parentAxis
        fillsWidth = style.width != nil || style.aspectRatio != nil || (followsCross && parentAxis == .vertical)
        fillsHeight = style.height != nil || style.aspectRatio != nil || (followsCross && parentAxis == .horizontal)
        minWidth = max(0, CGFloat(style.minWidth ?? 0) - CGFloat((style.padding?.start ?? 0) + (style.padding?.end ?? 0)))
        minHeight = max(0, CGFloat(style.minHeight ?? 0) - CGFloat((style.padding?.top ?? 0) + (style.padding?.bottom ?? 0)))
    }

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let sizes = subviews.map { $0.sizeThatFits(proposal) }
        return CGSize(
            width: Self.length(
                sizes.map(\.width).max() ?? 0, offered: proposal.width, fills: fillsWidth, floor: minWidth, fits: parentAxis != .horizontal
            ),
            height: Self.length(
                sizes.map(\.height).max() ?? 0, offered: proposal.height, fills: fillsHeight, floor: minHeight, fits: parentAxis != .vertical
            )
        )
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        for subview in subviews {
            // 測ったときと同じ提案で並べる（``SduiContainerFrame`` と同じ）。
            let size = subview.sizeThatFits(proposal)
            let own = subview[SduiStackPlaceKey.self]
            if case let .point(point) = own {
                // 子の真ん中を割合の所に置く。x は書字方向によらず左から（右から左の画面では、SwiftUI が並べた場所を左右に返す）。
                let across = subviews.layoutDirection == .rightToLeft ? 1 - point.x : point.x
                let center = CGPoint(x: bounds.minX + bounds.width * across, y: bounds.minY + bounds.height * point.y)
                subview.place(at: CGPoint(x: center.x - size.width / 2, y: center.y - size.height / 2), anchor: .topLeading, proposal: proposal)
                continue
            }
            var named = alignment
            if case let .named(it) = own { named = it }
            let place = named.alignment
            subview.place(at: place.origin(of: size, in: bounds), anchor: .topLeading, proposal: proposal)
        }
    }

    /// 1 つの向きの長さ。[content] はいちばん大きい子の長さ、[offered] は渡された長さ。
    static func length(_ content: CGFloat, offered: CGFloat?, fills: Bool, floor: CGFloat, fits: Bool) -> CGFloat {
        if fills, let offered, offered.isFinite, offered > 0 { return offered }
        return max(fits ? SduiContainerFrame.fit(content, in: offered) : content, min(floor, offered ?? .infinity))
    }
}

extension SduiNode {
    /// すぐ中の子が `stackAlignment` を持ちうるか。式の値では決めず、書いた JSON とテーマから見る（値で並べ方を替えると中身が作り直される。
    /// Compose と同じ）。部品を使う子は、パースで展開した部品の `body` の props を持つので、同じ見方で足りる。
    func mayPlaceChildren(theme: SduiTheme?) -> Bool {
        let styled = theme?.styles.values.contains { $0["stackAlignment"] != nil } ?? false
        let placed = repeatsTemplate ? [slots["template"]].compactMap { $0 } : children
        return placed.contains { child in
            let props = child.props.objectValue ?? [:]
            return props["stackAlignment"] != nil || (styled && (props["style"] != nil || theme?.defaults[child.type]?.isEmpty == false))
        }
    }
}
#endif
