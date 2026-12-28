#if canImport(SwiftUI)
import Foundation
@_spi(Renderer) import SduiNativeCore

/// カードの飛ばし方。飛ばし始めたら `true`。
typealias SduiSwiper = @MainActor (SduiSwipeDirection) -> Bool

/// 画面の中で `swipeCard`（仕様 14.4 節）が払える、重ねたカード（`swipeCards`）。出ている間 `id` で入る。
/// Kotlin の `SduiSwipeTargets` と同じ。
///
/// - 次の描画を待ってから払う（同じ列の前の `setState` で戻したカードも払えるように）。
/// - 飛ばし始めたら `handled`。カードが無い・残りが無い・飛ばしている途中なら `notHandled`（ランナーが報告して続ける）。
@MainActor
final class SduiSwipeTargets: SduiShownTargets<SduiSwiper> {
    /// 次の描画を待ってから、今出ている [target] のいちばん上のカードを [direction] へ飛ばす。
    func swipe(_ target: String, _ direction: SduiSwipeDirection) async -> SduiActionResult {
        await afterFrame { swipeNow(target, direction) }
    }

    /// 待たずに、今出ている [target] のいちばん上のカードを飛ばす。
    func swipeNow(_ target: String, _ direction: SduiSwipeDirection) -> SduiActionResult {
        guard let swipe = shown(target), swipe(direction) else { return .notHandled }
        return .handled()
    }
}
#endif
