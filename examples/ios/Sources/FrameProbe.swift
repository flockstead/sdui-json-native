import Darwin
import QuartzCore
import UIKit

/// 払ったあいだのフレームの集計。
struct FrameStats {
    var frames = 0
    /// 間隔が 1.5 フレームを超えたもの。
    var late = 0
    var dropped = 0
    /// 1 フレームを超えた遅れの合計（秒）。
    var hitch: Double = 0
    /// メインスレッドの CPU 時間（秒）。
    var mainCPU: Double = 0
    /// 測った長さ（秒）。
    var wall: Double = 0
    /// 動かした量（pt）。
    var moved: CGFloat = 0
}

/// スクロールを表示のリンクで動かし、フレームの間隔とメインスレッドの CPU 時間を測る。
/// 1 回の払いは、画面の高さの 1.2 倍を 0.6 秒で（減速しながら）動かし、0.25 秒止める。端に着いたら向きを変える。
/// `returnsHalfway` なら、前半は下へ、後半は上へ戻す（Android の端末のテストの払い方と同じ順）。
@MainActor
final class FrameProbe: NSObject {
    private weak var view: UIScrollView?
    private let returnsHalfway: Bool
    private let done: @MainActor (FrameStats) -> Void
    private var link: CADisplayLink?
    private var last: CFTimeInterval = 0
    private var stats = FrameStats()
    private var startTime: CFTimeInterval = 0
    private var startCPU: Double = 0
    private var flick = 0
    private var flickStart: CFTimeInterval = 0
    private var from: CGFloat = 0
    private var direction: CGFloat = 1
    private let flicks = 10
    private let duration: CFTimeInterval = 0.6
    private let pause: CFTimeInterval = 0.25

    init(view: UIScrollView, returnsHalfway: Bool = false, done: @escaping @MainActor (FrameStats) -> Void) {
        self.view = view
        self.returnsHalfway = returnsHalfway
        self.done = done
    }

    func start() {
        let link = CADisplayLink(target: self, selector: #selector(tick(_:)))
        link.add(to: .main, forMode: .common)
        self.link = link
        startCPU = Self.mainThreadCPU()
    }

    @objc private func tick(_ link: CADisplayLink) {
        guard let view else { finish(); return }
        let now = link.timestamp
        if startTime == 0 {
            startTime = now
            flickStart = now
            from = view.contentOffset.y
            last = now
            return
        }
        let expected = link.duration > 0 ? link.duration : 1.0 / 60
        stats.frames += 1
        let gap = now - last
        if gap > expected * 1.5 {
            stats.late += 1
            stats.dropped += Int((gap / expected).rounded()) - 1
            stats.hitch += gap - expected
        }
        last = now
        let t = now - flickStart
        let maxY = max(0, view.contentSize.height - view.bounds.height + view.adjustedContentInset.bottom)
        let minY = -view.adjustedContentInset.top
        if t <= duration {
            let p = 1 - pow(1 - t / duration, 3)
            let y = min(max(from + direction * view.bounds.height * 1.2 * p, minY), maxY)
            stats.moved += abs(y - view.contentOffset.y)
            view.setContentOffset(CGPoint(x: view.contentOffset.x, y: y), animated: false)
        } else if t > duration + pause {
            flick += 1
            if flick >= flicks { finish(); return }
            flickStart = now
            from = view.contentOffset.y
            if returnsHalfway, flick == flicks / 2 { direction = -1 }
            if from >= maxY - 1 { direction = -1 } else if from <= minY + 1 { direction = 1 }
        }
    }

    /// 途中でも測るのをやめて、そこまでの集計を渡す。
    func finish() {
        stats.wall = startTime > 0 ? CACurrentMediaTime() - startTime : 0
        stats.mainCPU = Self.mainThreadCPU() - startCPU
        link?.invalidate()
        link = nil
        done(stats)
    }

    /// メインスレッドが使った CPU 時間（秒。ユーザーとシステムの和）。メインスレッドから呼ぶ。
    private static func mainThreadCPU() -> Double {
        let thread = mach_thread_self()
        defer { mach_port_deallocate(mach_task_self_, thread) }
        var info = thread_basic_info()
        var count = mach_msg_type_number_t(MemoryLayout<thread_basic_info>.size / MemoryLayout<integer_t>.size)
        let result = withUnsafeMutablePointer(to: &info) {
            $0.withMemoryRebound(to: integer_t.self, capacity: Int(count)) {
                thread_info(thread, thread_flavor_t(THREAD_BASIC_INFO), $0, &count)
            }
        }
        guard result == KERN_SUCCESS else { return 0 }
        return Double(info.user_time.seconds + info.system_time.seconds)
            + Double(info.user_time.microseconds + info.system_time.microseconds) / 1_000_000
    }
}
