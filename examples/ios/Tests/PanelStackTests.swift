import SduiNative
import SduiNativeCore
import SwiftUI
import UIKit
import XCTest

/// パネル・積む画面・モーダル・シート・タブを組み合わせて、いちばん手前に出ているものを共有の表
/// （`schema/samples/panel-stack/walks.json`）と比べる。Android は `SduiPanelStackTest` が同じ表を読む。
@MainActor
final class PanelStackTests: XCTestCase {
    /// 下から出るシートと、横から出る引き出しは出し方が違うので、窓を 2 つ作って同じ操作を同時にかける。
    /// 1 つ進むたびに出入りの動きを待つので、道順を最初の画面に戻った所で分け、分けた分も別の窓で同時に進める。
    func testTheFrontIsTheOneInTheTable() throws {
        try turnOnAccessibility()
        let scene = try Self.windowScene()
        let table = try SampleScreens.table("panel-stack/walks.json")
        // iOS は回転で画面を作り直さないので（窓の大きさが変わるだけ。状態の表のテストが見る）、回転の道順（turns）はかけない。
        let steps = try XCTUnwrap(table["steps"]?.arrayValue).enumerated().map { index, step in
            PanelStackStep(index: index, op: step["op"]?.stringValue ?? "", front: step["front"]?.stringValue ?? "")
        }
        XCTAssertGreaterThan(steps.count, 50, "表が読めていない")
        let walks = Self.split(steps)
        XCTAssertEqual(walks.flatMap { $0 }.map(\.index), Array(steps.indices), "分けた道順が元と違う")

        var runs: [PanelStackRun] = []
        defer { runs.forEach { $0.cell.close() } }
        for walk in walks {
            for edge in ["bottom", "start"] { runs.append(PanelStackRun(steps: walk, cell: try PanelStackCell(edge: edge, scene: scene))) }
        }
        for run in runs {
            // 画面が値を待ち始める前に送ると、届かない。
            XCTAssertTrue(
                DeviceFlowTests.waitUntil(seconds: 10) { run.cell.front == "home" && run.cell.drive.isWaiting("home") },
                "\(run.cell.edge)：最初の画面が出ない（\(run.cell.front)）"
            )
        }
        var failures = 0
        for turn in 0 ..< (walks.map(\.count).max() ?? 0) {
            let active = runs.filter { turn < $0.steps.count }
            for run in active { try run.cell.apply(run.steps[turn].op) }
            // 窓が多く、動きが重なって遅れることがあるので、長めに待つ（揃えばすぐ進む）。
            // 読み上げの木をたどるのは重いので、揃った窓はもう見ない（少し待ってから problems が見直す）。
            var pending = active
            DeviceFlowTests.waitUntil(seconds: 10) {
                pending.removeAll { $0.cell.isSettled && $0.isAsWritten(turn) }
                return pending.isEmpty
            }
            DeviceFlowTests.wait(seconds: 0.15)
            for run in active {
                let problems = run.problems(turn)
                guard !problems.isEmpty else { continue }
                let way = run.steps[max(0, turn - 4) ... turn].map(\.op).joined(separator: " ")
                XCTFail("\(run.cell.edge) #\(run.steps[turn].index) …\(way)：\(problems.joined(separator: "、"))")
                failures += 1
            }
            // 1 つずれると後ろも続けて落ちるので、読める数で止める。
            if failures >= 8 { break }
        }
        // 最後の操作の後から遅れて届く知らせと、遅れて起きる出入り（途中で止めたときは、進んでいない道順があるので見ない）。
        DeviceFlowTests.wait(seconds: 1)
        for run in runs where failures < 8 && !run.isAsWritten(run.steps.count - 1) {
            XCTFail("\(run.cell.edge) #\(run.steps.last?.index ?? 0)：最後の操作の後で様子が変わった（\(run.cell.front)、パネル \(run.cell.drive.shownPanels)）")
        }
        for run in runs where run.cell.drive.dismissals != run.dismissals {
            XCTFail("\(run.cell.edge) #\(run.steps.last?.index ?? 0)：最後の操作の後で、利用者が閉じていないのに onDismiss が走った")
        }
    }

