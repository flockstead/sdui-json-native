@_spi(Renderer) import SduiNative
@_spi(Renderer) import SduiNativeCore
import SwiftUI
import UIKit
import XCTest

/// 回転（窓の大きさ）・ダーク・裏に回る・モーダルの開け閉め・別の画面から戻る操作の前と後で、部品の様子も、走ったイベントも
/// 変わらないこと。Android の `SduiStateKeptTest` と同じ表 `schema/samples/state-kept/table.json` を読む（書き方は
/// `schema/README.md`）。絵は比べない（読み上げの木・スクロールの量・入力欄の選択だけ）。
///
/// 操作 1 回ごとに落ち着くのを待つので、行ごとに小さな窓を 1 つ作って全部を同時に出し、操作をまとめて 1 回ずつかける。
/// フォーカスを取る・重ねる行（`alone`）だけは 1 つずつ出す。
@MainActor
final class StateKeptTests: XCTestCase {
    func testEveryComponentKeepsItsStateAndDoesNotRunEventsAgain() throws {
        try turnOnAccessibility()
        let scene = try Self.windowScene()
        let table = try StateKeptTable.read()
        var failures = try check(table.rows.filter { !$0.alone }, table.ops, scene)
        for row in table.rows where row.alone {
            // 変わってよい操作（閉じる・離れる）は、後の操作が何も確かめなくならないように最後にかける。
            // iOS の一覧・日付はシートで出るので、出ている間に利用者がほかの画面を開くことは無い（重ねる操作はかけない）。
            let ops = table.ops.filter { !row.differs.contains($0.name) }
                + table.ops.filter { row.differs.contains($0.name) && !(row.popup && $0.opensAnother) }
            failures += try check([row], ops, scene)
        }
        // 1 つずつ落とす（まとめると、CI の知らせが長さの上限で切れて、後ろの行が読めない）。
        for failure in failures {
            let lines = failure.split(separator: "\n", omittingEmptySubsequences: false)
            XCTFail(lines.prefix(9).joined(separator: "\n") + (lines.count > 9 ? "\n    ほか \(lines.count - 9) 行" : ""))
        }
    }

    private func check(_ rows: [StateKeptTable.Row], _ ops: [StateKeptTable.Op], _ scene: UIWindowScene) throws -> [String] {
        let cells = try rows.map { try StateKeptCell(row: $0, scene: scene) }
        defer { cells.forEach { $0.close() } }
        var failures: [String] = []
        DeviceFlowTests.waitUntil(seconds: 10) { cells.allSatisfy { !$0.look().isEmpty } }
        DeviceFlowTests.wait(seconds: 0.5)

        // 触った状態にする。触っても何も変わらなければ、行が何も確かめていないので失敗にする。
        let untouched = cells.map { $0.look() }
        for cell in cells {
            for step in cell.row.touch {
                if let problem = cell.touch(step) { failures.append("\(cell.row.name)：触れない（\(problem)）") }
                DeviceFlowTests.wait(seconds: 0.2)
            }
        }
        DeviceFlowTests.waitUntil(seconds: 3) { zip(cells, untouched).allSatisfy { $0.row.untouched || $0.look() != $1 } }
        DeviceFlowTests.wait(seconds: 0.5)
        for (cell, was) in zip(cells, untouched) where !cell.row.untouched && cell.look() == was {
            failures.append("\(cell.row.name)：触っても何も変わらない（行が何も確かめていない）：\(was)")
        }

        for cell in cells {
            guard let text = cell.row.shows, !cell.look().contains(where: { $0.contains(text) }) else { continue }
            failures.append("\(cell.row.name)：触った後に「\(text)」が出ない：\(cell.look())")
        }

        for op in ops {
            let before = cells.map { $0.look() }
            cells.forEach { $0.log.names = [] }
            failures += try apply(op, cells, before, scene)
            let compared = zip(cells, before).filter { cell, _ in !cell.row.differs.contains(op.name) }
            DeviceFlowTests.waitUntil(seconds: 3) { compared.allSatisfy { Self.changes($0, $1).isEmpty } }
            // 遅れて走るイベント。
            DeviceFlowTests.wait(seconds: 0.3)
            for (cell, was) in zip(cells, before) {
                var differences = cell.row.differs.contains(op.name)
                    ? Self.typed(was).filter { !Self.typed(cell.look()).contains($0) }.map { "文字が消えた：\($0)" }
                    : Self.changes(cell, was)
                differences += cell.log.names.filter { !op.fires.contains($0) }.map { "走った：\($0)" }
                let appeared = cell.log.names.filter { $0 == "onAppear" }.count
                let left = cell.log.names.filter { $0 == "onDisappear" }.count
                if op.leaves, appeared != left || (appeared == 0 && cell.row.appears) {
                    differences.append("出入りの数が合わない：\(cell.log.names)")
                }
                if !differences.isEmpty {
                    failures.append("\(cell.row.name) × \(op.label)\n    " + differences.joined(separator: "\n    "))
                }
            }
        }
        return failures
    }

