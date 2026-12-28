#if canImport(SwiftUI)
@_spi(Renderer) import SduiNativeCore
import SwiftUI

/// 背景（仕様 12 節）。色かグラデーション。グラデーションの `start` / `end` は画面の向きで左右を決める。
struct BackgroundFill: View {
    let color: SduiColor?
    let gradient: SduiGradient?
    @Environment(\.layoutDirection) private var layoutDirection

    var body: some View {
        if let gradient {
            Rectangle().fill(gradient.swiftUI(rightToLeft: layoutDirection == .rightToLeft))
        } else {
            color.map(\.swiftUI) ?? Color.clear
        }
    }
}

/// 塗り（色・グラデーション）を安全領域の外まで広げる（仕様 12 節の `backgroundIgnoresSafeArea` と、上のバーを隠した画面の
/// ルートの状態バーの帯。仕様 1.4 節）。塗りの形ごと広げるので、グラデーションは広げた範囲全体を 1 つの範囲として塗る。
/// ノードが画面の端（安全領域の線）に接していなければ広がらない。
struct BackgroundIgnoresSafeArea: ViewModifier {
    let edges: Edge.Set

    @ViewBuilder
    func body(content: Content) -> some View {
        if edges.isEmpty {
            content
        } else {
            content.ignoresSafeArea(.container, edges: edges)
        }
    }
}

/// 背景と中身を枠の中でぼかす（仕様 12 節の `blur`）。ぼかしの標準偏差は `blur ÷ 2`（影と同じ）。
struct Blur: ViewModifier {
    let blur: Double?
    let keeps: Bool

    func body(content: Content) -> some View {
        let radius = CGFloat((blur ?? 0) / 2)
        if radius > 0 || keeps {
            // opaque: false で端を透明にぼかす。はみ出しは外側の Clip が切る。
            content.blur(radius: radius, opaque: false)
        } else {
            content
        }
    }
}

/// 背景の下に敷くすりガラス（仕様 12 節の `material`）。
struct MaterialBackground: ViewModifier {
    let material: SduiMaterial?
    /// 安全領域の外まで広げる辺（`backgroundIgnoresSafeArea`）。
    var edges: Edge.Set = []
    let keeps: Bool

    func body(content: Content) -> some View {
        if material != nil || keeps { content.background(fill, ignoresSafeAreaEdges: edges) } else { content }
    }

    private var fill: AnyShapeStyle {
        switch material {
        case .ultraThin: AnyShapeStyle(.ultraThinMaterial)
        case .thin: AnyShapeStyle(.thinMaterial)
        case .regular: AnyShapeStyle(.regularMaterial)
        case .thick: AnyShapeStyle(.thickMaterial)
        case nil: AnyShapeStyle(Color.clear)
        }
    }
}

/// 安全領域を無視して広げる（仕様 12 節の `ignoresSafeArea`）。いちばん外に掛ける（背景も一緒に広げる）。
/// キーボードの分は無視しない（入力欄がキーボードに隠れないように。`.container` だけ）。
struct IgnoresSafeArea: ViewModifier {
    let edges: SduiSafeAreaEdges?
    /// 値が無い間も形を変えない（``SduiStyleSwitches``。下の [keeps] も同じ）。
    let keeps: Bool

    @ViewBuilder
    func body(content: Content) -> some View {
        if edges != nil || keeps { content.ignoresSafeArea(.container, edges: edges.edgeSet) } else { content }
    }
}

extension SduiGradient {
    /// グラデーション（仕様 12 節）。線形は `from` から `to` へ、放射状は塗る枠と同じ縦横比の楕円（`EllipticalGradient`。半径は
    /// 枠の幅・高さ × `radius`）。`start` / `end` と放射状の中心の横の位置は、画面の向きで左右を決める。
    func swiftUI(rightToLeft: Bool) -> AnyShapeStyle {
        let stops = stops.map { Gradient.Stop(color: $0.color.swiftUI, location: CGFloat($0.location)) }
        if let radial {
            let center = radial.center(rightToLeft: rightToLeft)
            return AnyShapeStyle(EllipticalGradient(
                stops: stops,
                center: UnitPoint(x: CGFloat(center.x), y: CGFloat(center.y)),
                startRadiusFraction: 0,
                endRadiusFraction: CGFloat(radial.radius)
            ))
        }
        return AnyShapeStyle(LinearGradient(
            stops: stops,
            startPoint: from.unitPoint(rightToLeft: rightToLeft),
            endPoint: to.unitPoint(rightToLeft: rightToLeft)
        ))
    }
}

extension SduiStackAlignment {
    /// 枠の中の点。計算はコア（`point(rightToLeft:)`。共有の表で確かめる）。
    func unitPoint(rightToLeft: Bool) -> UnitPoint {
        let p = point(rightToLeft: rightToLeft)
        return UnitPoint(x: CGFloat(p.x), y: CGFloat(p.y))
    }
}

extension SduiStyle {
    /// 上のバーを隠した画面のルートとして、背景を状態バーの帯まで広げるか（仕様 1.4 節。Kotlin の `extendsToStatusBar` と同じ）。
    /// `ignoresSafeArea: top` なら枠ごと広がっているので広げない。角丸・`blur`・`opacity` は枠で切る・層に描くので塗らない。
    var extendsToStatusBar: Bool {
        ignoresSafeArea != .top && ignoresSafeArea != .all && cornerRadii == nil && blur == nil && opacity == nil
    }
}

extension Optional where Wrapped == SduiSafeAreaEdges {
    /// SwiftUI の辺の集まり（`nil` は空）。
    var edgeSet: Edge.Set {
        switch self {
        case .top?: .top
        case .bottom?: .bottom
        case .all?: .vertical
        case nil: []
        }
    }
}
#endif
