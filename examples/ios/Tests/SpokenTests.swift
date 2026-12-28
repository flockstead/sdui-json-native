@_spi(Renderer) import SduiNative
@_spi(Renderer) import SduiNativeCore
import SwiftUI
import UIKit
import XCTest

/// 部品ごとに、読み上げの名前・役割・印と、使えないときに押せない・打てない・イベントが走らないこと（両 OS で共通の表
/// `schema/samples/spoken/table.json`。Android は `SduiSpokenTest`）。テストから指は作れないので、読み上げの操作と、入力欄の入り口を使う。
///
/// 行ごとに窓を 1 つ作り、全部を同時に出して、落ち着くのを 1 回だけ待つ。
@MainActor
final class SpokenTests: XCTestCase {
    func testEveryComponentIsReadAndStopsWhenItCannotBeUsed() throws {
        try turnOnAccessibility()
        let scene = try Self.windowScene()
        let rows = try SpokenRow.read()
        var failures = try checkUsable(rows, scene)
        for way in ["disabled", "bind", "range"] {
            failures += try checkUnusable(rows.filter { $0.unusable.contains(way) }, way, scene)
        }
        for row in rows where row.unusable.contains("held") { failures += try checkHeld(row, scene) }
        XCTAssertEqual(failures, [], "\n" + failures.joined(separator: "\n"))
    }

    /// 使えるとき：読み方が表のとおりで、触ると表のイベントが走る。
    private func checkUsable(_ rows: [SpokenRow], _ scene: UIWindowScene) throws -> [String] {
        let cells = try show(rows, way: nil, scene)
        defer { cells.forEach { $0.close() } }
        var failures = cells.compactMap { $0.mismatch($0.row.name, $0.row.reads) }
        for cell in cells {
            for step in cell.row.use {
                if let problem = cell.touch(step) { failures.append("\(cell.row.name)：触れない（\(problem)）") }
                DeviceFlowTests.wait(seconds: 0.1)
            }
        }
        DeviceFlowTests.waitUntil(seconds: 3) { cells.allSatisfy { $0.log.names == $0.row.fires } }
        // 遅れて走る余分なイベント（まわりのカードの onTap など）。
        DeviceFlowTests.wait(seconds: 0.3)
        for cell in cells where cell.log.names != cell.row.fires {
            failures.append("\(cell.row.name)：触ったときのイベント：\(cell.log.names)（期待 \(cell.row.fires)）")
        }
        return failures
    }

    /// 初めから使えないとき：使えない印が付き、触っても何も走らず、何も変わらない。
    private func checkUnusable(_ rows: [SpokenRow], _ way: String, _ scene: UIWindowScene) throws -> [String] {
        let cells = try show(rows, way: way, scene)
        defer { cells.forEach { $0.close() } }
        var failures: [String] = []
        let before = cells.map { $0.read() }
        for (cell, was) in zip(cells, before) {
            let name = "\(cell.row.name)（\(way)）"
            if way == "disabled", let problem = cell.mismatch(name, cell.row.stopped) { failures.append(problem) }
            // `bind` が無いときは、値は初めの値になるので、操作のできる要素が残っていないかだけを見る。
            let usable = was.filter { !$0.disabled && $0.role != nil }.count
            let allowed = cell.row.stopped.filter { !$0.disabled && $0.role != nil }.count
            if usable != allowed { failures.append("\(name)：使えない印が無い：\(was)") }
            let steps = way == "bind" ? cell.row.unbound : cell.row.use
            if let step = steps.first, let problem = cell.touch(step, usable: false) { failures.append("\(name)：\(problem)") }
            for step in steps.dropFirst() { _ = cell.touch(step, usable: false) }
        }
        DeviceFlowTests.wait(seconds: 0.5)
        for (cell, was) in zip(cells, before) {
            let name = "\(cell.row.name)（\(way)）"
            if !cell.log.names.isEmpty { failures.append("\(name)：使えないのに走った：\(cell.log.names)") }
            let now = cell.read()
            if now != was { failures.append("\(name)：使えないのに変わった：\(was) → \(now)") }
            if cell.field.map(SpokenCell.isUsable) == true { failures.append("\(name)：使えない欄に打てる") }
            if cell.window.rootViewController?.presentedViewController != nil { failures.append("\(name)：使えないのに開いた") }
        }
        return failures
    }