    /// 操作をかけて元に戻す。途中で確かめること（ほかの画面が開いたか・並べ方を変えている間も値が同じか）の誤りを返す。
    private func apply(
        _ op: StateKeptTable.Op, _ cells: [StateKeptCell], _ before: [[String]], _ scene: UIWindowScene
    ) throws -> [String] {
        switch op.name {
        case "rotate":
            rotate(cells)
        case "dark":
            cells.forEach { $0.window.overrideUserInterfaceStyle = .dark }
        case "background":
            // 本当に裏へ回るとテストも止まるので、前面を離れる・戻る知らせだけを送る（UIKitForegroundTests と同じ）。
            NotificationCenter.default.post(name: UIScene.willDeactivateNotification, object: scene)
            DeviceFlowTests.wait(seconds: 0.3)
            NotificationCenter.default.post(name: UIScene.didActivateNotification, object: scene)
        case "modal", "coveredRotate", "return", "awayRotate":
            let presentation: SduiPresentation = op.leaves ? .push() : .modal()
            cells.forEach { _ = $0.log.navigator?.navigate("other", presentation: presentation) }
            // 読み上げの木は遅れて揃うので、開いた画面の onAppear で待つ。開く動きの途中で閉じないよう、元の画面が消えたこと・
            // モーダルが出終わったことも待つ。
            DeviceFlowTests.waitUntil(seconds: 10) { cells.allSatisfy { $0.log.showsOther } }
            DeviceFlowTests.waitUntil(seconds: 3) {
                cells.allSatisfy { op.leaves ? !$0.row.appears || $0.log.names.contains("onDisappear") : $0.isSettled }
            }
            DeviceFlowTests.wait(seconds: 0.6)
            var problems = cells.filter { !$0.log.showsOther }.map { "\($0.row.name) × \(op.label)：ほかの画面が開かない" }
            if op.name.hasSuffix("Rotate") { rotate(cells) }
            cells.forEach { _ = $0.log.navigator?.back() }
            DeviceFlowTests.waitUntil(seconds: 10) { cells.allSatisfy { !$0.log.showsOther && $0.isSettled } }
            problems += cells.filter { $0.log.showsOther }.map { "\($0.row.name) × \(op.label)：ほかの画面が閉じない" }
            return problems
        case "fontScale", "language", "resizeInPlace":
            cells.forEach { $0.reshape(op.name, changed: true) }
            let same = { (cell: StateKeptCell, was: [String]) in
                Self.differencesWhileReshaped(was.map(Self.withoutPlace), cell.look().map(Self.withoutPlace))
            }
            let compared = zip(cells, before).filter { cell, _ in !cell.row.differs.contains(op.name) }
            DeviceFlowTests.wait(seconds: 0.4)
            DeviceFlowTests.waitUntil(seconds: 3) { compared.allSatisfy { same($0, $1).isEmpty } }
            // 変えたことが画面に届いているか（届いていなければ、何も確かめていない）。言語は、値の出方が変わる行が無いので見ない。
            let inert = op.name != "language" && cells.count > 1 && zip(cells, before).allSatisfy { $0.look() == $1 }
            let changed = (inert ? ["\(op.label)：何も変わらない（操作が効いていない）"] : []) + compared.compactMap { cell, was -> String? in
                let found = same(cell, was)
                return found.isEmpty ? nil : "\(cell.row.name) × \(op.label)（変えている間）\n    " + found.joined(separator: "\n    ")
            }
            cells.forEach { $0.reshape(op.name, changed: false) }
            return changed
        default:
            throw TestSetupError("知らない操作：\(op.name)")
        }
        DeviceFlowTests.wait(seconds: 0.4)
        return []
    }

