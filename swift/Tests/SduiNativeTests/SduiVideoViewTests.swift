#if canImport(SwiftUI)
import Foundation
import SwiftUI
import XCTest
@_spi(Renderer) @testable import SduiNative
@_spi(Renderer) @testable import SduiNativeCore

/// `video` のビューとアプリの動画のプロバイダのつなぎ（仕様 13 節。Compose の `SduiVideoViewTest` と同じ項目）。
/// 偽のプロバイダが受け取る ``SduiVideoState`` を見る。
@MainActor
final class SduiVideoViewTests: XCTestCase {
    /// 上から a（autoplay）・b（autoplay）・c（autoplay でない）。a は env.showA が偽なら描かない。
    private let json = #"""
    {"body":{"type":"column","children":[
      {"type":"video","visible":"${env.showA}","props":{"url":"https://example.com/a.mp4","autoplay":true,"width":200,"height":100}},
      {"type":"video","props":{"url":"https://example.com/b.mp4","autoplay":true,"width":200,"height":100}},
      {"type":"video","props":{"url":"https://example.com/c.mp4","width":200,"height":100}}
    ]}}
    """#

    // 不変条件: テストと描画（どちらもメインアクター）からだけ触る。
    private final class Recorder: @unchecked Sendable {
        /// 動画ごと（URL の末尾）の、プロバイダが最後に受け取った様子。
        var states: [String: SduiVideoState] = [:]
        /// 今プロバイダのビューが出ている動画。
        var drawn: Set<String> = []
        /// プロバイダのビューが現れた回数（同じ動画を作り直すと増える）。
        var appeared: [String: Int] = [:]
        var issues: [SduiIssue] = []

        /// 今描いている動画ごとの shouldPlay。
        var playing: [String: Bool] {
            states.filter { drawn.contains($0.key) }.mapValues(\.shouldPlay)
        }
    }

    /// テストから変える、画面の外の値（a を描くか・アプリが前面にいるか）。
    private final class Harness: ObservableObject {
        @Published var showA = true
        @Published var phase: ScenePhase = .active
        @Published var name = "x"
        @Published var autoplay = true
    }

    private struct Host: View {
        let document: SduiDocument
        @ObservedObject var harness: Harness

        var body: some View {
            SduiView(document: document, env: .object([
                "showA": .bool(harness.showA), "name": .string(harness.name), "autoplay": .bool(harness.autoplay),
            ]))
                .environment(\.scenePhase, harness.phase)
        }
    }

    private let recorder = Recorder()
    private let harness = Harness()
    private var window: NSWindow?

    override func tearDown() async throws {
        window?.close()
        window = nil
    }

    private func show(_ shown: String? = nil) throws {
        let document = try SduiDocument.parse(shown ?? json)
        let recorder = recorder
        let root = Host(document: document, harness: harness)
            .sduiVideoProvider { state in
                let name = String(state.video.url?.split(separator: "/").last ?? "")
                recorder.states[name] = state
                return AnyView(Color.clear
                    .onAppear {
                        recorder.drawn.insert(name)
                        recorder.appeared[name, default: 0] += 1
                    }
                    .onDisappear { recorder.drawn.remove(name) })
            }
            .sduiIssueReporter { recorder.issues.append($0) }
        let window = openWindow(NSHostingView(rootView: root))
        self.window = window
    }

    /// [condition] が満たされるのを 10 ミリ秒ずつ待つ。2 秒で満たされなければ落とす。
    private func waitUntil(_ what: String, _ condition: @MainActor () -> Bool) async throws {
        let deadline = ContinuousClock.now + .seconds(2)
        while !condition() {
            if ContinuousClock.now > deadline {
                XCTFail("時間切れ（\(what)）: \(recorder.playing)")
                return
            }
            try await Task.sleep(for: .milliseconds(10))
        }
    }

    /// 見えている動画は読み込ませ、画面の外の動画は読み込ませない。macOS の窓は取れず、描いた動画はどれも見えているとみなすので、
    /// 画面の外は見え方の出来事を直接渡して確かめる。
    func testOnlyVideosOnScreenArePrepared() async throws {
        try show()
        try await waitUntil("見えている動画を読み込む") {
            ["a.mp4", "b.mp4", "c.mp4"].allSatisfy { recorder.states[$0]?.shouldPrepare == true }
        }
        let videos = SduiVideoCoordinator()
        videos.setShown(true)
        let window = SduiVideoPlayback.Rect(x: 0, y: 0, width: 320, height: 480)
        videos.send(SduiVideoPlayback.visible(
            id: "near", frame: .init(x: 0, y: 0, width: 200, height: 100), window: window, rightToLeft: false, autoplay: false
        ))
        videos.send(SduiVideoPlayback.visible(
            id: "far", frame: .init(x: 0, y: 20000, width: 200, height: 100), window: window, rightToLeft: false, autoplay: false
        ))
        // ためた見え方は、ほかの出来事を渡すと先に渡る。
        videos.setForeground(true)
        XCTAssertTrue(videos.isPrepared("near"))
        XCTAssertFalse(videos.isPrepared("far"))
    }

    func testProviderReceivesShouldPlayForTheTopVisibleAutoplayVideo() async throws {
        #if os(macOS)
        try show()
        try await waitUntil("a だけを再生する") { recorder.playing == ["a.mp4": true, "b.mp4": false, "c.mp4": false] }
        #endif
    }

    func testGoingToTheBackgroundStopsAndComingBackPlaysAgain() async throws {
        #if os(macOS)
        try show()
        try await waitUntil("a を再生する") { recorder.states["a.mp4"]?.shouldPlay == true }
        harness.phase = .background
        try await waitUntil("裏では止める") { recorder.playing.count == 3 && !recorder.playing.values.contains(true) }
        harness.phase = .active
        try await waitUntil("前に戻ったら a をまた再生する") {
            recorder.states["a.mp4"]?.shouldPlay == true && recorder.states["b.mp4"]?.shouldPlay == false
        }
        #endif
    }

    func testNoLongerDrawingTheVideoHandsPlaybackToTheNextOne() async throws {
        #if os(macOS)
        try show()
        try await waitUntil("a を再生する") { recorder.states["a.mp4"]?.shouldPlay == true }
        harness.showA = false
        // a が描かれなくなった（removed）ので、b を再生する。a が残っていると、どれも再生しない。
        try await waitUntil("b を再生する") { !recorder.drawn.contains("a.mp4") && recorder.states["b.mp4"]?.shouldPlay == true }
        XCTAssertEqual(recorder.states["c.mp4"]?.shouldPlay, false)
        #endif
    }

    /// 失敗・見終わった後に `url` が替わったら、替わった動画を再生する。`autoplay` が変わったら、枠が動かなくても従う。
    func testANewUrlAfterAFailurePlaysAndAChangedAutoplayIsFollowed() async throws {
        #if os(macOS)
        try show(#"""
        {"body":{"type":"video","props":{"url":"https://example.com/${env.name}.mp4","autoplay":"${env.autoplay}","width":200,"height":100}}}
        """#)
        try await waitUntil("x を再生する") { recorder.states["x.mp4"]?.shouldPlay == true }
        recorder.states["x.mp4"]?.didFail("404")
        try await waitUntil("失敗した x を手放す") { recorder.states["x.mp4"]?.shouldPrepare == false }
        harness.name = "y"
        try await waitUntil("替わった y を再生する") { recorder.states["y.mp4"]?.shouldPlay == true }
        recorder.states["y.mp4"]?.didEnd()
        try await waitUntil("見終わった y を止める") { recorder.states["y.mp4"]?.shouldPlay == false }
        // autoplay を消して別の動画に替えると、自動では再生しない。autoplay が付いたら再生する。
        harness.autoplay = false
        harness.name = "z"
        try await waitUntil("z を読み込む") { recorder.states["z.mp4"]?.shouldPrepare == true }
        try await Task.sleep(for: .milliseconds(100))
        XCTAssertEqual(recorder.states["z.mp4"]?.shouldPlay, false)
        harness.autoplay = true
        try await waitUntil("autoplay の付いた z を再生する") { recorder.states["z.mp4"]?.shouldPlay == true }
        #endif
    }

    /// 裏にいる間に失敗した動画は、表に戻るとプロバイダを作り直してやり直す（`shouldPrepare` の偽が届かないまま真に戻っても）。
    func testFailingInTheBackgroundTriesAgainOnComingBack() async throws {
        #if os(macOS)
        try show()
        try await waitUntil("a を再生する") { recorder.states["a.mp4"]?.shouldPlay == true }
        harness.phase = .background
        try await waitUntil("裏では止める") { recorder.states["a.mp4"]?.shouldPlay == false }
        let before = recorder.appeared["a.mp4"] ?? 0
        recorder.states["a.mp4"]?.didFail("connection lost")
        harness.phase = .active
        try await waitUntil("作り直した a を再生する") {
            (recorder.appeared["a.mp4"] ?? 0) > before && recorder.states["a.mp4"]?.shouldPlay == true
        }
        #endif
    }

    func testDidFailReportsAndPicksAnotherAutoplayVideo() async throws {
        #if os(macOS)
        try show()
        try await waitUntil("a を再生する") { recorder.states["a.mp4"]?.shouldPlay == true }
        recorder.states["a.mp4"]?.didFail("decode error")
        try await waitUntil("失敗した a の次に、b を再生する") {
            recorder.states["b.mp4"]?.shouldPlay == true && recorder.states["a.mp4"]?.shouldPlay == false
        }
        XCTAssertEqual(recorder.issues.map { "\($0.code.rawValue) \($0.location)" }, ["mediaFailed body.children.0.props.url"])
        // 失敗した a は、見えている間は再生しない。描き直すと失敗の印が消えるので、b が失敗したら a を再生する
        // （b が見えている間は b を替えない）。
        harness.showA = false
        try await waitUntil("a を描かない") { !recorder.drawn.contains("a.mp4") && recorder.states["b.mp4"]?.shouldPlay == true }
        harness.showA = true
        try await waitUntil("描き直した a を受け取る") {
            recorder.drawn.contains("a.mp4") && recorder.states["a.mp4"]?.shouldPlay == false && recorder.states["b.mp4"]?.shouldPlay == true
        }
        recorder.states["b.mp4"]?.didFail("decode error")
        try await waitUntil("描き直した a を再生する") {
            recorder.states["a.mp4"]?.shouldPlay == true && recorder.states["b.mp4"]?.shouldPlay == false
        }
        #endif
    }
}
#endif
