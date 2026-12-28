#if canImport(SwiftUI)
import SwiftUI

/// 指の横の動きの受け取り方。位置は付けた view の座標。
struct SduiHorizontalPanHandlers {
    /// 動いた（始めた位置・今の位置）。
    let changed: (_ start: CGPoint, _ location: CGPoint) -> Void
    /// 離した（始めた位置・今の位置・横の速さ。速さは pt 毎秒、右が正）。
    let ended: (_ start: CGPoint, _ location: CGPoint, _ velocity: Double) -> Void
    let cancelled: () -> Void
}

extension View {
    /// 横に動き始めた指だけを受け取る。iOS 18 以降は UIKit のパンで、縦に動き始めた指はスクロールに渡す（SwiftUI の `DragGesture` は、
    /// 縦の指でも始まって親のスクロールを止める）。それより前と macOS は `fallback` を付ける。
    /// `alongside` なら、親のスクロール・めくりも一緒に動かす。
    @ViewBuilder
    func sduiHorizontalPan(
        isEnabled: Bool = true, alongside: Bool = false, _ handlers: SduiHorizontalPanHandlers, @ViewBuilder fallback: (Self) -> some View
    ) -> some View {
        #if os(iOS) && compiler(>=6.0)
        if #available(iOS 18.0, *), !SduiOldOS.forced {
            gesture(SduiHorizontalPan(isEnabled: isEnabled, alongside: alongside, handlers: handlers))
        } else {
            fallback(self)
        }
        #else
        fallback(self)
        #endif
    }
}

#if os(iOS) && compiler(>=6.0)
/// 横に動き始めたときだけ始まるパン（iOS の行の払う操作と同じ分け方）。
@available(iOS 18.0, *)
private struct SduiHorizontalPan: UIGestureRecognizerRepresentable {
    let isEnabled: Bool
    let alongside: Bool
    let handlers: SduiHorizontalPanHandlers

    func makeCoordinator(converter: CoordinateSpaceConverter) -> Delegate { Delegate() }

    func makeUIGestureRecognizer(context: Context) -> UIPanGestureRecognizer {
        let pan = UIPanGestureRecognizer()
        pan.delegate = context.coordinator
        // 2 本目の指で位置が真ん中へ飛ばないようにする。
        pan.maximumNumberOfTouches = 1
        update(pan, context.coordinator)
        return pan
    }

    func updateUIGestureRecognizer(_ recognizer: UIPanGestureRecognizer, context: Context) {
        update(recognizer, context.coordinator)
    }

    private func update(_ pan: UIPanGestureRecognizer, _ delegate: Delegate) {
        delegate.alongside = alongside
        if pan.isEnabled != isEnabled { pan.isEnabled = isEnabled }
    }

    func handleUIGestureRecognizerAction(_ recognizer: UIPanGestureRecognizer, context: Context) {
        let location = context.converter.localLocation
        switch recognizer.state {
        case .began, .changed:
            if recognizer.state == .began {
                let moved = recognizer.translation(in: recognizer.view)
                context.coordinator.start = CGPoint(x: location.x - moved.x, y: location.y - moved.y)
            }
            handlers.changed(context.coordinator.start, location)
        case .ended:
            handlers.ended(context.coordinator.start, location, Double(recognizer.velocity(in: recognizer.view).x))
        case .cancelled, .failed:
            handlers.cancelled()
        default:
            break
        }
    }

    @MainActor
    final class Delegate: NSObject, UIGestureRecognizerDelegate {
        var alongside = false
        var start = CGPoint.zero

        func gestureRecognizerShouldBegin(_ recognizer: UIGestureRecognizer) -> Bool {
            guard let pan = recognizer as? UIPanGestureRecognizer else { return true }
            let v = pan.velocity(in: pan.view)
            return abs(v.x) > abs(v.y)
        }

        func gestureRecognizer(_: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith _: UIGestureRecognizer) -> Bool { alongside }
    }
}
#endif
#endif
