#if canImport(SwiftUI)
@_spi(Renderer) import SduiNativeCore
import SwiftUI

extension View {
    /// 仕様 12 節の順番（外側から `opacity` → `shadow` → `border` → 角丸で切り抜き → `background` → 枠 → `padding` → 中身）で
    /// スタイルを掛ける。SwiftUI のモディファイアは後に書いたものが外側になるので、内側から順に書く。
    /// [containsAccessibility] が真なら、枠を読み上げの入れ物にする（``AccessibilityContainer``。真にするかは
    /// ``SduiAccessibilityContainer`` がノードの定義から決める）。
    /// [followsCross] があれば、その向きに並べる親の交わる向き（横なら高さ、縦なら幅）で、外枠（`padding` を含む）を親の提案
    /// ちょうどにする（交わる向きをほかの子に合わせる子。中身は 0 まで縮む。仕様 13 節）。
    /// [limits] が真なら、幅・高さの下限・上限の枠で包む（``SduiStyle/writesLimits(_:)``）。
    /// [switches] のキーは、値が無い間もビューの形を変えない（``SduiStyleSwitches``）。
    /// [keepsProposal] が真なら、`fill` の枠を ``SduiFillFrame`` で作る（`column`・`row`・`stack`・`firstFit`）。
    func sduiStyle(
        _ style: SduiStyle, alignment: Alignment = .topLeading, containsAccessibility: Bool = false, followsCross: SduiAxis? = nil, keepsCross: Bool = false,
        limits: Bool = false, switches: SduiStyleSwitches = [], keepsProposal: Bool = false
    ) -> some View {
        modifier(SduiStyleModifier(
            style: style, alignment: alignment, containsAccessibility: containsAccessibility, followsCross: followsCross, keepsCross: keepsCross, limits: limits,
            switches: switches, keepsProposal: keepsProposal
        ))
    }
}

/// 型の推論が重くならないよう、段ごとに値を作ってから掛ける。
private struct SduiStyleModifier: ViewModifier {
    let style: SduiStyle
    /// 枠（`width`・`height`）が中身より大きいときの中身の置き場所。並べるものは自分の揃えで置く（Compose の Column・Row・Box が
    /// 枠いっぱいの中で子を揃えるのと同じ）。それ以外は左上。
    let alignment: Alignment
    /// 枠を読み上げの入れ物にするか（``AccessibilityContainer``）。
    let containsAccessibility: Bool
    /// 外枠の交わる向きの長さを親の提案ちょうどにするときの、親の並べる向き（``SduiProposedCross``）。
    let followsCross: SduiAxis?
    /// [followsCross] が付いたり消えたりしうるか（形を変えない）。
    let keepsCross: Bool
    /// 幅・高さの下限・上限の枠で包むか。
    let limits: Bool
    /// 値が付いたり消えたりしうるキー（形を変えない）。
    let switches: SduiStyleSwitches
    /// 中身を、測ったときと同じ提案で置くか（``SduiFillFrame``）。ノードの種類で決まり、途中で変わらない。
    let keepsProposal: Bool
    /// 上のバーを隠した画面のルートか（背景を状態バーの帯まで広げる。``SwiftUI/EnvironmentValues/sduiExtendsBackgroundToTop``）。
    @Environment(\.sduiExtendsBackgroundToTop) private var extendsToTop
    @Environment(\.layoutDirection) private var layoutDirection

    func body(content: Content) -> some View {
        let insets: EdgeInsets = style.padding.map(\.swiftUI) ?? EdgeInsets()
        // 長さは 10000pt まで（コア）。@3x でも 30000px で、Compose のような制約の上限（32766px）には届かない。
        let width: CGFloat? = style.width?.fixed.map { CGFloat($0) }
        let height: CGFloat? = style.height?.fixed.map { CGFloat($0) }
        let maxWidth: CGFloat? = style.width?.isFill == true ? .infinity : nil
        let maxHeight: CGFloat? = style.height?.isFill == true ? .infinity : nil
        // 角は円弧（Compose の RoundedCornerShape と同じ形）。左右は書字方向に従う。
        let shape = SduiCornerShape(style.cornerRadii, rightToLeft: layoutDirection == .rightToLeft)
        let borderColor: Color = style.border?.color.swiftUI ?? .clear
        let borderWidth: CGFloat = CGFloat(style.border?.width ?? 0)
        let opacity: Double = style.opacity ?? 1
        // 色・グラデーションを安全領域の外まで広げる辺（`backgroundIgnoresSafeArea`。上のバーを隠した画面のルートは状態バーの
        // 帯まで。すりガラスは帯を塗らない）。
        let fillEdges: Edge.Set = style.extendedBackgroundEdges.edgeSet
            .union(extendsToTop && style.extendsToStatusBar ? .top : [])

        // 枠の中の置き場所は、SwiftUI の既定（中央）に頼らず決める（左上か、並べるものの揃え。Compose と同じ）。
        // 子の背景は広げない。
        let padded = content.environment(\.sduiExtendsBackgroundToTop, false).padding(insets)
            .modifier(AspectRatio(ratio: style.aspectRatio, alignment: alignment, keeps: switches.contains(.aspectRatio)))
        let keepsLengths = !keepsProposal || !switches.isDisjoint(with: .lengths)
        let framed = padded
            .modifier(FixedFrame(width: width, height: height, alignment: alignment, keeps: keepsLengths))
            .modifier(FillFrame(maxWidth: maxWidth, maxHeight: maxHeight, alignment: alignment, keepsProposal: keepsProposal, keeps: keepsLengths))
            .modifier(SduiSizeLimits(enabled: limits, style: style, alignment: alignment))
            .modifier(SduiProposedCross(parentAxis: followsCross, keeps: keepsCross))
        let filled = framed
            .background(BackgroundFill(color: style.background, gradient: style.backgroundGradient).modifier(BackgroundIgnoresSafeArea(edges: fillEdges)))
            .modifier(Blur(blur: style.blur, keeps: switches.contains(.blur)))
            .modifier(MaterialBackground(material: style.material, edges: style.extendedBackgroundEdges.edgeSet, keeps: switches.contains(.material)))
            .modifier(AccessibilityContainer(enabled: containsAccessibility))
        // ぼかしは枠の外にはみ出させない（Compose と同じ）。角丸が無くても枠で切る。
        return filled
            .modifier(Clip(
                shape: shape, enabled: style.cornerRadii != nil || style.blur != nil, keeps: !switches.isDisjoint(with: [.corners, .blur])
            ))
            .modifier(Border(shape: shape, color: borderColor, width: borderWidth, enabled: style.border != nil || switches.contains(.border)))
            .modifier(BoxShadow(shadow: style.shadow, shape: shape, keeps: switches.contains(.shadow)))
            .opacity(opacity)
            .modifier(IgnoresSafeArea(edges: style.ignoresSafeArea, keeps: switches.contains(.safeArea)))
    }
}

extension SduiColor {
    /// sRGB の色。
    var swiftUI: Color {
        Color(
            .sRGB,
            red: Double(red) / 255,
            green: Double(green) / 255,
            blue: Double(blue) / 255,
            opacity: Double(alpha) / 255
        )
    }
}
#endif