    /// シートを開いた・欄を選んだところで使えなくする（送信中など）。シートは閉じ、欄は打てなくなる。
    private func checkHeld(_ row: SpokenRow, _ scene: UIWindowScene) throws -> [String] {
        // OS のメニューは、テストから開けない。
        guard let step = row.use.first else { return [] }
        let name = "\(row.name)（held）"
        let cells = try show([row], way: "held", scene)
        let cell = cells[0]
        defer { cell.close() }
        cell.window.makeKeyAndVisible()
        let root = cell.window.rootViewController
        if step["type"] != nil {
            guard let field = cell.field, SpokenCell.isUsable(field), field.becomeFirstResponder() else { return ["\(name)：欄を選べない"] }
        } else {
            _ = cell.touch(step)
            guard DeviceFlowTests.waitUntil(seconds: 5, { root?.presentedViewController?.isBeingPresented == false }) else {
                return ["\(name)：開かない"]
            }
        }
        DeviceFlowTests.wait(seconds: 0.5)
        cell.host.stopped = true
        var failures: [String] = []
        if !DeviceFlowTests.waitUntil(seconds: 5, { cell.field?.isFirstResponder != true }) { failures.append("\(name)：使えない欄を選んだまま") }
        if !DeviceFlowTests.waitUntil(seconds: 5, { root?.presentedViewController == nil }) { failures.append("\(name)：開いたまま") }
        if let problem = cell.mismatch(name, row.stopped) { failures.append(problem) }
        if !cell.log.names.isEmpty { failures.append("\(name)：使えないのに走った：\(cell.log.names)") }
        return failures
    }

    private func show(_ rows: [SpokenRow], way: String?, _ scene: UIWindowScene) throws -> [SpokenCell] {
        var cells: [SpokenCell] = []
        do {
            for row in rows { cells.append(try SpokenCell(row: row, way: way, scene: scene)) }
        } catch {
            cells.forEach { $0.close() }
            throw error
        }
        DeviceFlowTests.waitUntil(seconds: 5) { cells.allSatisfy { !$0.read().isEmpty } }
        DeviceFlowTests.wait(seconds: 0.5)
        cells.forEach { $0.log.names = [] }
        return cells
    }
}

/// 表の 1 行の画面を出す窓。
@MainActor
private final class SpokenCell {
    let row: SpokenRow
    let window: UIWindow
    let log = SpokenLog()
    let host = SpokenHost()

    init(row: SpokenRow, way: String?, scene: UIWindowScene) throws {
        self.row = row
        let screen = try way.map { try SpokenRow.unusable(row.screen, $0) } ?? row.screen
        let document = try SduiDocument.parse(Data(screen.canonicalJSON.utf8))
        guard document.issues.isEmpty else { throw TestSetupError("\(row.name)：\(document.issues)") }
        window = UIWindow(windowScene: scene)
        window.frame = CGRect(x: 0, y: 0, width: 400, height: 800)
        window.rootViewController = UIHostingController(rootView: SpokenScreen(host: host, document: document).sduiConfiguration(
            SduiConfiguration(dataFetcher: log, actionHandler: log)
        ))
        window.isHidden = false
    }

    func close() {
        window.endEditing(true)
        window.isHidden = true
        window.rootViewController = nil
    }

    /// 窓に出ている読み上げの要素を、出る順に。要素の中の部品（入力欄の placeholder など）は、読み上げと同じく見ない。
    private var elements: [NSObject] {
        var found: [NSObject] = []
        var seen: Set<ObjectIdentifier> = []
        func visit(_ node: NSObject) {
            guard seen.count < 10_000, seen.insert(ObjectIdentifier(node)).inserted else { return }
            if let view = node as? UIView, view.isHidden || view.accessibilityElementsHidden { return }
            if node.isAccessibilityElement {
                let frame = node.accessibilityFrame
                if !frame.isEmpty, frame.intersects(window.frame) { found.append(node) }
                return
            }
            if let children = node.accessibilityElements as? [NSObject], !children.isEmpty {
                for child in children { visit(child) }
                return
            }
            let count = node.accessibilityElementCount()
            if count != NSNotFound, count > 0 {
                for child in (0 ..< count).compactMap({ node.accessibilityElement(at: $0) as? NSObject }) { visit(child) }
            } else if let view = node as? UIView {
                for child in view.subviews { visit(child) }
            }
        }
        visit(window)
        return found
    }

    func read() -> [Spoken] { elements.map(Spoken.init(element:)) }

