#if canImport(SwiftUI)
import SwiftUI
#if os(iOS) || os(tvOS) || os(visionOS)
import UIKit
#elseif os(macOS)
import AppKit
#endif

/// 動き続けるもの（`skeleton` の明滅・`marquee`・`confetti`）を、見本の画面のスクショのテストで止める印。
enum SduiMotion {
    /// 環境変数 `SDUI_PAUSE_ANIMATIONS=1`（`scripts/ci-ios-screenshots.sh` が渡す）。時刻で決まる動きは、止めないと撮る瞬間ごとに
    /// 絵が変わり、比べが揺れる（#299 の続き）。公開の API ではなく、アプリの利用者の見た目は変えない（止めたときは「視差効果を減らす」と同じ。`confetti` だけは舞い上がった一コマで止める）。
    static let pausedForScreenshots = ProcessInfo.processInfo.environment["SDUI_PAUSE_ANIMATIONS"] == "1"

    /// テストが「視差効果を減らす」の代わりに入れる値（`nil` なら端末の設定）。
    @MainActor static var reducedForTests: Bool?

    /// 端末の「視差効果を減らす」。ビューの外（`scrollTo` など）でも読む。
    @MainActor static var reduced: Bool {
        if let reducedForTests { return reducedForTests }
        #if os(iOS) || os(tvOS) || os(visionOS)
        return UIAccessibility.isReduceMotionEnabled
        #elseif os(macOS)
        return NSWorkspace.shared.accessibilityDisplayShouldReduceMotion
        #else
        return false
        #endif
    }

    /// 「視差効果を減らす」なら動かさずに切り替える（仕様 12 節。Compose は OS が同じように止める）。
    @MainActor static func unlessReduced(_ animation: Animation?) -> Animation? {
        reduced ? nil : animation
    }
}
#endif
