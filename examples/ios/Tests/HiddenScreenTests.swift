import SduiNative
import SduiNativeCore
import SwiftUI
import UIKit
import XCTest

/// 見えなくなった画面が、見えない間に何をしてよいか。Android の `SduiHiddenScreenTest` と同じ表
/// `schema/samples/hidden/table.json` を読む。動くものを足したら、テストでなく表に 1 行足す。
///
/// 取得し直す間隔を本当に待つので、行と隠し方の組ごとに小さな窓を 1 つ作り、全部を同時に出して 1 回だけ待つ（間隔は表の
/// 30 秒の代わりに下限の 5 秒にする）。
@MainActor
final class HiddenScreenTests: XCTestCase {
    /// 取得し直す間隔（下限の 5 秒）が必ず 1 回は来る長さ。
    private static let interval: TimeInterval = 7

    func testHiddenScreensDoOnlyWhatTheTableSays() throws {
        try turnOnAccessibility()
        let scene = try Self.windowScene()
        let table = try SampleScreens.table("hidden/table.json")
        let rows = try XCTUnwrap(table["rows"]?.arrayValue).map(HiddenRow.init)
        let known: Set<String> = ["tab", "modal", "sheet", "push", "background", "modalTab"]
        XCTAssertEqual(Set(try XCTUnwrap(table["ops"]?.objectValue).keys), known, "知らない隠し方がある")
        XCTAssertGreaterThan(rows.count, 5, "表が読めていない")

        // iOS のモーダルはタブのバーを覆うので、開いたまま別のタブを選ぶこと（modalTab）は無い。
        let ops = ["shown", "tab", "modal", "sheet", "push"]
        let together = rows.filter { !$0.takesFocus }
        try check(together.flatMap { row in ops.map { (row, $0) } }, seconds: Self.interval, scene)
        // 前面を離れる知らせはシーンの全部の窓に届くので、分けて回す。知らせは作り物なので、待つ間に OS が本物の「前面に戻った」を
        // 送ると、画面は正しく動き出す（裏にいる前提が崩れる）。そのときは初めからやり直す。
        var activated = false
        for _ in 0..<3 {
            activated = try check(together.map { ($0, "background") }, seconds: Self.interval, scene)
            if !activated { break }
        }
        XCTAssertFalse(activated, "待つ間に、OS が何度もアプリを前面に戻した")
        // フォーカスは手前の窓だけが取れる。
        for row in rows where row.takesFocus {
            for op in ops { try check([(row, op)], seconds: 1.5, scene) }
        }
    }

    /// 隠して待ち、印が表のとおりかを見る。隠している間に OS がアプリを前面に戻したら、見ずに真を返す（`background` だけ）。
    @discardableResult
    private func check(_ cases: [(row: HiddenRow, op: String)], seconds: TimeInterval, _ scene: UIWindowScene) throws -> Bool {
        let cells = try cases.filter { !$0.row.open.contains($0.op) }.map { try HiddenCell(row: $0.row, op: $0.op, scene: scene) }
        defer { cells.forEach { $0.close() } }
        for cell in cells where !DeviceFlowTests.waitUntil(seconds: 10, { cell.press == nil || cell.button != nil }) {
            XCTFail("\(cell.title)：画面が出ない")
        }
        DeviceFlowTests.wait(seconds: 0.5)
        for cell in cells where cell.press != nil {
            XCTAssertTrue(cell.button?.accessibilityActivate() ?? false, "\(cell.title)：ボタンを押せない")
        }
        XCTAssertTrue(DeviceFlowTests.waitUntil(seconds: 3) { cells.allSatisfy { $0.press == nil || $0.drive.isWaiting } }, "返事を待っていない")

        cells.forEach { $0.hide(scene) }
        let activity = cells.contains { $0.op == "background" } ? ActivationWatch(center: .default) : nil
        for cell in cells where !DeviceFlowTests.waitUntil(seconds: 10, { cell.isHidden }) { XCTFail("\(cell.title)：隠れない") }
        DeviceFlowTests.wait(seconds: 0.8)
        // 隠したことが画面のモデルに届くまで待つ（混んだ Mac では、0.8 秒が 1 回の描画で過ぎることがある）。
        settle()
        cells.forEach { $0.drive.reply() }
        // 隠す前から届いていたものは数えない。返事の後に起きたことだけを見る。
        cells.forEach { $0.drive.events = [] }
        let hiddenAt = Date()
        DeviceFlowTests.wait(seconds: seconds)
        if let activity, activity.count > 0 { return true }
        for cell in cells {
            let expected = cell.op == "shown" || cell.row.during.contains(cell.op)
            XCTAssertEqual(cell.didMark, expected, "\(cell.title)：\(cell.op == "shown" ? "隠さなければ起きる" : "見えない間")（\(cell.drive.log(since: hiddenAt))）")
            cell.drive.events = []
        }

        let hidden = cells.filter { $0.op != "shown" }
        guard !hidden.isEmpty else { return false }
        hidden.forEach { $0.comeBack(scene) }
        DeviceFlowTests.wait(seconds: seconds + 0.8)
        for cell in hidden {
            XCTAssertEqual(cell.didMark, cell.row.after.contains(cell.op), "\(cell.title)：戻った後（\(cell.drive.events)）")
        }
        return false
    }