    /// 横向きの大きさにして戻す（iOS は画面を作り直さず、窓の大きさだけが変わる）。
    private func rotate(_ cells: [StateKeptCell]) {
        cells.forEach { $0.window.frame.size = CGSize(width: 640, height: 400) }
        DeviceFlowTests.wait(seconds: 0.4)
        cells.forEach { $0.window.frame.size = StateKeptCell.size }
        DeviceFlowTests.wait(seconds: 0.4)
    }

    /// 操作の後に変わったもの。開いた一覧・日付（`popup`）は OS のシートが並べ直すので、位置とスクロールの量は見ず、開いたままか・
    /// 選んだ値が同じかを見る。
    private static func changes(_ cell: StateKeptCell, _ was: [String]) -> [String] {
        let now = cell.look()
        return cell.row.popup ? differences(was.map(withoutPlace), now.map(withoutPlace)) : differences(was, now)
    }

    /// 並べ方を変えている間に変わったもの。スクロールする中身は、見えている項目が増減してよいので、両方に出ている名前の値だけを比べる
    /// （送った位置は、元に戻した後に比べる）。
    private static func differencesWhileReshaped(_ was: [String], _ now: [String]) -> [String] {
        guard was.contains(where: { $0.hasPrefix("スクロール") }) else { return differences(was, now) }
        func label(_ line: String) -> Substring { line.prefix { $0 != "=" } }
        let both = Set(was.map(label)).intersection(now.map(label))
        return differences(was.filter { both.contains(label($0)) }, now.filter { both.contains(label($0)) })
    }

    private static func differences(_ was: [String], _ now: [String]) -> [String] {
        was.filter { !now.contains($0) }.map { "消えた：\($0)" } + now.filter { !was.contains($0) }.map { "増えた：\($0)" }
    }

    /// 入力欄の文字（選んでいるか・選択・位置を除く）。変わってよい操作の後も残ること。
    private static func typed(_ lines: [String]) -> [String] {
        lines.filter { $0.hasPrefix("欄 ") }.map { String($0.prefix { $0 != "\t" }) }
    }

    /// 位置と、スクロールの量（幅・文字の大きさで変わる）を除いた値。
    private nonisolated static func withoutPlace(_ line: String) -> String {
        line.hasPrefix("スクロール") ? "スクロール" : String(line.prefix(upTo: line.range(of: " @", options: .backwards)?.lowerBound ?? line.endIndex))
    }
}

/// 表の 1 行の画面を出す、小さな窓。
@MainActor
private final class StateKeptCell {
    /// 表の点は 400×400 の画面の中。上に状態バーとナビゲーションのバー（合わせて 116）が入るので、縦は長くする。
    static let size = CGSize(width: 400, height: 600)

    let row: StateKeptTable.Row
    let window: UIWindow
    let log = StateKeptLog()
    private let language = StateKeptLanguage()

    init(row: StateKeptTable.Row, scene: UIWindowScene) throws {
        self.row = row
        let document = try SduiDocument.parse(Data(row.screen.canonicalJSON.utf8))
        guard document.issues.isEmpty else { throw TestSetupError("\(row.name)：\(document.issues)") }
        let other = try SduiDocument.parse(Data("""
        {"version": 1, "body": {"type": "text", "props": {"text": "別の画面"},
         "onAppear": {"type": "track", "name": "\(StateKeptLog.other)"}, "onDisappear": {"type": "track", "name": "\(StateKeptLog.otherLeft)"}}}
        """.utf8))
        window = UIWindow(windowScene: scene)
        window.frame = CGRect(origin: .zero, size: Self.size)
        let log = log
        let language = language
        let root = SduiNavigationHost(root: "row") { entry, navigator in
            let _ = log.keep(navigator)
            StateKeptScreen(language: language, document: entry.route == "row" ? document : other)
        }
        window.rootViewController = UIHostingController(rootView: root.sduiConfiguration(SduiConfiguration(
            dataFetcher: log, actionHandler: log, imageProvider: { _ in AnyView(Color.red) }
        )))
        if row.alone { window.makeKeyAndVisible() } else { window.isHidden = false }
    }

    func close() {
        window.endEditing(true)
        window.isHidden = true
        window.rootViewController = nil
    }

