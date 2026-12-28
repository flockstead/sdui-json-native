#if canImport(SwiftUI)
@_spi(Renderer) import SduiNativeCore
import SwiftUI

/// 角丸か `blur` を指定したときだけ切り抜く（どちらも無ければ、枠をはみ出す中身も切らない）。
struct Clip: ViewModifier {
    let shape: SduiCornerShape
    let enabled: Bool
    let keeps: Bool

    func body(content: Content) -> some View {
        if keeps {
            content.clipShape(SduiClipShape(shape: shape, enabled: enabled))
        } else if enabled {
            content.clipShape(shape)
        } else {
            content
        }
    }
}

/// 枠線は枠の内側に描く（Compose の border と同じ）。
struct Border: ViewModifier {
    let shape: SduiCornerShape
    let color: Color
    let width: CGFloat
    let enabled: Bool

    func body(content: Content) -> some View {
        if enabled {
            content.overlay(shape.strokeBorder(color, lineWidth: width))
        } else {
            content
        }
    }
}

/// 枠の外側に落とす影（仕様 12 節）。CSS の `box-shadow` と同じく、角丸の枠の形の影を枠の外側にだけ描く
/// （背景が半透明でも、枠の内側には影を描かない。中身の形には沿わない）。Compose と同じ形にするため。
struct BoxShadow: ViewModifier {
    let shadow: SduiShadow?
    let shape: SduiCornerShape
    let keeps: Bool
    @Environment(\.layoutDirection) private var layoutDirection

    func body(content: Content) -> some View {
        if shadow != nil || keeps {
            content.background {
                if let shadow { ShadowLayer(shadow: shadow, shape: shape, rightToLeft: layoutDirection == .rightToLeft) }
            }
        } else {
            content
        }
    }
}

private struct ShadowLayer: View {
    let shadow: SduiShadow
    /// 枠の形（角丸の向きは書字方向に合わせてある）。
    let shape: SduiCornerShape
    let rightToLeft: Bool

    var body: some View {
        // x の正は書き終わり側（仕様 12 節）。右から左の画面では左へずらす。
        let x = CGFloat(rightToLeft ? -shadow.x : shadow.x)
        let y = CGFloat(shadow.y)
        // ぼかしの標準偏差は blur の半分（Figma・CSS と同じ）。SwiftUI の radius は標準偏差に当たる。
        let sigma = CGFloat(shadow.blur / 2)
        // 影が届く所（標準偏差の 3 倍とずらしの向き）まで辺ごとに広げた覆いから、枠の形をくり抜いて、外側だけを見せる。
        let spread = sigma * 3 + 1
        // EdgeInsets の leading / trailing は画面の向きに従うので、向きを反転する前の x で決める。
        let along = CGFloat(shadow.x)
        let reach = EdgeInsets(
            top: -(spread + max(0, -y)), leading: -(spread + max(0, -along)),
            bottom: -(spread + max(0, y)), trailing: -(spread + max(0, along))
        )
        // 影を落とす図形そのものは覆いの外の遠く（上）に置き、影だけを元の所へ戻す。図形を枠と同じ所に描くと、角丸の縁の
        // アンチエイリアスの画素に図形の黒がくり抜ききれずに残るため（Compose は図形を描かずに影だけを残す）。
        // 縦で離すのは、横のずらしが画面の向きで反転するかどうかに左右されないため。離す量は、図形が覆いの上端より
        // 上に出きる最小にする（大きく離すと、画面外に作る絵が大きくなる）。
        GeometryReader { proxy in
            let far = proxy.size.height + spread + abs(y) + 1
            shape
                .fill(Color.black)
                .offset(y: -far)
                .shadow(color: shadow.color.swiftUI, radius: sigma, x: x, y: y + far)
                .mask(
                    Rectangle()
                        .padding(reach)
                        .overlay(shape.blendMode(.destinationOut))
                        .compositingGroup()
                )
        }
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }
}
#endif
