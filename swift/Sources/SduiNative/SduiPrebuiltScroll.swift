#if canImport(SwiftUI)
@_spi(Renderer) import SduiNativeCore
import Foundation
import SwiftUI

/// 貼り付く子の無い、自分でスクロールする縦の `scroll` の中身（仕様 13 節）。
///
/// `LazyVStack` は子が見える範囲に入ったコマで子を組み立てる。重い子（部品が数百ある区切り）だと、そのコマが 100 ms を超えて
/// スクロールが引っかかる。ここでは子を上から順に組み、組んだ子は持ち続ける：
///
/// - 見えている範囲の下端から [Self.needScreens] 画面分までは、すぐ組む（`LazyVStack` と同じく、そのコマで組む）。
/// - スクロールが止まっている間（中身が [Self.idleSeconds] 動いていない）は、1 コマに 1 つずつ、下端から [Self.aheadScreens] 画面分まで
///   前もって組む。重いコマを、指で動かしていない間に済ませる。
/// - 組んでいない子は並びに置かない（高さ 0）。下へ組み足すだけなので、見えている子の位置は動かない。
///
/// 組むことと見えることは分ける：前もって組んだ子は、見える範囲に入るまで ``SduiRowVisibility`` を偽にし、
/// 中のノードの `onAppear`・`onDisappear`・`data` の取得・`endReached` はそれに従う（`LazyVStack` のときと同じ時機に出す）。
struct SduiPrebuiltScrollContent<Row: View>: View {
    let owner: String
    let count: Int
    let alignment: SduiAlignment
    /// 組み足しの状態を `scrollTo` と分け合う箱（`scrollTo` は行き先の子まで先に組ませる）。
    let stops: SduiStickyStops
    /// 子の添字から、`scrollTo` の印を付けた子を描く。
    let row: (Int) -> Row

    /// すぐ組む範囲（見えている範囲の下端からの画面の数）。
    static var needScreens: CGFloat { 0.5 }
    /// 止まっている間に前もって組む範囲（見えている範囲の下端からの画面の数）。
    static var aheadScreens: CGFloat { 8 }
    /// この長さ中身が動かなければ、止まっているとみなす（秒）。
    static var idleSeconds: TimeInterval { 0.15 }

    @Environment(\.sduiAppearViewport) private var viewport
    @Environment(\.sduiScrollBounds) private var bounds
    @State private var built = 0
    /// `scrollTo` の行き先の子（その子と下の 1 画面分を組み終えたら ``SduiPrebuiltTrack/done`` を呼ぶ）。
    @State private var pending: Int?
    @State private var track = SduiPrebuiltTrack()

    private var steps: SduiPrebuiltSteps { SduiPrebuiltSteps(built: $built, pending: $pending, track: track) }

    var body: some View {
        VStack(alignment: alignment.horizontal, spacing: 0) {
            SduiScrollAnchor.marker(owner: owner, .top)
                .onGeometryChange(for: CGFloat.self, of: { $0.frame(in: .global).minY }) { y in
                    if let top = track.top, top != y { track.moved = ProcessInfo.processInfo.systemUptime }
                    track.top = y
                }
            ForEach(0..<min(built, count), id: \.self) { index in
                SduiPrebuiltRow(viewport: viewport, bounds: bounds, reportsTop: index == pending, onTop: { y, height in
                    track.targetTop = y
                    track.targetHeight = height
                    steps.step()
                }) { row(index) }
            }
            Color.clear.frame(width: 0, height: 0)
                .onGeometryChange(for: CGFloat.self, of: { $0.frame(in: .global).minY }) { y in
                    track.end = y
                    steps.step()
                }
            SduiScrollAnchor.marker(owner: owner, .bottom)
        }
        .frame(minWidth: 0, maxWidth: .infinity, alignment: Alignment(horizontal: alignment.horizontal, vertical: .top))
        .onAppear {
            track.viewport = viewport
            track.count = count
            // 長く残る関数なので、`self` を捕まえない（``SduiPrebuiltSteps``）。`track` も弱く持つ（行き先まで組むのを待つ
            // ``SduiPrebuiltTrack/done`` が `stops` を持つので、待つ間に画面を閉じると輪が残る）。
            let built = $built
            let pending = $pending
            stops.prebuild = { [weak track] index, done in
                guard let track, track.count > 0 else { return false }
                // 前の行き先は待たずに終える（新しい行き先へ動かす）。
                track.done = done
                track.targetTop = nil
                track.targetHeight = nil
                pending.wrappedValue = min(index, track.count - 1)
                let steps = SduiPrebuiltSteps(built: built, pending: pending, track: track)
                DispatchQueue.main.async { steps.step() }
                return true
            }
            steps.step()
        }
        .onChange(of: viewport) {
            track.viewport = $0
            steps.step()
        }
        .onChange(of: count) {
            track.count = $0
            steps.step()
        }
    }
}