    /// 分けた 1 つの道順の長さの目安。
    private static let longest = 40

    /// 道順を、`front` が `home` の所（パネルも積んだ画面も無く、開いた直後と同じ様子）で分ける。
    private static func split(_ steps: [PanelStackStep]) -> [[PanelStackStep]] {
        var walks: [[PanelStackStep]] = [[]]
        var ahead: [PanelStackStep] = []
        for step in steps {
            ahead.append(step)
            guard step.front == "home" || step.index == steps.count - 1 else { continue }
            if let last = walks.last, !last.isEmpty, last.count + ahead.count > longest { walks.append([]) }
            walks[walks.count - 1] += ahead
            ahead = []
        }
        return walks
    }
}

/// 表の 1 つの操作と、その後でいちばん手前に出るもの。
private struct PanelStackStep {
    let index: Int
    let op: String
    let front: String
}

/// 1 つの窓で進める道順。
@MainActor
private final class PanelStackRun {
    let steps: [PanelStackStep]
    let cell: PanelStackCell
    /// ここまでに走った onDismiss の数。
    private(set) var dismissals = 0

    init(steps: [PanelStackStep], cell: PanelStackCell) {
        self.steps = steps
        self.cell = cell
    }

    /// 出ているはずのパネルの数。上に積んだ画面が無ければ、中身が出た回数と消えた回数の差が、出ているかどうかと同じ。
    private func panels(_ turn: Int) -> Int? { ["home": 0, "tab": 0, "panel": 1][steps[turn].front] }

    func isAsWritten(_ turn: Int) -> Bool {
        let panels = panels(turn)
        return cell.front == steps[turn].front && (panels == nil || cell.drive.shownPanels == panels)
    }

    func problems(_ turn: Int) -> [String] {
        let front = cell.front
        let last = cell.drive.names.suffix(6).joined(separator: "・")
        var problems = front == steps[turn].front ? [] : ["\(steps[turn].front) のはずが \(front)"]
        if let panels = panels(turn), cell.drive.shownPanels != panels {
            problems.append("出入りの数が合わない（\(cell.drive.shownPanels)。最後は \(last)）")
        }
        // 操作はどれも利用者がパネルを閉じるものではない。
        if cell.drive.dismissals != dismissals { problems.append("利用者が閉じていないのに onDismiss が走った（最後は \(last)）") }
        dismissals = cell.drive.dismissals
        return problems
    }
}

/// 1 つの辺のパネルの画面を、タブに出す窓。
@MainActor
private final class PanelStackCell {
    let edge: String
    let drive = PanelStackDrive()
    private let window: UIWindow

    private static let names = [
        "最初の画面": "home", "パネル": "panel", "別の画面": "other", "別の画面のパネル": "otherPanel", "別のタブ": "tab",
    ]

