import Darwin
import QuartzCore
import SwiftUI
import UIKit

/// 画面を開く時間とスクロールの滑らかさを測るモード（`scripts/measure-ios.sh` が使う。環境変数があるときだけ動く）。
///
/// - `SDUI_MEASURE_URL`（`sdui-example://…`）か `SDUI_MEASURE_APP`（公開したアプリの名前）で、起動したら開く画面を決める。
/// - 起動から最初のフレームまでと、公開画面の中身を初めて描いたフレームまでの時間（プロセスの起動から）を測る。
/// - 中身を描いてから少し待ち、いちばん大きい縦のスクロールを表示のリンクで 10 回払うように動かし、そのあいだの
///   フレームの数・遅れたフレーム（間隔が 1.5 フレームを超えたもの）・落ちたフレーム・引っかかり（1 フレームを超えた遅れの合計）・
///   メインスレッドの CPU 時間を測る。
/// - 結果は標準出力に `SDUI_MEASURE {…}` の 1 行で出す（スクリプトが読む）。
@MainActor
enum MeasureMode {
    nonisolated static let url: String? = ProcessInfo.processInfo.environment["SDUI_MEASURE_URL"]
    nonisolated static let app: String? = ProcessInfo.processInfo.environment["SDUI_MEASURE_APP"]
    nonisolated static var isOn: Bool { url != nil || app != nil }

    private static var firstFrameMs: Double?
    private static var contentMs: Double?
    private static var started = false
    private static var probe: FrameProbe?
    private static var libraryMs: Double?
    private static var parseMs: Double?

    /// 公開画面の 1 つ目を読んだときの、部品の束を待った時間とパースの時間（ms）。
    static func noteParse(library: Double, parse: Double) {
        guard isOn, libraryMs == nil else { return }
        libraryMs = library
        parseMs = parse
    }

    /// 起動の直後に呼ぶ。最初のフレームの時刻を覚える。初めて呼んだときだけ `true`（そのときだけ画面を開く）。
    static func start() -> Bool {
        guard isOn, !started else { return false }
        started = true
        afterNextFrame { firstFrameMs = sinceProcessStart() }
        return true
    }

    /// 公開画面の中身が出た（`onAppear`）。次のフレームで時刻を取り、スクロールを始める。
    static func contentAppeared() {
        guard isOn, contentMs == nil else { return }
        contentMs = -1
        afterNextFrame {
            contentMs = sinceProcessStart()
            DispatchQueue.main.asyncAfter(deadline: .now() + 2) { scroll() }
        }
    }

    private static func afterNextFrame(_ body: @escaping @MainActor () -> Void) {
        let probe = OneShot(body)
        probe.start()
    }

    private static func scroll() {
        guard let view = largestVerticalScrollView() else {
            report(FrameStats(), note: "no-scroll-view")
            return
        }
        let probe = FrameProbe(view: view) { stats in
            report(stats, note: "\(type(of: view)) h=\(Int(view.contentSize.height)) moved=\(Int(stats.moved))")
        }
        self.probe = probe
        probe.start()
    }

    private static func report(_ stats: FrameStats, note: String?) {
        var fields = [
            "\"firstFrameMs\":\(Int(firstFrameMs ?? -1))",
            "\"contentMs\":\(Int(contentMs ?? -1))",
            "\"libraryMs\":\(Int(libraryMs ?? -1))",
            "\"parseMs\":\(Int(parseMs ?? -1))",
            "\"frames\":\(stats.frames)",
            "\"late\":\(stats.late)",
            "\"dropped\":\(stats.dropped)",
            "\"hitchMs\":\(Int(stats.hitch * 1000))",
            "\"mainCpuMs\":\(Int(stats.mainCPU * 1000))",
            "\"wallMs\":\(Int(stats.wall * 1000))",
        ]
        if let note { fields.append("\"note\":\"\(note)\"") }
        print("SDUI_MEASURE {\(fields.joined(separator: ","))}")
        fflush(stdout)
    }

    /// プロセスの起動からの時間（ms）。
    private static func sinceProcessStart() -> Double {
        var info = kinfo_proc()
        var size = MemoryLayout<kinfo_proc>.stride
        var mib: [Int32] = [CTL_KERN, KERN_PROC, KERN_PROC_PID, getpid()]
        guard sysctl(&mib, 4, &info, &size, nil, 0) == 0 else { return -1 }
        let start = info.kp_proc.p_starttime
        var now = timeval()
        gettimeofday(&now, nil)
        return Double(now.tv_sec - start.tv_sec) * 1000 + Double(now.tv_usec - start.tv_usec) / 1000
    }

    private static func largestVerticalScrollView() -> UIScrollView? {
        let windows = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.flatMap(\.windows)
        var best: UIScrollView?
        var bestArea: CGFloat = 0
        func visit(_ view: UIView) {
            if let scroll = view as? UIScrollView, !view.isHidden, view.window != nil,
               scroll.contentSize.height > scroll.bounds.height + 1 {
                let area = scroll.bounds.width * scroll.bounds.height
                if area > bestArea { best = scroll; bestArea = area }
            }
            view.subviews.forEach(visit)
        }
        // 全画面で出した公開アプリの下にある一覧は見ない（いちばん上に出ている画面の中だけを探す）。
        for window in windows where window.isKeyWindow {
            var top = window.rootViewController
            while let presented = top?.presentedViewController { top = presented }
            if let view = top?.view { visit(view) }
        }
        if best == nil { windows.forEach(visit) }
        return best
    }
}

/// 次のフレームで 1 回だけ呼ぶ。
@MainActor
private final class OneShot: NSObject {
    private let body: @MainActor () -> Void
    private var link: CADisplayLink?
    private var keep: OneShot?
    init(_ body: @escaping @MainActor () -> Void) { self.body = body }
    func start() {
        keep = self
        let link = CADisplayLink(target: self, selector: #selector(tick))
        link.add(to: .main, forMode: .common)
        self.link = link
    }
    @objc private func tick() {
        link?.invalidate()
        link = nil
        body()
        keep = nil
    }
}