    /// 重ねた画面の開け閉めの動きが終わっているか。
    var isSettled: Bool {
        var top = window.rootViewController
        while let next = top?.presentedViewController {
            if next.isBeingPresented || next.isBeingDismissed { return false }
            top = next
        }
        return true
    }

    func reshape(_ op: String, changed: Bool) {
        switch op {
        case "fontScale":
            guard #available(iOS 17.0, *) else { return }
            if changed {
                window.traitOverrides.preferredContentSizeCategory = .extraExtraExtraLarge
            } else {
                window.traitOverrides.remove(UITraitPreferredContentSizeCategory.self)
            }
        case "language":
            language.identifier = changed ? "en-US" : "ja-JP"
        default:
            window.frame.size.width = changed ? 320 : Self.size.width
        }
    }

    /// 今出ているもの：読み上げの要素（名前・値・選んでいるか・枠）、スクロールの量、入力欄（文字・選択・選んでいるか）、重ねた画面の数。
    func look() -> [String] {
        var lines: [String] = []
        for element in AccessibilityTree.elements(in: window) {
            let frame = element.accessibilityFrame
            if frame.intersects(self.window.frame), !frame.isEmpty {
                let selected = element.accessibilityTraits.contains(.selected) ? " 選択中" : ""
                lines.append("\(element.accessibilityLabel ?? "")=\(element.accessibilityValue ?? "")\(selected) @\(Self.text(frame))")
            }
        }
        for view in views {
            if let scroll = view as? UIScrollView, scroll.contentSize.width > scroll.bounds.width || scroll.contentSize.height > scroll.bounds.height {
                lines.append("スクロール \(Int(scroll.contentOffset.x.rounded())),\(Int(scroll.contentOffset.y.rounded())) @\(Self.text(frame(of: scroll)))")
            }
            if let field = view as? UITextField {
                let range = field.selectedTextRange.map { range in
                    [range.start, range.end].map { field.offset(from: field.beginningOfDocument, to: $0) }
                } ?? []
                lines.append("欄 \(field.text ?? "")\t\(field.isFirstResponder ? "入力中 \(range)" : "") @\(Self.text(frame(of: field)))")
            }
        }
        var depth = 0
        var top = window.rootViewController
        while let next = top?.presentedViewController {
            depth += 1
            top = next
        }
        return lines.sorted() + ["重ねた画面 \(depth)"]
    }

    private static func text(_ rect: CGRect) -> String {
        [rect.minX, rect.minY, rect.maxX, rect.maxY].map { String(Int($0.rounded())) }.joined(separator: ",")
    }

    private func frame(of view: UIView) -> CGRect { view.convert(view.bounds, to: window) }

    private var views: [UIView] {
        var found: [UIView] = []
        var stack: [UIView] = [window]
        while let view = stack.popLast() {
            guard !view.isHidden else { continue }
            found.append(view)
            stack.append(contentsOf: view.subviews)
        }
        return found
    }

    /// 表の触り方を 1 つ行う。できなければ理由を返す。テストから指は作れないので、読み上げの操作か、UIKit の部品の入り口を使う。
    func touch(_ step: JsonValue) -> String? {
        if let text = step["tap"]?.stringValue {
            guard let element = wait({ AccessibilityTree.first(in: self.window) { $0.accessibilityLabel?.contains(text) == true } }) else {
                return "「\(text)」が無い"
            }
            // 返り値は当てにならない（押せたかは、様子が変わったかで見る）。
            _ = element.accessibilityActivate()
            return nil
        }
        if let name = step["action"]?.stringValue, let text = step["on"]?.stringValue {
            let actions = wait { () -> UIAccessibilityCustomAction? in
                var found: UIAccessibilityCustomAction?
                _ = AccessibilityTree.first(in: self.window) { element in
                    guard element.accessibilityLabel?.contains(text) == true else { return false }
                    found = element.accessibilityCustomActions?.first { $0.name.contains(name) }
                    return found != nil
                }
                return found
            }
            guard let action = actions else { return "「\(text)」に操作「\(name)」が無い" }
            if let handler = action.actionHandler { return handler(action) ? nil : "操作「\(name)」が断られた" }
            guard let target = action.target as? NSObject else { return "操作「\(name)」の相手が無い" }
            _ = target.perform(action.selector, with: action)
            return nil
        }
        if let points = step["drag"]?.arrayValue?.compactMap({ Self.point($0) }), points.count == 2 { return drag(from: points[0], to: points[1]) }
        if step["increment"] == true {
            guard wait({ AccessibilityTree.first(in: self.window) { $0.accessibilityTraits.contains(.adjustable) } }) != nil else {
                return "増やせる部品が無い"
            }
            return increment()
        }
        guard let field = wait({ self.views.compactMap { $0 as? UITextField }.first }) else { return "入力欄が無い" }
        if let text = step["type"]?.stringValue {
            guard field.becomeFirstResponder() else { return "入力欄を選べない" }
            DeviceFlowTests.wait(seconds: 0.3)
            field.selectedTextRange = field.textRange(from: field.endOfDocument, to: field.endOfDocument)
            field.insertText(text)
            return nil
        }
        if let range = step["select"]?.arrayValue?.compactMap({ $0.numberValue }), range.count == 2,
           let start = field.position(from: field.beginningOfDocument, offset: Int(range[0])),
           let end = field.position(from: field.beginningOfDocument, offset: Int(range[1]))
        {
            field.selectedTextRange = field.textRange(from: start, to: end)
            return nil
        }
        return "知らない触り方：\(step)"
    }