    init(edge: String, scene: UIWindowScene) throws {
        self.edge = edge
        let app = try SduiAppDocument.parse(Data("""
        {"version": 1, "tabs": [
          {"id": "a", "label": "A", "icon": "house", "route": "home"}, {"id": "b", "label": "B", "icon": "house", "route": "tab"}
        ]}
        """.utf8))
        let home = try Self.screen("home", text: "最初の画面", panel: "パネル", edge: edge)
        let other = try Self.screen("other", text: "別の画面", panel: "別の画面のパネル", edge: edge)
        let tab = try SduiDocument.parse(Data(#"{"version": 1, "body": {"type": "text", "props": {"text": "別のタブ"}}}"#.utf8))
        let drive = drive
        window = UIWindow(windowScene: scene)
        window.rootViewController = UIHostingController(rootView: SduiTabHost(app: app) { entry, navigator in
            let _ = drive.navigator = navigator
            SduiView(document: entry.route == "home" ? home : entry.route == "tab" ? tab : other)
        }.sduiActionHandler(drive).sduiDataFetcher(drive))
        window.makeKeyAndVisible()
    }

    func close() {
        drive.finish()
        window.rootViewController?.dismiss(animated: false)
        window.isHidden = true
        window.rootViewController = nil
    }

    /// `text` とパネルの画面。テストが値を送るたびに、パネルの `bind` を書く。
    private static func screen(_ name: String, text: String, panel: String, edge: String) throws -> SduiDocument {
        let write = """
        {"type": "request", "request": {"to": "\(name)"}, "onSuccess": {"type": "setState", "path": "open", "value": "${result}"}}
        """
        let document = try SduiDocument.parse(Data("""
        {"version": 1, "state": {"open": false}, "navigation": {"title": "題"}, "body": {"type": "column",
         "onAppear": [\(Array(repeating: write, count: 200).joined(separator: ", "))], "children": [
          {"type": "text", "props": {"text": "\(text)"}},
          {"type": "panel", "props": {"bind": "open", "edge": "\(edge)"}, "onDismiss": {"type": "track", "name": "\(name) dismiss"},
           "onAppear": {"type": "track", "name": "\(name) in"}, "onDisappear": {"type": "track", "name": "\(name) out"},
           "children": [{"type": "text", "props": {"text": "\(panel)"}}]}
        ]}}
        """.utf8))
        guard document.issues.isEmpty else { throw TestSetupError("\(document.issues)") }
        return document
    }

    func apply(_ op: String) throws {
        let navigator = try XCTUnwrap(drive.navigator)
        switch op {
        case "open", "close": drive.send(.bool(op == "open"), to: "home")
        case "openOther", "closeOther": drive.send(.bool(op == "openOther"), to: "other")
        case "push": navigator.navigate("other")
        case "modal": navigator.navigate("other", presentation: .modal())
        case "sheet": navigator.navigate("other", presentation: .sheet())
        case "back": navigator.back()
        case "tabA": navigator.navigate("home", presentation: .root)
        case "tabB": navigator.navigate("tab", presentation: .root)
        default: throw TestSetupError("知らない操作：\(op)")
        }
    }

    var isSettled: Bool {
        guard let root = window.rootViewController else { return true }
        let front = XCTestCase.top(root)
        return !front.isBeingPresented && !front.isBeingDismissed
    }

    /// いちばん上に出ているもの。
    var front: String {
        guard let root = window.rootViewController, let view = XCTestCase.top(root).view else { return "窓が無い" }
        var found: Set<String> = []
        for element in AccessibilityTree.elements(in: view) {
            if let label = element.accessibilityLabel, let name = Self.names[label] { found.insert(name) }
        }
        return found.isEmpty ? "なし" : found.sorted().joined(separator: "+")
    }
}

/// パネルの `bind` に書く値を画面に送る。閉じた画面に残った列も待っているので、待っている全部に届ける。
@MainActor
private final class PanelStackDrive: SduiActionHandler, SduiDataFetcher {
    var navigator: SduiNavigator?
    private(set) var names: [String] = []
    private var waiting: [(to: String, continuation: CheckedContinuation<JsonValue, any Error>)] = []

    /// 最初の画面の、出ているパネルの数。
    var shownPanels: Int { names.filter { $0 == "home in" }.count - names.filter { $0 == "home out" }.count }

    /// 走った onDismiss の数。
    var dismissals: Int { names.filter { $0.hasSuffix("dismiss") }.count }

    /// `name` の画面が、次の値を待っているか。
    func isWaiting(_ name: String) -> Bool { waiting.contains { $0.to == name } }

    func send(_ value: JsonValue, to name: String) {
        let ready = waiting.filter { $0.to == name }
        waiting.removeAll { $0.to == name }
        ready.forEach { $0.continuation.resume(returning: value) }
    }

    func finish() {
        waiting.forEach { $0.continuation.resume(throwing: CancellationError()) }
        waiting = []
    }

    func fetch(_ request: JsonValue) async throws -> JsonValue {
        let name = request["to"]?.stringValue ?? ""
        return try await withCheckedThrowingContinuation { waiting.append((name, $0)) }
    }

    func handle(_ action: SduiAction) async -> SduiActionResult {
        guard case let .track(name, _) = action, let text = name.stringValue else { return .notHandled }
        names.append(text)
        return .handled()
    }
}
