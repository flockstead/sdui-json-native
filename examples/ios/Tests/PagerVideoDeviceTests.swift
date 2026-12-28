import AVFoundation
import AVKit
import SduiNative
import SwiftUI
import UIKit
import XCTest

/// `pager` の中の自動再生の `video`（仕様 13 節・14.3 節）。同梱のプロバイダ（`SduiAVPlayerVideo`）で、めくった先の動画を
/// 本当に再生するかを `AVPlayer` で確かめる。ライブラリの判定（どれを再生するか）が正しくても、プロバイダが受け取った新しい
/// `shouldPlay` を読まずに 1 つ前の値で動くと、めくりの後に描き直しが続かない画面（店の商品の写真）では再生しない。
extension DeviceFlowTests {
    /// 1 枚目が画像・2 枚目が自動再生の動画の `pager`（店の商品の写真と同じ形）で、2 枚目へめくると動画を再生し、1 枚目へ戻すと止める。
    func testAutoplayVideoInPagerPlaysOnTheShownPage() throws {
        try turnOnAccessibility()
        // 動画はファイルにもエンコーダにも頼らず、メモリの中の mp4 を AVAssetResourceLoader で渡す（CI の Mac でも同じに動く）。
        let clip = InMemoryClip()
        let json = #"""
        {"state":{"page":0,"slides":[{"url":"https://example.com/p.png","kind":"image"},{"url":"https://example.com/b.mp4","kind":"video"}]},
         "body":{"type":"scroll","children":[{"type":"column","children":[
          {"type":"pager","props":{"items":"${state.slides}","key":"url","bind":"page","width":"fill","height":300},
           "template":{"type":"stack","props":{"width":"fill","height":"fill"},"children":[
            {"type":"image","visible":"${item.kind != 'video'}","props":{"url":"${item.url}","width":"fill","height":"fill"}},
            {"type":"video","visible":"${item.kind == 'video'}","props":{"url":"${item.url}","autoplay":true,"loop":true,"muted":true,"controls":false,"width":"fill","height":"fill"}}]}},
          {"type":"button","props":{"title":"1 枚目"},"onTap":{"type":"setState","path":"page","value":0}},
          {"type":"button","props":{"title":"2 枚目"},"onTap":{"type":"setState","path":"page","value":1}}
        ]}]}}
        """#
        // 自前の窓の UIHostingController（UIKit のアプリに載せた画面と同じ形）には scenePhase が届かない。それでも再生する。
        let root = SduiView(document: try SduiDocument.parse(json))
            .sduiVideoProvider { state in
                AnyView(SduiAVPlayerVideo(state: state) { _ in clip.asset() })
            }
        let scene = try Self.windowScene()
        let window = UIWindow(windowScene: scene)
        window.rootViewController = UIHostingController(rootView: root)
        window.makeKeyAndVisible()
        defer {
            window.isHidden = true
            window.rootViewController = nil
        }
        // 1 枚目を描き終えて落ち着くまで待つ（ここで再生していたら誤り）。
        RunLoop.current.run(until: Date().addingTimeInterval(2))
        XCTAssertFalse(Self.playing(in: window), "1 枚目（画像）で動画を再生する")

        try tap("2 枚目", in: window)
        XCTAssertTrue(Self.waitUntil(seconds: 5) { Self.playing(in: window) }, "2 枚目へめくっても動画を再生しない")

        try tap("1 枚目", in: window)
        XCTAssertTrue(Self.waitUntil(seconds: 5) { !Self.playing(in: window) }, "1 枚目へ戻しても動画を止めない")
    }

    /// 繰り返す動画は初めへ戻って再生を続け、終わりから初めへ戻る瞬間に止めても止まったままになる。
    func testALoopingVideoCanBePausedAtItsEnd() throws {
        let clip = InMemoryClip()
        let json = #"""
        {"body":{"type":"video","props":{"url":"https://example.com/a.mp4","autoplay":true,"loop":true,"controls":true,"width":"fill","height":240}}}
        """#
        let root = SduiView(document: try SduiDocument.parse(json))
            .sduiVideoProvider { state in AnyView(SduiAVPlayerVideo(state: state) { _ in clip.asset() }) }
        let window = UIWindow(windowScene: try Self.windowScene())
        window.rootViewController = UIHostingController(rootView: root)
        window.makeKeyAndVisible()
        defer {
            window.isHidden = true
            window.rootViewController = nil
        }
        XCTAssertTrue(Self.waitUntil(seconds: 5) { Self.playing(in: window) }, "再生しない")
        let player = try XCTUnwrap(Self.players(in: window).first)
        for _ in 0 ..< 2 {
            XCTAssertTrue(Self.waitUntil(seconds: 5) { player.currentTime().seconds > 0.6 }, "終わりの近くまで進まない")
            XCTAssertTrue(Self.waitUntil(seconds: 5) { player.currentTime().seconds < 0.5 && player.rate != 0 }, "初めへ戻って再生を続けない")
        }
        XCTAssertTrue(Self.waitUntil(seconds: 5) { player.currentTime().seconds > 0.8 }, "終わりの近くまで進まない")
        // 主スレッドを空けずに終わりを越えるまで待つ（終わりの知らせが届く前に止める）。
        usleep(400_000)
        player.pause()
        RunLoop.current.run(until: Date().addingTimeInterval(1))
        XCTAssertEqual(player.rate, 0, "止めたのに再生が続く")
    }

    /// 動画を読み込んだ回数。
    @MainActor private final class Loads {
        var count = 0
    }

    /// 読み込みに失敗した動画は、画面が裏から表に戻ると、プレーヤーを作り直して再生する。画面を閉じると、プレーヤーを手放す。
    func testAFailedVideoPlaysAfterComingBackAndClosingReleasesThePlayer() throws {
        let clip = InMemoryClip()
        let loads = Loads()
        let log = SduiIssueLog()
        let json = #"""
        {"body":{"type":"video","props":{"url":"https://example.com/a.mp4","autoplay":true,"loop":true,"controls":false,"width":"fill","height":240}}}
        """#
        let root = SduiView(document: try SduiDocument.parse(json))
            .sduiVideoProvider { state in
                AnyView(SduiAVPlayerVideo(state: state) { _ in
                    loads.count += 1
                    // 1 回目は、読み手のいない独自のスキームなので読めない。
                    return loads.count == 1 ? AVURLAsset(url: URL(string: "sdui-test-missing://clip/a.mp4")!) : clip.asset()
                })
            }
            .sduiIssueReporter(log.reporter)
        let scene = try Self.windowScene()
        let window = UIWindow(windowScene: scene)
        // 画面を作る間に UIKit が後で手放す印を付けた物を、テストの終わりまで残さない（プレーヤーを手放したかを見るため）。
        autoreleasepool {
            window.rootViewController = UIHostingController(rootView: root)
            window.makeKeyAndVisible()
        }
        defer { window.isHidden = true }
        XCTAssertTrue(Self.waitUntil(seconds: 5) { !log.entries.isEmpty }, "失敗を報告しない")
        XCTAssertEqual(log.entries.map(\.issue.code), [.mediaFailed])
        XCTAssertFalse(Self.playing(in: window), "失敗した動画を再生しようとする")

        NotificationCenter.default.post(name: UIScene.willDeactivateNotification, object: scene)
        RunLoop.current.run(until: Date().addingTimeInterval(0.2))
        NotificationCenter.default.post(name: UIScene.didActivateNotification, object: scene)
        XCTAssertTrue(Self.waitUntil(seconds: 5) { loads.count == 2 && Self.playing(in: window) }, "表に戻っても再生しない（読み込み \(loads.count) 回）")

        weak var player: AVPlayer?
        autoreleasepool { player = Self.players(in: window).first }
        XCTAssertNotNil(player)
        autoreleasepool { window.rootViewController = nil }
        XCTAssertTrue(Self.waitUntil(seconds: 10) { autoreleasepool { player == nil } }, "画面を閉じてもプレーヤーが残る")
    }

    /// 窓の中のどれかの `AVPlayer` が再生しようとしているか（`rate` が 0 でない）。
    private static func playing(in window: UIWindow) -> Bool {
        players(in: window).contains { $0.rate != 0 }
    }

    private static func players(in window: UIWindow) -> [AVPlayer] {
        // 読んだプレーヤーも残さない。
        autoreleasepool {
            var players: [AVPlayer] = []
            var stack = [window.rootViewController].compactMap { $0 }
            while let controller = stack.popLast() {
                if let player = (controller as? AVPlayerViewController)?.player { players.append(player) }
                stack.append(contentsOf: controller.children)
            }
            return players
        }
    }

    private func tap(_ label: String, in window: UIWindow) throws {
        let button = try XCTUnwrap(Self.waitFor(seconds: 5) { AccessibilityTree.element(labeled: label, in: window) }, "「\(label)」が無い")
        button.accessibilityActivate()
    }
}

/// 1 秒の小さな動画（16×16 の黒、10 コマ）を、ファイルを書かずに `AVURLAsset` として渡す。中身は前もって作った mp4 の
/// バイト列で、独自のスキームの URL への読み込みを `AVAssetResourceLoader` の委譲が受けて、メモリから返す。
private final class InMemoryClip: NSObject, AVAssetResourceLoaderDelegate, @unchecked Sendable {
    private let data = Data(base64Encoded: """
        AAAAHGZ0eXBtcDQyAAAAAWlzb21tcDQxbXA0MgAAA0xtb292AAAAbG12aGQAAAAA50qUV+dKlFgAAAJYAAACWAABAAABAAAAAAAA
        AAAAAAAAAQAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACAAAC2HRy
        YWsAAABcdGtoZAAAAAHnSpRX50qUWAAAAAEAAAAAAAACWAAAAAAAAAAAAAAAAAAAAAAAAQAAAAAAAAAAAAAAAAAAAAEAAAAAAAAA
        AAAAAAAAAEAAAAAAEAAAABAAAAAAACRlZHRzAAAAHGVsc3QAAAAAAAAAAQAAAlgAAAB4AAEAAAAAAlBtZGlhAAAAIG1kaGQAAAAA
        50qUV+dKlFgAAAJYAAACWFXEAAAAAAAxaGRscgAAAAAAAAAAdmlkZQAAAAAAAAAAAAAAAENvcmUgTWVkaWEgVmlkZW8AAAAB921p
        bmYAAAAUdm1oZAAAAAEAAAAAAAAAAAAAACRkaW5mAAAAHGRyZWYAAAAAAAAAAQAAAAx1cmwgAAAAAQAAAbdzdGJsAAAAoXN0c2QA
        AAAAAAAAAQAAAJFhdmMxAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAABAAEABIAAAASAAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAAAA
        AAAAAAAAAAAAAAAAAAAAGP//AAAAJ2F2Y0MBZAAL/+EADCdkAAusVlDDeBZgpQEABCjuPLD9+PgAAAAACmZpZWwBAAAAAApjaHJt
        AAAAAAAYc3R0cwAAAAAAAAABAAAACgAAADwAAABgY3R0cwAAAAAAAAAKAAAAAQAAAHgAAAABAAABLAAAAAEAAAB4AAAAAQAAAAAA
        AAABAAAAPAAAAAEAAAEsAAAAAQAAAHgAAAABAAAAAAAAAAEAAAA8AAAAAQAAAHgAAAAUc3RzcwAAAAAAAAABAAAAAQAAABZzZHRw
        AAAAACAQEBgYEBAYGBAAAAAcc3RzYwAAAAAAAAABAAAAAQAAAAoAAAABAAAAPHN0c3oAAAAAAAAAAAAAAAoAAABwAAAAGQAAABcA
        AAAXAAAAFQAAABgAAAAVAAAAFQAAABUAAAAYAAAAFHN0Y28AAAAAAAAAAQAAA3gAAAABbWRhdAAAAAAAAAFLAAAANgYFLUdWStxc
        TEM/lO/FETzRQ6gBAAADAAEDAAADAAECAAHmAAsAAAMAAAMAAAMBmgwDkT8BgAAAADIluCAf3gjlTP+CzB6bUkQAUXvbWI96Chke
        5rmDp9W2soHzYayoY2+o56cAADaAFcM9GAAAABUh4RBftmvQThCQ4oAJBgIMbf+KiVYAAAATIaiChL/pgRBKgAP11NwNXYpAQAAA
        ABMBqMGP/+ySRogABRubzxO4yXeAAAAAEQGow4//Uw15ABOuNf8XmhpMAAAAFCHjIaIl/wHKPoAD99iV9FXuFVuAAAAAESGpBoS/
        SUv6AA/XjCHtyGWOAAAAEQGpRYk/XJ/rABhcExR+/zFQAAAAEQGpR4k/XJ/rABhcExR+/zFQAAAAFCHlJaIl/wHKPoAD99iV9FXu
        FVuA
        """, options: .ignoreUnknownCharacters)!
    private let queue = DispatchQueue(label: "pager-video-clip")

    /// 委譲は弱く持たれるので、このクリップを生かしておく間だけ読める。
    func asset() -> AVURLAsset {
        let asset = AVURLAsset(url: URL(string: "sdui-test-clip://clip/clip.mp4")!)
        asset.resourceLoader.setDelegate(self, queue: queue)
        return asset
    }

    func resourceLoader(_ resourceLoader: AVAssetResourceLoader,
                        shouldWaitForLoadingOfRequestedResource request: AVAssetResourceLoadingRequest) -> Bool {
        if let info = request.contentInformationRequest {
            info.contentType = AVFileType.mp4.rawValue
            info.contentLength = Int64(data.count)
            info.isByteRangeAccessSupported = true
        }
        if let range = request.dataRequest {
            let start = Int(range.requestedOffset)
            let end = range.requestsAllDataToEndOfResource ? data.count : min(data.count, start + range.requestedLength)
            if start < end { range.respond(with: data.subdata(in: start ..< end)) }
        }
        request.finishLoading()
        return true
    }
}