    /// 読み方が `expected` と違えば、その説明。
    func mismatch(_ name: String, _ expected: [Spoken]) -> String? {
        let actual = read()
        if row.some {
            let missing = expected.filter { read in !actual.contains { $0.matches(read) } }
            let near = actual.filter { element in missing.contains { $0.name == element.name } }
            return missing.isEmpty ? nil : "\(name)\n    期待 \(missing)\n    実際 \(near.isEmpty ? actual : near)"
        }
        let same = actual.count == expected.count && zip(actual, expected).allSatisfy { $0.matches($1) }
        return same ? nil : "\(name)\n    期待 \(expected)\n    実際 \(actual)"
    }

    var field: UIView? {
        var stack: [UIView] = [window]
        while let view = stack.popLast() {
            if view is UITextField || view is UITextView { return view }
            stack.append(contentsOf: view.subviews)
        }
        return nil
    }

    /// 利用者が打てる欄か。使えない欄も、コードからは入力を始められてしまうので、始められたかでは分からない。
    static func isUsable(_ field: UIView) -> Bool {
        guard field.isUserInteractionEnabled else { return false }
        if let text = field as? UITextView { return text.isEditable }
        return (field as? UITextField)?.isEnabled == true
    }

    /// 表の触り方を 1 つ行う。触る相手が無ければ理由を返す（何も起きないことは、後で見る）。
    func touch(_ step: JsonValue, usable: Bool = true) -> String? {
        if let text = step["tap"]?.stringValue {
            guard let element = elements.first(where: { $0.accessibilityLabel?.contains(text) == true }) else { return "「\(text)」が無い" }
            _ = element.accessibilityActivate()
            return nil
        }
        if let index = step["increment"]?.numberValue {
            let sliders = elements.filter { $0.accessibilityTraits.contains(.adjustable) }
            // 使えない slider は、増やす操作ごと無くなってもよい。
            guard sliders.indices.contains(Int(index)) else { return usable ? "増やせる部品が無い" : nil }
            sliders[Int(index)].accessibilityIncrement()
            return nil
        }
        if let text = step["type"]?.stringValue {
            guard let field else { return "入力欄が無い" }
            guard usable else { return nil }
            window.makeKeyAndVisible()
            guard Self.isUsable(field), field.becomeFirstResponder() else { return "入力欄を選べない" }
            (field as? UIKeyInput)?.insertText(text)
            window.endEditing(true)
            return nil
        }
        return "知らない触り方：\(step)"
    }
}

/// 部品を後から使えなくする印（`env.stopped`）を、出している画面に渡す。
private final class SpokenHost: ObservableObject {
    @Published var stopped = false
}

private struct SpokenScreen: View {
    @ObservedObject var host: SpokenHost
    let document: SduiDocument

    var body: some View { SduiView(document: document, env: ["stopped": .bool(host.stopped)]) }
}

@MainActor
private final class SpokenLog: SduiActionHandler, SduiDataFetcher {
    var names: [String] = []

    func handle(_ action: SduiAction) async -> SduiActionResult {
        if case let .track(name, _) = action, let text = name.stringValue { names.append(text) }
        return .handled()
    }

    func fetch(_ request: JsonValue) async throws -> JsonValue { "値" }
}

/// 読み上げる 1 つの要素。役割は、表の名前（Android の役割）を iOS が読む役割に写してから比べる。
private struct Spoken: Equatable, CustomStringConvertible {
    var name: String
    var role: String?
    var header = false
    var selected = false
    var disabled = false
    var on: Bool?
    var value: String?
    var actions: [String] = []
    /// OS が端末の言語の言葉を足すので、名前と値を比べない（期待の側だけに付く）。
    var anyWords = false

    @MainActor
    init(element: NSObject) {
        let traits = element.accessibilityTraits
        let label = element.accessibilityLabel ?? ""
        let spoken = element.accessibilityValue.flatMap { $0.isEmpty ? nil : $0 }
        // まとめた要素の名前は、OS が「, 」か改行でつなぐ。
        name = Self.joined(label)
        header = traits.contains(.header)
        selected = traits.contains(.selected)
        disabled = traits.contains(.notEnabled)
        actions = element.accessibilityCustomActions?.map(\.name) ?? []
        var toggles = false
        if #available(iOS 17.0, *) { toggles = traits.contains(.toggleButton) }
        if let field = element as? UITextField {
            role = "textField"
            // 名前の無い空の欄は、OS が placeholder を読む。
            if field.text?.isEmpty == false { value = spoken } else if name.isEmpty { name = field.placeholder ?? "" }
        } else if element is UITextView {
            role = "textField"
            value = spoken
        } else if traits.contains(.adjustable) {
            role = "slider"
            value = spoken
        } else if toggles {
            role = "toggle"
            // OS のスイッチは値（1・0）、checkbox は選択中の印で読む。
            switch spoken {
            case nil: on = selected
            case "1"?: on = true
            case "0"?: on = false
            case let words?: value = words
            }
            selected = false
        } else if traits.contains(.button) {
            role = "button"
            value = spoken
        } else if traits.contains(.image) {
            role = "image"
        } else if traits.contains(.updatesFrequently) || spoken?.hasSuffix("%") == true {
            role = "progress"
            value = spoken
        }
    }