/// ``SduiPrebuiltScrollContent`` の、描き直しの合図にしない測った値。
@MainActor
private final class SduiPrebuiltTrack {
    /// 今の見える範囲と子の数。後で走る閉包は作られたときの描画の `self` を持つので、`self` でなくここから読む。
    var viewport: SduiAppearViewport = .pending
    var count = 0
    var top: CGFloat?
    var end: CGFloat?
    var moved: TimeInterval = 0
    var scheduled = false
    /// `pending` の子の上端（測れたら）。
    var targetTop: CGFloat?
    /// `pending` の子の高さ（測れたら）。
    var targetHeight: CGFloat?
    /// `pending` を組み終えたら、その子の高さを渡して呼ぶ。
    var done: (@MainActor (CGFloat?) -> Void)?
}

/// 組み足しの判定。描く側（``SduiPrebuiltScrollContent``）の値を持たない：``SduiStickyStops/prebuild`` のように長く残る関数が
/// 描く側の `self` を捕まえると、`stops` と輪になり、閉じた画面のモデルと中身がいつまでも解放されない。
@MainActor
private struct SduiPrebuiltSteps {
    typealias Content = SduiPrebuiltScrollContent<EmptyView>

    @Binding var built: Int
    @Binding var pending: Int?
    let track: SduiPrebuiltTrack

    /// 次の子を組むか決める。
    func step() {
        if let target = pending {
            fill(target)
            return
        }
        guard built < track.count else { return }
        guard case let .rect(view) = track.viewport, view.height > 0, let end = track.end else {
            // 見える範囲がまだ測れていなければ、最初の子だけ組む（測れたら続きを決める）。
            if built == 0 { built = 1 }
            return
        }
        if end < view.maxY + view.height * Content.needScreens {
            built += 1
            // 組んだ子の高さが 0 だと下端が動かず、測り直しが来ない。次の回で見直す。
            DispatchQueue.main.async { step() }
        } else if end < view.maxY + view.height * Content.aheadScreens {
            scheduleAhead()
        }
    }

    /// `scrollTo` の行き先 [target] の子と、その下に見えている枠 1 つ分の子を組む。組み終えたら描いた後に ``SduiPrebuiltTrack/done`` を呼ぶ。
    private func fill(_ target: Int) {
        if built <= target {
            built = target + 1
            DispatchQueue.main.async { step() }
            return
        }
        let enough: Bool
        if built >= track.count {
            enough = true
        } else if case let .rect(view) = track.viewport, view.height > 0 {
            // 行き先の上端と下端の印が測れるまで待つ（組んだ子の枠は、描いた後に届く）。
            guard let top = track.targetTop, let end = track.end else { return }
            enough = end - top >= view.height
        } else {
            enough = true
        }
        if enough {
            let done = track.done
            let height = track.targetHeight
            track.done = nil
            track.targetTop = nil
            track.targetHeight = nil
            pending = nil
            // 組んだ子が描かれてから動かす。
            DispatchQueue.main.async {
                done?(height)
                step()
            }
        } else {
            built += 1
            DispatchQueue.main.async { step() }
        }
    }