    /// つまみを 1 段進める。読み上げの操作で動かなければ、OS のつまみを指で動かしたのと同じ知らせを出す（読み上げの操作そのものは
    /// 読み上げの表のテストが見る）。
    private func increment() -> String? {
        let was = look()
        var tried: [String] = []
        _ = AccessibilityTree.first(in: window) { element in
            guard element.accessibilityTraits.contains(.adjustable) else { return false }
            tried.append(String(describing: type(of: element)))
            element.accessibilityIncrement()
            return DeviceFlowTests.waitUntil(seconds: 1) { self.look() != was }
        }
        if look() != was { return nil }
        guard let slider = views.compactMap({ $0 as? UISlider }).first else { return "増やす操作が効かず、OS のつまみも無い：\(tried)" }
        slider.sendActions(for: .touchDown)
        slider.setValue(slider.value + (slider.maximumValue - slider.minimumValue) / 10, animated: false)
        slider.sendActions(for: .valueChanged)
        slider.sendActions(for: .touchUpInside)
        return nil
    }

    private static func point(_ value: JsonValue) -> CGPoint? {
        guard let numbers = value.arrayValue?.compactMap({ $0.numberValue }), numbers.count == 2 else { return nil }
        return CGPoint(x: numbers[0], y: numbers[1])
    }

    /// その向きに動かせる並びを、指が動いた分だけ少しずつ送る（行の中に、同じ向きに動く並びは 1 つだけ）。ページ単位で止まる並び
    /// （`pager`）は 1 ページ送り、指で送ったときと同じ知らせを出す。
    private func drag(from: CGPoint, to: CGPoint) -> String? {
        let move = CGPoint(x: from.x - to.x, y: from.y - to.y)
        let sideways = abs(move.x) > abs(move.y)
        let scroll = wait {
            self.views.compactMap { $0 as? UIScrollView }.filter { scroll in
                sideways
                    ? scroll.contentSize.width > scroll.bounds.width + 1
                    : scroll.contentSize.height > scroll.bounds.height + 1
            }.min { $0.bounds.width * $0.bounds.height < $1.bounds.width * $1.bounds.height }
        }
        guard let scroll else { return "動かせる並びが無い" }
        let start = scroll.contentOffset
        if scroll.isPagingEnabled {
            scroll.delegate?.scrollViewWillBeginDragging?(scroll)
            scroll.setContentOffset(CGPoint(x: start.x + (move.x > 0 ? 1 : -1) * scroll.bounds.width, y: start.y), animated: false)
            scroll.delegate?.scrollViewDidEndDragging?(scroll, willDecelerate: false)
            scroll.delegate?.scrollViewDidEndDecelerating?(scroll)
            return nil
        }
        for step in 1 ... 10 {
            let part = CGFloat(step) / 10
            scroll.setContentOffset(CGPoint(x: start.x + move.x * part, y: start.y + move.y * part), animated: false)
            DeviceFlowTests.wait(seconds: 0.02)
        }
        return nil
    }

    private func wait<T>(_ value: () -> T?) -> T? { DeviceFlowTests.waitFor(seconds: 3, value) }
}

