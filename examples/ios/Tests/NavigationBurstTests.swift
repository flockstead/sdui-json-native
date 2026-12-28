import SduiNative
import SduiNativeCore
import SwiftUI
import UIKit
import XCTest

/// 前の動きを待たずに続けてかけた画面の操作（`back` のすぐ後の `navigate` など）を、共有の表
/// （`schema/samples/navigation-bursts/bursts.json`）の組で確かめる。Android は `SduiNavigationBurstTest` が同じ表を読む。
@MainActor
final class NavigationBurstTests: XCTestCase {
    /// 同時に進める組の数。
    private static let overlap = 4

    /// 同じ順番の中で続ける窓と、動きの途中で続ける窓を、同時に回す。出入りの動きを待つ時間が長いので、組もいくつか同時に進める。
    func testTheTopScreenIsInFront() throws {
        try turnOnAccessibility()
        let scene = try Self.windowScene()
        let cases = try XCTUnwrap(SampleScreens.table("navigation-bursts/bursts.json")["cases"]?.arrayValue)
        XCTAssertGreaterThan(cases.count, 10, "表が読めていない")
        let pairs = (0 ..< Self.overlap).map { _ in ["続けて", "動きの途中"].map { NavigationBurstCell(name: $0, scene: scene) } }
        defer { pairs.joined().forEach { $0.close() } }
        var failures = 0
        for first in stride(from: 0, to: cases.count, by: Self.overlap) {
            let turns = zip(pairs, cases[first ..< min(first + Self.overlap, cases.count)]).map { cells, one in
                NavigationBurstTurn(cells: cells, start: Self.names(one["start"]), ops: Self.names(one["ops"]))
            }
            let cells = turns.flatMap(\.cells)
            for step in 0 ... (turns.map(\.start.count).max() ?? 0) {
                let active = turns.filter { step <= $0.start.count }
                for turn in active {
                    for cell in turn.cells { try cell.apply(step == 0 ? "root" : turn.start[step - 1]) }
                }
                settle(active.flatMap(\.cells))
            }
            for cell in cells { cell.begin() }
            for turn in turns {
                for op in turn.ops { try turn.cells[0].apply(op) }
            }
            for step in 0 ..< (turns.map(\.ops.count).max() ?? 0) {
                for turn in turns where step < turn.ops.count { try turn.cells[1].apply(turn.ops[step]) }
                DeviceFlowTests.wait(seconds: 0.1)
            }
            settle(cells)
            // 待っていた返事が届く。閉じた画面の列は、もう取り消されている。
            for cell in cells { cell.drive.answer() }
            DeviceFlowTests.wait(seconds: 0.1)
            for turn in turns {
                for cell in turn.cells {
                    let problems = cell.problems
                    guard !problems.isEmpty else { continue }
                    XCTFail("\(cell.name) \(turn.start) \(turn.ops)：\(problems.joined(separator: "、"))")
                    failures += 1
                }
            }
            // 閉じた画面の列は、見つけた組でだけ知らせる。
            for cell in cells { cell.drive.forgetLate() }
            // 1 つずれると後ろも続けて落ちうるので、読める数で止める。
            if failures >= 8 { break }
        }
    }

    private static func names(_ value: JsonValue?) -> [String] { (value?.arrayValue ?? []).compactMap(\.stringValue) }

    /// 揃うまで待つ（窓が多く、動きが重なって遅れることがあるので、長めに）。読み上げの木をたどるのは重いので、揃った窓はもう見ない。
    private func settle(_ cells: [NavigationBurstCell]) {
        var pending = cells
        DeviceFlowTests.waitUntil(seconds: 10) {
            pending.removeAll { $0.isSettled && $0.problems.isEmpty }
            return pending.isEmpty
        }
    }
}

/// 表の 1 組と、それをかける窓。
private struct NavigationBurstTurn {
    let cells: [NavigationBurstCell]
    let start: [String]
    let ops: [String]
}

@MainActor
private final class NavigationBurstCell {
    let name: String
    let drive = NavigationBurstDrive()
    private let window: UIWindow
    private var opened = 0
    /// 続けてかける前に出ていた画面。
    private var before: Set<String> = []

    init(name: String, scene: UIWindowScene) {
        self.name = name
        let drive = drive
        window = UIWindow(windowScene: scene)
        window.rootViewController = UIHostingController(rootView: SduiNavigationHost(root: "0") { entry, navigator in
            let _ = drive.navigator = navigator
            NavigationBurstScreen(route: entry.route)
        }.sduiActionHandler(drive).sduiDataFetcher(drive))
        window.makeKeyAndVisible()
        DeviceFlowTests.waitUntil(seconds: 10) { drive.navigator != nil }
    }