    /// 止まっていれば 1 つ前もって組む。動いていれば、止まるまで待つ。
    private func scheduleAhead() {
        guard !track.scheduled else { return }
        track.scheduled = true
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.05) {
            track.scheduled = false
            if ProcessInfo.processInfo.systemUptime - track.moved >= Content.idleSeconds, built < track.count {
                built += 1
                // 下端の測り直しで続きを決める（高さ 0 の子でも止まらないように、少し後にもう一度見る）。
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.05) { step() }
            } else {
                step()
            }
        }
    }
}

/// `SduiPrebuiltRow` が毎コマ測る値（見える範囲・スクロールの枠と重なっているか、行き先なら上端）。変わったときだけ受ける。
/// 測るクロージャは主スレッドの外でも呼ばれうるので、行の型（`Content`）を一緒に捕まえないように外に置く。
private struct SduiPrebuiltRowProbe: Equatable {
    var shown: Bool
    var inBounds: Bool
    var top: CGFloat?
    var height: CGFloat?
}

/// 前もって組んだ子を 1 つ包み、見える範囲と重なっているかを ``EnvironmentValues/sduiRowShown`` で中へ渡す。
private struct SduiPrebuiltRow<Content: View>: View {
    let viewport: SduiAppearViewport
    /// スクロールの枠（バーの裏を含む。``EnvironmentValues/sduiRowInBounds`` を決める）。
    let bounds: CGRect?
    /// 上端と高さを [onTop] に渡すか（`scrollTo` の行き先の子だけ）。
    let reportsTop: Bool
    let onTop: (CGFloat, CGFloat) -> Void
    @ViewBuilder let content: () -> Content
    /// 初めは出さない（組んだコマで `onAppear` を出してから引っ込めないように）。見える範囲が測れていなければ、測った最初の値で真になる。
    @State private var shown = false
    /// スクロールの枠と重なっているか（初めは偽。測った最初の値で決まる）。
    @State private var inBounds = false

    var body: some View {
        content()
            .environment(\.sduiRowShown, shown)
            .environment(\.sduiRowInBounds, inBounds)
            .onGeometryChange(for: SduiPrebuiltRowProbe.self, of: { [bounds, viewport, reportsTop] proxy in
                // 範囲（[viewport]・[bounds]）は 1 つ前の描画で測った値。スクロールの枠ごと動いたコマ（上のお知らせが消えたなど）で、今の画面の
                // 位置と比べると、見えたままの子を見えていないとみなし、`onAppear` がもう一度走る。スクロールの中での位置で比べる。
                let global = proxy.frame(in: .global)
                let frame = bounds.map { proxy.frame(in: .named(sduiScrollBoundsSpace)).offsetBy(dx: $0.minX, dy: $0.minY) } ?? global
                // 高さ 0 の子も、範囲の中にあれば重なるとみなす（`intersects` は空の枠を偽にする）。
                let overlaps = { (rect: CGRect) in frame.maxY >= rect.minY && frame.minY <= rect.maxY }
                // 枠が測れていない（高さ 0）あいだは重なるとみなす（見える範囲と同じ）。
                let inBounds = bounds.flatMap { $0.height > 0 ? overlaps($0) : nil } ?? true
                let shown: Bool
                if case let .rect(view) = viewport, view.height > 0 { shown = overlaps(view) } else { shown = true }
                return SduiPrebuiltRowProbe(shown: shown, inBounds: inBounds, top: reportsTop ? global.minY : nil, height: reportsTop ? global.height : nil)
            }) { probe in
                if shown != probe.shown { shown = probe.shown }
                if inBounds != probe.inBounds { inBounds = probe.inBounds }
                if let top = probe.top { onTop(top, probe.height ?? 0) }
            }
    }
}
#endif