    init(json: JsonValue) {
        let own = json["ios"]
        func of(_ key: String) -> JsonValue? { own?[key] ?? json[key] }
        name = Self.joined(of("name")?.stringValue ?? "")
        anyWords = of("anyWords") == true
        switch of("role")?.stringValue {
        case "switch"?, "checkbox"?: role = "toggle"
        case "picker"?: role = "button"
        case let other: role = other
        }
        header = of("header") == true
        selected = of("selected") == true
        disabled = of("disabled") == true
        on = of("on")?.boolValue
        value = of("value")?.stringValue
        actions = of("actions")?.arrayValue?.compactMap(\.stringValue) ?? []
    }

    private static func joined(_ name: String) -> String {
        name.replacingOccurrences(of: ", ", with: " ").replacingOccurrences(of: "\n", with: " ")
    }

    func matches(_ expected: Spoken) -> Bool {
        var wanted = expected
        if wanted.anyWords { (wanted.name, wanted.value, wanted.anyWords) = (name, value, false) }
        return self == wanted
    }

    var description: String {
        var parts = ["「\(name)」"]
        if let role { parts.append(role) }
        if header { parts.append("見出し") }
        if selected { parts.append("選択中") }
        if disabled { parts.append("使えない") }
        if let on { parts.append("on=\(on)") }
        if let value { parts.append("値=\(value)") }
        if !actions.isEmpty { parts.append("\(actions)") }
        return parts.joined(separator: " ")
    }
}

private struct SpokenRow {
    let name: String
    let screen: JsonValue
    let reads: [Spoken]
    /// 使えないときの読み方（まわりの部品（`outside`）は使えるまま）。
    let stopped: [Spoken]
    /// 全部ではなく、`reads` の要素が出ていることだけを見るか。
    let some: Bool
    let use: [JsonValue]
    /// `bind` が無いときに触る順（値の代わりに placeholder が出る部品は、押す名前が変わる）。
    let unbound: [JsonValue]
    let fires: [String]
    let unusable: [String]

    private init(json: JsonValue) throws {
        let own = json["ios"]
        func list(_ key: String) -> [JsonValue] { (own?[key] ?? json[key])?.arrayValue ?? [] }
        guard let name = json["name"]?.stringValue, let screen = json["screen"] else { throw TestSetupError("name・screen が無い：\(json)") }
        self.name = name
        self.screen = screen
        let items = list("reads").filter { $0["ios"]?["skip"] == nil }
        reads = items.map(Spoken.init(json:))
        stopped = items.map { item in
            var read = Spoken(json: item)
            if item["outside"] != true { read.disabled = true }
            return read
        }
        some = (own?["some"] ?? json["some"]) == true
        use = list("use")
        unbound = use.isEmpty || json["unbound"] == nil ? use : list("unbound")
        fires = list("fires").compactMap(\.stringValue)
        unusable = list("unusable").compactMap(\.stringValue)
    }

    static func read() throws -> [SpokenRow] {
        let rows = try SampleScreens.table("spoken/table.json")["rows"]?.arrayValue ?? []
        guard !rows.isEmpty else { throw TestSetupError("表が空") }
        return try rows.map(SpokenRow.init(json:))
    }

    /// `props` に `disabled` を書ける部品を、`way` のやり方で使えなくした画面。
    static func unusable(_ json: JsonValue, _ way: String) throws -> JsonValue {
        if let items = json.arrayValue { return .array(try items.map { try unusable($0, way) }) }
        guard var fields = json.objectValue else { return json }
        for (key, value) in fields { fields[key] = try unusable(value, way) }
        guard let type = fields["type"]?.stringValue, stoppable.contains(type), var props = fields["props"]?.objectValue else { return .object(fields) }
        switch way {
        case "disabled": props["disabled"] = true
        case "bind": props["bind"] = nil
        case "range": props["max"] = props["min"]
        case "held": props["disabled"] = "${env.stopped}"
        default: throw TestSetupError("知らないやり方：\(way)")
        }
        fields["props"] = .object(props)
        return .object(fields)
    }

    private static let stoppable: Set<String> = ["button", "toggle", "picker", "datePicker", "calendar", "slider", "textField"]
}
