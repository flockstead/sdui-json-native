import SduiNative
import SduiNativeCore
import SwiftUI
import UIKit
import XCTest

/// 画面を開く・閉じる・タブを移る・アプリを裏に回す操作を組み合わせて、画面の出入りと、続けている取得を共有の表
/// （`schema/samples/screen-life/walks.json`）と比べる。Android は `SduiScreenLifeTest` が同じ表を読む。
///
/// 返事の来ない取得を使うので、`wait`（定期の取得し直し）の手はかけない（間隔の下限が 5 秒で、手ごとに待てない）。
@MainActor
final class ScreenLifeTests: XCTestCase {
    func testScreensLiveAsInTheTable() throws {
        let scene = try Self.windowScene()
        let steps = try XCTUnwrap(SampleScreens.table("screen-life/walks.json")["steps"]?.arrayValue).filter { $0["op"]?.stringValue != "wait" }
        XCTAssertGreaterThan(steps.count, 40, "表が読めていない")
        let cell = try ScreenLifeCell(scene: scene)
        defer { cell.close() }
        var shown: Set<String> = ["0"]
        var known = shown
        XCTAssertTrue(DeviceFlowTests.waitUntil(seconds: 10) { cell.problems(shown, entered: known).isEmpty }, "最初の画面が出ない")
        var expected = ["0 in"]
        var failures = 0
        var isFront = true
        for (index, step) in steps.enumerated() {
            let op = step["op"]?.stringValue ?? ""
            try cell.apply(op, scene)
            if op == "background" { isFront = false }
            if op == "foreground" { isFront = true }
            let entered = (step["in"]?.arrayValue ?? []).compactMap(\.stringValue)
            let left = (step["out"]?.arrayValue ?? []).compactMap(\.stringValue)
            shown = shown.union(entered).subtracting(left)
            known.formUnion(entered)
            expected += entered.map { "\($0) in" } + left.map { "\($0) out" }
            // 裏にいる間は、描いても描かなくてもよい（出入りは、前面に戻った手で比べる）。
            guard isFront else {
                DeviceFlowTests.wait(seconds: 0.3)
                continue
            }
            DeviceFlowTests.waitUntil(seconds: 4) {
                cell.isSettled && cell.drive.names.sorted() == expected.sorted() && cell.problems(shown, entered: known).isEmpty
            }
            // 遅れて余分に走るものも拾う。
            DeviceFlowTests.wait(seconds: 0.15)
            var problems = cell.problems(shown, entered: known)
            if cell.drive.names.sorted() != expected.sorted() {
                problems.append("出入りが \(expected.suffix(6)) のはずが \(cell.drive.names.suffix(6))")
            }
            guard !problems.isEmpty else { continue }
            let way = steps[max(0, index - 6) ... index].compactMap { $0["op"]?.stringValue }.joined(separator: " ")
            XCTFail("#\(index) …\(way)：\(problems.joined(separator: "、"))")
            // 次の手からは、今の記録を元に比べる。
            expected = cell.drive.names
            failures += 1
            if failures >= 8 { break }
        }
    }
}

@MainActor
private final class ScreenLifeCell {
    let drive = ScreenLifeDrive()
    private let window: UIWindow
    private var opened = 0

    init(scene: UIWindowScene) throws {
        let app = try SduiAppDocument.parse(Data("""
        {"version": 1, "tabs": [
          {"id": "a", "label": "A", "icon": "house", "route": "0"}, {"id": "b", "label": "B", "icon": "house", "route": "t"}
        ]}
        """.utf8))
        let drive = drive
        window = UIWindow(windowScene: scene)
        window.rootViewController = UIHostingController(rootView: SduiTabHost(app: app) { entry, navigator in
            let _ = drive.use(navigator, route: entry.route)
            if let document = drive.document(entry.route) { SduiView(document: document) }
        }.sduiActionHandler(drive).sduiDataFetcher(drive))
        window.makeKeyAndVisible()
    }

    func close() {
        window.rootViewController?.dismiss(animated: false)
        window.isHidden = true
        window.rootViewController = nil
    }