/// アプリが渡す言語（端末の言語はテストの中では替えられないので、画面の環境で替える）。
@MainActor
private final class StateKeptLanguage: ObservableObject {
    @Published var identifier = "ja-JP"
}

private struct StateKeptScreen: View {
    @ObservedObject var language: StateKeptLanguage
    let document: SduiDocument

    var body: some View { SduiView(document: document, env: ["locale": .string(language.identifier)]) }
}

/// 走ったイベント（`track` の名前）と取得、画面を開く係。
@MainActor
private final class StateKeptLog: SduiActionHandler, SduiDataFetcher {
    static let other = "ほかの画面が出た"
    static let otherLeft = "ほかの画面が消えた"

    var names: [String] = []
    /// 上に開いた画面が出ているか。
    private(set) var showsOther = false
    private(set) var navigator: SduiNavigator?

    func keep(_ navigator: SduiNavigator) { self.navigator = navigator }

    func handle(_ action: SduiAction) async -> SduiActionResult {
        guard case let .track(name, _) = action, let text = name.stringValue else { return .handled() }
        switch text {
        case Self.other: showsOther = true
        case Self.otherLeft: showsOther = false
        default: names.append(text)
        }
        return .handled()
    }

    func fetch(_ request: JsonValue) async throws -> JsonValue {
        names.append("fetch \(request["path"]?.stringValue ?? "")")
        return .string("値")
    }
}

/// 両 OS のテストが読む表（Android は `StateKeptTable.kt`）。iOS で触れない行・かけられない操作（理由は表にある）は外す。
private struct StateKeptTable {
    struct Op {
        let name: String
        let label: String
        /// 画面が一度消えて出直す操作。
        let leaves: Bool
        /// ほかの画面を上に開く操作。
        let opensAnother: Bool
        let fires: Set<String>
    }

    struct Row {
        let name: String
        let screen: JsonValue
        let touch: [JsonValue]
        /// 触っても何も変わらない行か。
        let untouched: Bool
        let alone: Bool
        /// 変わってよい操作の名前。
        let differs: Set<String>
        /// 重ねた窓（一覧・日付）を開く行か。
        let popup: Bool
        /// 触った後に出ているはずの文字。
        let shows: String?
        /// `onAppear` を持つノードがあるか。
        let appears: Bool
    }

    let ops: [Op]
    let rows: [Row]

    static func read() throws -> StateKeptTable {
        let json = try SampleScreens.table("state-kept/table.json")
        let ops = try list(json, "ops").filter { $0["iosSkip"]?.stringValue == nil }.map { op in
            Op(
                name: try text(op, "op"), label: try text(op, "label"), leaves: try text(op, "kind") == "leaves",
                opensAnother: ["covers", "leaves"].contains(try text(op, "kind")),
                fires: Set(try list(op, "fires").compactMap(\.stringValue))
            )
        }
        let rows = try list(json, "rows").filter { $0["ios"]?["skip"]?.stringValue == nil }.map { row in
            guard let screen = row["screen"] else { throw TestSetupError("screen が無い：\(row)") }
            let differs = row["differs"]?.stringValue.flatMap { json["differs"]?[$0]?.objectValue?.keys }.map { Set($0) } ?? []
            return Row(
                name: try text(row, "name"), screen: screen,
                touch: (row["ios"]?["touch"] ?? row["touch"])?.arrayValue ?? [],
                untouched: (row["ios"]?["untouched"] ?? row["untouched"]) == true,
                alone: row["alone"] == true, differs: differs, popup: row["differs"] == "popup", shows: row["shows"]?.stringValue,
                appears: screen.canonicalJSON.contains(#""onAppear""#)
            )
        }
        guard !ops.isEmpty, !rows.isEmpty else { throw TestSetupError("表が空：state-kept/table.json") }
        return StateKeptTable(ops: ops, rows: rows)
    }

    private static func text(_ json: JsonValue, _ key: String) throws -> String {
        guard let value = json[key]?.stringValue else { throw TestSetupError("\(key) が無い：\(json)") }
        return value
    }

    private static func list(_ json: JsonValue, _ key: String) throws -> [JsonValue] {
        guard let value = json[key]?.arrayValue else { throw TestSetupError("\(key) が無い：\(json)") }
        return value
    }
}