    func close() {
        drive.answer()
        window.rootViewController?.dismiss(animated: false)
        window.isHidden = true
        window.rootViewController = nil
    }

    func begin() { before = shown }

    func apply(_ op: String) throws {
        let navigator = try XCTUnwrap(drive.navigator)
        opened += 1
        switch op {
        case "push": navigator.navigate("\(opened)")
        case "modal": navigator.navigate("\(opened)", presentation: .modal())
        case "sheet": navigator.navigate("\(opened)", presentation: .sheet())
        case "root": navigator.navigate("\(opened)", presentation: .root)
        case "back": navigator.back()
        case "dismiss": navigator.dismiss()
        default: throw TestSetupError("知らない操作：\(op)")
        }
    }

    /// いちばん上と、モーダル・シートの下の画面。
    private var shown: Set<String> { Set((drive.navigator?.stack.layers ?? []).compactMap { $0.last?.route }) }

    var problems: [String] {
        let routes = (drive.navigator?.stack.entries ?? []).map(\.route)
        let shown = shown
        var found: [String] = []
        let now = front
        if now != routes.last { found.append("\(routes.last ?? "なし") のはずが \(now)") }
        for route in Set(routes + drive.names.compactMap { $0.split(separator: " ").first.map(String.init) }).sorted() {
            let change = drive.names.filter { $0 == "\(route) in" }.count - drive.names.filter { $0 == "\(route) out" }.count
            let want = shown.contains(route) ? 1 : 0
            // 出ていなかった画面が、描く前に覆われた（まだ出ていないまま）。
            let unseen = want == 1 && route != routes.last && !before.contains(route) && change == 0
            if change != want, !unseen {
                found.append("\(route) の出入りの差が \(change)（\(want) のはず。\(drive.names.filter { $0.hasPrefix("\(route) ") })）")
            }
            if !routes.contains(route), drive.names.contains("\(route) late") { found.append("閉じた画面 \(route) の列が続いた") }
        }
        return found
    }

    var isSettled: Bool {
        guard let root = window.rootViewController else { return true }
        let front = XCTestCase.top(root)
        return !front.isBeingPresented && !front.isBeingDismissed
    }

    /// いちばん手前に出ている画面。
    private var front: String {
        guard let root = window.rootViewController, let view = XCTestCase.top(root).view else { return "窓が無い" }
        var found: Set<String> = []
        for element in AccessibilityTree.elements(in: view) {
            if let label = element.accessibilityLabel, label.hasPrefix("画面"), label.hasSuffix("。") {
                found.insert(String(label.dropFirst(2).dropLast()))
            }
        }
        return found.isEmpty ? "なし" : found.sorted().joined(separator: "+")
    }
}

/// 出入りを数え、返事を待つ列を走らせる画面。
private struct NavigationBurstScreen: View {
    @State private var document: SduiDocument?
    private let route: String

    init(route: String) {
        self.route = route
        _document = State(initialValue: try? SduiDocument.parse(Data("""
        {"version": 1, "navigation": {"title": "題"}, "body": {"type": "column",
          "onAppear": [{"type": "request", "request": {}}, {"type": "track", "name": "\(route) late"}], "children": [
          {"type": "text", "props": {"text": "画面\(route)。"},
           "onAppear": {"type": "track", "name": "\(route) in"}, "onDisappear": {"type": "track", "name": "\(route) out"}}]}}
        """.utf8)))
    }

    var body: some View {
        if let document { SduiView(document: document) }
    }
}

@MainActor
private final class NavigationBurstDrive: SduiActionHandler, SduiDataFetcher {
    var navigator: SduiNavigator?
    private(set) var names: [String] = []
    private var waiting: [CheckedContinuation<JsonValue, any Error>] = []

    /// 待っている返事を全部返す。
    func answer() {
        let ready = waiting
        waiting = []
        ready.forEach { $0.resume(returning: .null) }
    }

    func forgetLate() { names.removeAll { $0.hasSuffix(" late") } }

    func fetch(_: JsonValue) async throws -> JsonValue {
        try await withCheckedThrowingContinuation { waiting.append($0) }
    }

    func handle(_ action: SduiAction) async -> SduiActionResult {
        guard case let .track(name, _) = action, let text = name.stringValue else { return .notHandled }
        // 出ている間に返事が届いた列は、続いてよい。
        if text.hasSuffix(" late"), let entries = navigator?.stack.entries, entries.contains(where: { text == "\($0.route) late" }) { return .handled() }
        names.append(text)
        return .handled()
    }
}