    func apply(_ op: String, _ scene: UIWindowScene) throws {
        let latest = try XCTUnwrap(drive.latest)
        switch op {
        case "push", "modal", "sheet":
            opened += 1
            latest.navigate("\(opened)", presentation: op == "push" ? .push() : op == "modal" ? .modal() : .sheet())
        // 閉じる操作は、画面を積むタブの履歴にかける。
        case "back": drive.navigator?.back()
        case "dismiss": drive.navigator?.dismiss()
        case "tabA": latest.navigate("0", presentation: .root)
        case "tabB": latest.navigate("t", presentation: .root)
        // 本当に裏へ回るとテストも止まるので、前面を離れる・戻る知らせだけを送る（StateKeptTests と同じ）。
        case "background": NotificationCenter.default.post(name: UIScene.willDeactivateNotification, object: scene)
        case "foreground": NotificationCenter.default.post(name: UIScene.didActivateNotification, object: scene)
        default: throw TestSetupError("知らない操作：\(op)")
        }
    }

    /// 返事の来ない取得は、出ている画面の分だけが続く（隠れた・閉じた画面の分は取り消す。仕様 11 節）。
    /// 締め切りは、一度でも出た画面（`entered`）で 1 回ずつ走る。
    func problems(_ shown: Set<String>, entered: Set<String>) -> [String] {
        var problems: [String] = []
        let loading = drive.loading.sorted()
        if loading != shown.sorted() { problems.append("取得を続けるのは \(shown.sorted()) のはずが \(loading)") }
        let expiries = drive.expiries.sorted()
        if expiries != entered.sorted() { problems.append("締め切りは \(entered.sorted()) の 1 回ずつのはずが \(expiries)") }
        return problems
    }

    var isSettled: Bool {
        guard var front = window.rootViewController else { return true }
        while let presented = front.presentedViewController { front = presented }
        return !front.isBeingPresented && !front.isBeingDismissed
    }
}

/// 画面ごとの出入りと、続いている取得を記録する。
@MainActor
private final class ScreenLifeDrive: SduiActionHandler, SduiDataFetcher {
    /// 画面を積むタブのもの。
    private(set) var navigator: SduiNavigator?
    /// 最後に描いた画面のもの（開く操作・タブの移動は、どのタブのものからでも選んでいるタブに当たる）。
    private(set) var latest: SduiNavigator?
    private(set) var names: [String] = []
    private(set) var loading: [String] = []
    /// 過ぎている締め切りの `onExpire` が走った画面（画面ごとに、出ている間の 1 回だけ。仕様 1.1 節）。
    private(set) var expiries: [String] = []
    private var documents: [String: SduiDocument] = [:]

    func use(_ navigator: SduiNavigator, route: String) {
        if route != "t" { self.navigator = navigator }
        latest = navigator
    }

    func document(_ route: String) -> SduiDocument? {
        if let known = documents[route] { return known }
        let parsed = try? SduiDocument.parse(Data("""
        {"version": 1, "navigation": {"title": "題"}, "data": {"d": {"request": {"screen": "\(route)"}}},
         "body": {"type": "text", "props": {"text": "画面\(route)"},
          "expiresAt": 0, "onExpire": {"type": "track", "name": "\(route)", "params": {"expired": true}},
          "onAppear": {"type": "track", "name": "\(route) in"}, "onDisappear": {"type": "track", "name": "\(route) out"}}}
        """.utf8))
        documents[route] = parsed
        return parsed
    }

    func fetch(_ request: JsonValue) async throws -> JsonValue {
        let screen = request["screen"]?.stringValue ?? ""
        loading.append(screen)
        defer {
            if let at = loading.firstIndex(of: screen) { loading.remove(at: at) }
        }
        // 取り消されるまで返さない。
        while true { try await Task.sleep(nanoseconds: 3_600_000_000_000) }
    }

    func handle(_ action: SduiAction) async -> SduiActionResult {
        guard case let .track(name, params) = action, let text = name.stringValue else { return .notHandled }
        if params["expired"]?.boolValue == true { expiries.append(text) } else { names.append(text) }
        return .handled()
    }
}
