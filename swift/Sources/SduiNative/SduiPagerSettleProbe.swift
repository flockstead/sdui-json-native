#if os(iOS) || os(tvOS) || os(visionOS)
import SwiftUI
import UIKit

/// 選んだページの後ろに敷く、見えない `UIView`。払って動いている途中に項目の数が替わると、`TabView` はページの途中で止まることが
/// ある（素の SwiftUI でも同じ）。動きが止まるのを待ち、ずれていれば選んだページまで動かして、`done` を呼ぶ。
struct SduiPagerSettleProbe: UIViewRepresentable {
    let done: @MainActor () -> Void

    func makeUIView(context _: Context) -> SduiPagerSettleView {
        let view = SduiPagerSettleView()
        view.isUserInteractionEnabled = false
        view.done = done
        return view
    }

    func updateUIView(_: SduiPagerSettleView, context _: Context) {}
}

final class SduiPagerSettleView: UIView {
    var done: (@MainActor () -> Void)?
    private var task: Task<Void, Never>?

    override func didMoveToWindow() {
        super.didMoveToWindow()
        task?.cancel()
        guard window != nil else { return }
        task = Task { [weak self] in
            var last: CGFloat?
            while !Task.isCancelled {
                guard let self, let pages = self.pages else { return }
                let x = pages.contentOffset.x
                // 指が触れている間と、前に見た時から動いた間は待つ。
                if !pages.isTracking, x == last {
                    // ページは枠の幅ごとに並ぶ（中身は安全領域の分だけ内側に寄ることがあるので、真ん中で見る）。
                    let width = max(pages.bounds.width, 1)
                    let page = (self.convert(self.bounds, to: pages).midX / width).rounded(.down) * width
                    if abs(x - page) < 0.1 { break }
                    pages.setContentOffset(CGPoint(x: page, y: pages.contentOffset.y), animated: true)
                }
                last = x
                try? await Task.sleep(nanoseconds: 100_000_000)
            }
            if !Task.isCancelled { self?.done?() }
        }
    }

    /// 外側の、ページを並べた `UIScrollView`。
    private var pages: UIScrollView? {
        var view = superview
        while let current = view {
            if let scroll = current as? UIScrollView, scroll.isPagingEnabled { return scroll }
            view = current.superview
        }
        return nil
    }
}
#endif