    /// 走る列が空くまで待つ（続けて 5 回、短い待ちが遅れずに戻る）。空かないままでも、遅さだけでは落とさず先へ進む。
    private func settle() {
        var quick = 0
        let deadline = Date().addingTimeInterval(20)
        while quick < 5, Date() < deadline {
            let start = Date()
            DeviceFlowTests.wait(seconds: 0.05)
            quick = Date().timeIntervalSince(start) < 0.15 ? quick + 1 : 0
        }
    }
}

/// 作った後に OS が送った「前面に戻った」の数。
@MainActor
private final class ActivationWatch: NSObject {
    private(set) var count = 0

    init(center: NotificationCenter) {
        super.init()
        center.addObserver(self, selector: #selector(activated), name: UIScene.didActivateNotification, object: nil)
        center.addObserver(self, selector: #selector(activated), name: UIApplication.didBecomeActiveNotification, object: nil)
    }

    @objc private func activated() { count += 1 }
}

/// 表の 1 行。
private struct HiddenRow {
    let name: String
    let during: [String]
    let after: [String]
    let open: [String]
    let mark: String
    let press: String?
    let screen: JsonValue

    var takesFocus: Bool { mark == "focus" }

    init(_ json: JsonValue) throws {
        func names(_ key: String) -> [String] { (json[key]?.arrayValue ?? []).compactMap(\.stringValue) }
        name = "\(json["id"]?.stringValue ?? "?")（\(json["name"]?.stringValue ?? "")）"
        during = names("during")
        after = names("after")
        open = names("open")
        mark = try XCTUnwrap(json["mark"]?.stringValue)
        press = json["press"]?.stringValue
        let text = try XCTUnwrap(json["screen"]).canonicalJSON.replacingOccurrences(of: #""refreshInterval":30"#, with: #""refreshInterval":5"#)
        screen = try JsonValue.parse(text)
    }
}

/// 表の 1 行の画面をタブに出し、1 つの隠し方をかける小さな窓。
@MainActor
private final class HiddenCell {
    let row: HiddenRow
    let op: String
    let drive = HiddenDrive()
    private let window: UIWindow

    var title: String { "\(row.name) \(op)" }
    var press: String? { row.press }
    var button: NSObject? { row.press.flatMap { AccessibilityTree.element(labeled: $0, in: window) } }

    /// 表の印が起きたか。
    var didMark: Bool { row.takesFocus ? Self.hasFocus(window) : drive.events.contains(row.mark) }

    /// 隠し終えたか（上に開いた画面・移った先のタブが出たか）。
    var isHidden: Bool { op == "shown" || op == "background" || drive.shown.contains(op == "tab" ? "b" : "m") }

    init(row: HiddenRow, op: String, scene: UIWindowScene) throws {
        self.row = row
        self.op = op
        let app = try SduiAppDocument.parse(Data("""
        {"version": 1, "tabTransition": "none", "tabs": [
          {"id": "a", "label": "TabA", "icon": "house", "route": "a"}, {"id": "b", "label": "TabB", "icon": "house", "route": "b"}
        ]}
        """.utf8))
        var screens = ["a": try SduiDocument.parse(Data(row.screen.canonicalJSON.utf8))]
        for route in ["b", "m"] {
            screens[route] = try SduiDocument.parse(Data("""
            {"version": 1, "body": {"type": "text", "props": {"text": "\(route)"}, "onAppear": {"type": "track", "name": "in \(route)"}}}
            """.utf8))
        }
        if let issues = screens["a"]?.issues, !issues.isEmpty { throw TestSetupError("\(row.name)：\(issues)") }
        let documents = screens
        let drive = drive
        window = UIWindow(windowScene: scene)
        window.frame = CGRect(x: 0, y: 0, width: 400, height: 600)
        window.rootViewController = UIHostingController(rootView: SduiTabHost(app: app) { entry, navigator in
            let _ = drive.navigator = navigator
            if let document = documents[entry.route] { SduiView(document: document) }
        }.sduiActionHandler(drive).sduiDataFetcher(drive))
        window.makeKeyAndVisible()
    }

    func hide(_ scene: UIWindowScene) {
        switch op {
        case "tab": drive.navigator?.navigate("b", presentation: .root)
        case "modal": drive.navigator?.navigate("m", presentation: .modal())
        case "sheet": drive.navigator?.navigate("m", presentation: .sheet())
        case "push": drive.navigator?.navigate("m")
        case "background": NotificationCenter.default.post(name: UIScene.willDeactivateNotification, object: scene)
        default: break
        }
    }

    func comeBack(_ scene: UIWindowScene) {
        switch op {
        case "tab": drive.navigator?.navigate("a", presentation: .root)
        case "background": NotificationCenter.default.post(name: UIScene.didActivateNotification, object: scene)
        default: drive.navigator?.back()
        }
    }

    func close() {
        drive.reply()
        window.rootViewController?.dismiss(animated: false)
        window.isHidden = true
        window.rootViewController = nil
    }

    private static func hasFocus(_ view: UIView) -> Bool {
        (view is UITextField || view is UITextView) && view.isFirstResponder || view.subviews.contains { hasFocus($0) }
    }
}

/// 起きたこと（`track` の名前と `fetch <path>`）を書きためる。`slow` の返事は、テストが返すまで待たせる。
@MainActor
private final class HiddenDrive: SduiActionHandler, SduiDataFetcher {
    var navigator: SduiNavigator?
    var events: [String] = [] {
        didSet { if events.count > oldValue.count { times.append(Date()) } else { times = [] } }
    }
    private var times: [Date] = []
    /// 出た、ほかの画面。
    private(set) var shown: Set<String> = []
    private var waiting: [CheckedContinuation<JsonValue, any Error>] = []

    var isWaiting: Bool { !waiting.isEmpty }

    /// 起きたことと、`start` からの秒数（失敗の知らせに書く）。
    func log(since start: Date) -> String {
        zip(events, times).map { "\($0) \(String(format: "%.1f", $1.timeIntervalSince(start))) 秒" }.joined(separator: "、")
    }

    func reply() {
        waiting.forEach { $0.resume(returning: .string("ok")) }
        waiting = []
    }

    func fetch(_ request: JsonValue) async throws -> JsonValue {
        let path = request["path"]?.stringValue ?? ""
        events.append("fetch \(path)")
        guard path == "slow" else { return .string("ok") }
        return try await withCheckedThrowingContinuation { waiting.append($0) }
    }

    func handle(_ action: SduiAction) async -> SduiActionResult {
        guard case let .track(name, _) = action, let text = name.stringValue else { return .notHandled }
        if text.hasPrefix("in ") { shown.insert(String(text.dropFirst(3))) } else { events.append(text) }
        return .handled()
    }
}
