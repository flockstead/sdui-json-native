import Foundation

/// 1 つのテストの実行中に使うもの。
@MainActor
struct ScreenTestContext {
    let store: SduiStore
    let runner: SduiActionRunner
    let nodes: ScreenTestNodeIndex
    let functions: SduiFunctions
    let strings: SduiStrings
    let issues: IssueSink
    let reach: ScreenTestDataReach
    /// `bind` の無い `swipeCards` の、いちばん上のカードの番号（レンダラの中で持つ番号の代わり）。ノードの場所と項目の番号ごと。
    let decks = DeckIndices()

    func scope() -> SduiScope { store.scope(functions: functions, strings: strings) }

    /// 手順 `kind`（`expect` を除く）を、書いてある `value` で 1 つ進める。読めない書き方は手順の失敗。Kotlin と同じ。
    func perform(_ kind: String, _ value: JsonValue, fail: ScreenTestFail) async {
        func malformed(_ message: String) { fail(.step, "", message) }
        let id = value["id"]?.stringValue
        switch kind {
        case "tap":
            guard let id = value.stringValue else { return malformed("tap はノードの id（文字列）で書く") }
            await fire(id, event: "onTap", fail: fail)
        case "event":
            guard let id, let name = value["name"]?.stringValue else { return malformed("event は {id, name} で書く") }
            await fire(id, event: name, item: value["item"], fail: fail)
        case "input":
            guard let id, let entered = value["value"] else { return malformed("input は {id, value} で書く") }
            await input(id, value: entered, fail: fail)
        case "swipe":
            let event: String? = switch value["direction"]?.stringValue {
            case "left": "onSwipeLeft"
            case "right": "onSwipeRight"
            default: nil
            }
            guard let id, let event else { return malformed("swipe は {id, direction: left か right} で書く") }
            await swipe(id, event: event, fail: fail)
        case "menu":
            guard let id, let item = Self.itemIndex(value["item"]) else { return malformed("menu は {id, item: 0 からの番号} で書く") }
            await menu(id, item: item, fail: fail)
        case "swipeAction":
            guard let id, let side = value["side"]?.stringValue, side == "leading" || side == "trailing", let item = Self.itemIndex(value["item"]) else {
                return malformed("swipeAction は {id, side: leading か trailing, item: 0 からの番号} で書く")
            }
            await swipeAction(id, side: side, item: item, fail: fail)
        case "reorder":
            guard let id, let from = Self.itemIndex(value["from"]), let to = Self.itemIndex(value["to"]) else {
                return malformed("reorder は {id, from: 0 からの番号, to: 0 からの番号} で書く")
            }
            await reorder(id, from: from, to: to, fail: fail)
        case "data":
            guard let data = value.objectValue else { return malformed("data はデータソースの名前 → 値 のオブジェクトで書く") }
            reach.add(data.keys)
            for (source, published) in data { store.setData(published, for: source) }
        case "env":
            guard case .object = value else { return malformed("env はオブジェクトで書く") }
            store.updateEnv(value)
        default:
            break
        }
    }

    /// 手順の `item`（0 以上の整数。32 ビットに収まるもの）。ほかは `nil`。Kotlin と同じ。
    private static func itemIndex(_ value: JsonValue?) -> Int? {
        guard case let .number(n)? = value, n >= 0, n <= Double(Int32.max), n == n.rounded(.down) else { return nil }
        return Int(n)
    }

    /// `id` の指す先を引く。無い・2 つある・項目の番号が合わないなら `check` の失敗。
    func lookup(_ id: String, check: SduiScreenTestFailure.Check, fail: ScreenTestFail) -> ScreenTestTarget? {
        switch nodes.find(id) {
        case let .failed(message):
            fail(check, id, message)
            return nil
        case let .found(target):
            if case let .node(found, _) = target { reach.path = found.path } else { reach.path = [] }
            return target
        }
    }

    /// 最後に `operable` が引いたノードの `let`（`bind` に書いた後のイベントで評価し直す）。
    let lets = ScreenTestLetBox()

    /// 押せる・イベントを起こせるノードを引く。無い・2 つある・出ていない・押せないなら `fail` に書いて `nil`。バーはいつも押せる。
    private func operable(
        _ id: String, event: String, fail: ScreenTestFail
    ) -> (ScreenTestTarget, [String: JsonValue])? {
        lets.value = ScreenTestLet()
        guard let target = lookup(id, check: .step, fail: fail) else { return nil }
        if case let .bar(bar) = target {
            if bar.shown { return (target, [:]) }
            fail(.step, id, "\(id) はバーにあり、バーを出さない画面（bar: hidden）")
            return nil
        }
        guard case let .node(found, indices) = target else { return nil }
        let current = scope()
        var visited = ScreenTestLet()
        guard let locals = found.locals(in: current, indices: indices, lets: &visited) else {
            fail(.step, id, "\(id) が出ていない（visible が偽か、番号の項目が無い）")
            return nil
        }
        lets.value = visited
        let props = found.node.propsBinding.evaluate(in: current.adding(locals), report: nil).objectValue ?? [:]
        // 行を払うボタンは行の disabled を見ない（描画と同じ）。
        if props.exactValue(forKey: "disabled") == .bool(true) && event != "swipeAction" {
            fail(.step, id, "\(id) は disabled")
            return nil
        }
        if !found.node.menu.isEmpty && (event == "onTap" || event == "onLongPress") {
            fail(.step, id, "\(id) は menu を持つので押すとメニューが開く（\(event) は走らない）")
            return nil
        }
        return (target, locals)
    }

    func fire(_ id: String, event: String, item: JsonValue? = nil, fail: ScreenTestFail) async {
        guard let operable = operable(id, event: event, fail: fail) else { return }
        let (target, locals) = operable
        let list: SduiActionList?
        let location: String
        switch target {
        case let .node(found, _):
            list = found.node.events.exactValue(forKey: event)
            location = found.location
        case let .bar(bar):
            list = bar.events.exactValue(forKey: event)
            location = bar.location
        }
        guard let list else {
            fail(.step, id, "\(id) に \(event) が無い")
            return
        }
        // 枠を押せない部品の onTap など、描画では走らないイベントは起こさない。
        var picked: [String: JsonValue]? = item == nil ? [:] : nil
        if case let .node(found, _) = target {
            let props = found.node.propsBinding.evaluate(in: scope().adding(locals), report: nil).objectValue ?? [:]
            picked = ScreenTestEvents.picked(event, on: found.node.type, props: props, item: item)
            if ScreenTestEvents.isSilent(event, on: found.node.type, props: props) {
                fail(.step, id, "\(id)（\(found.node.type)）の \(event) は、描画では走らない")
                return
            }
        }
        guard let picked else {
            fail(.step, id, "\(id) の \(event) で押せるもの（item の番号のピン・行）が無い")
            return
        }
        await runner.run(list, at: "\(location).\(event)", locals: locals.merging(picked) { $1 })
    }

    /// 入力部品に値を入れたのと同じ: 評価した `bind` の先に書き、`onChange` を走らせる。部品に入らない値は手順の失敗、今と同じ値は何もしない（`ScreenTestInput`）。
    func input(_ id: String, value: JsonValue, fail: ScreenTestFail) async {
        guard let operable = operable(id, event: "onChange", fail: fail) else { return }
        let (target, locals) = operable
        let bind: JsonPath?
        var shown: JsonValue?
        let location: String
        let bindAt: String
        let onChange: SduiActionList?
        var entered = ScreenTestInput.write
        switch target {
        case let .node(found, _):
            let props = found.node.propsBinding.evaluate(in: scope().adding(locals), report: nil).objectValue ?? [:]
            bind = props.exactValue(forKey: "bind")?.stringValue.flatMap(JsonPath.init(statePath:)).map {
                JsonPath([SduiStore.stateScope] + $0.segments)
            }
            // value を映す入力は、今の値を式から読み、書かずに onChange へ渡す（仕様 13.1 節「サーバの値を映す」）。
            shown = SduiComponent.shownInputValue(type: found.node.type, props: props)
            if let current = bind.map({ store.value(at: $0) }) ?? shown {
                entered = .of(type: found.node.type, props: props, location: found.location, value: value, current: current)
            }
            location = found.location
            bindAt = "\(found.location).props.bind"
            onChange = found.node.events.exactValue(forKey: "onChange")
        case let .bar(bar):
            // 検索欄の bind は読んだときに `state.` から始まる Store のパスになっている。
            bind = bar.bind
            if let bind { entered = .search(value: value, current: store.value(at: bind)) }
            location = bar.location
            bindAt = "\(bar.location).bind"
            onChange = bar.events.exactValue(forKey: "onChange")
        }
        if bind == nil, shown == nil {
            fail(.step, id, "\(id) に読める bind が無い")
            return
        }
        if shown != nil, onChange?.isEmpty ?? true {
            fail(.step, id, "\(id) は value を映すだけ（onChange が無いので入れられない）")
            return
        }
        // 描画の部品に入らない値（選べない日 #1479、選択肢に無い値・刻みの外の数・上限より長い文字 #1845）は手順の失敗。
        switch entered {
        case let .refused(reason): return fail(.step, id, "\(id) に入れられない（\(reason)）")
        case .unchanged: return
        case .write: break
        }
        guard let bind else {
            if let onChange {
                await runner.run(onChange, at: "\(location).onChange", locals: locals.merging([SduiEnteredValue.scope: value]) { _, new in new })
            }
            return
        }
        guard store.writeBound(value, at: bind, location: bindAt, what: "input", report: { issues.append($0) }) else { return }
        if let onChange {
            await runner.run(onChange, at: "\(location).onChange", locals: lets.value.refreshed(locals, in: scope()))
        }
    }

    /// `swipeCards` のいちばん上のカードを払い切ったのと同じ（仕様 14.4 節）: 番号を `bind`（無ければ実行器の中の番号）から決め、
    /// 次の番号を書いてから、払ったカードの `item`・`index` で `event`（`onSwipeLeft`・`onSwipeRight`）を実行する。
    /// 残りのカードが無ければ手順の失敗。読めない `bind` は報告して実行器の中の番号を使い、書けなければ `invalidProp` を報告して払わなかったことにする。Kotlin と同じ。
    func swipe(_ id: String, event: String, fail: ScreenTestFail) async {
        guard let operable = operable(id, event: event, fail: fail) else { return }
        let (target, locals) = operable
        guard case let .node(found, indices) = target, found.node.type == "swipeCards" else {
            fail(.step, id, "\(id) は swipeCards でない")
            return
        }
        let location = found.location
        let props = found.node.propsBinding.evaluate(in: scope().adding(locals), report: nil).objectValue ?? [:]
        let items = props.exactValue(forKey: "items")?.arrayValue ?? []
        // JsonValue は nil リテラルで .null になるので、null を外すのは Optional.none と書く（`nil` だと .null が残る）。
        let bindValue = props.exactValue(forKey: "bind").flatMap { value -> JsonValue? in value == .null ? Optional.none : value }
        let bindAt = "\(location).props.bind"
        let bind = bindValue?.stringValue.flatMap(JsonPath.init(statePath:)).map { JsonPath([SduiStore.stateScope] + $0.segments) }
        // 読めない bind は報告して、無いときと同じく実行器の中の番号で払う（レンダラと同じ）。
        if bindValue != nil && bind == nil { issues.append(SduiIssue(.invalidProp, at: bindAt, "cannot read the swipeCards bind")) }
        let deckKey = location + indices.map { "[\($0)]" }.joined()
        let top: Int
        if let bind {
            let sink = issues
            top = SduiSwipeDeck.top(of: store.value(at: bind), count: items.count, location: bindAt, report: { sink.append($0) })
        } else {
            top = min(max(decks.value(deckKey), 0), items.count)
        }
        if top >= items.count {
            fail(.step, id, "\(id) に残りのカードが無い")
            return
        }
        if let bind {
            guard store.writeBound(.number(Double(top + 1)), at: bind, location: bindAt, what: "swipeCards index", report: { issues.append($0) }) else { return }
        } else {
            decks.set(deckKey, top + 1)
        }
        guard let list = found.node.events.exactValue(forKey: event) else { return }
        var cardLocals = lets.value.refreshed(locals, in: scope())
        cardLocals["item"] = items[top]
        cardLocals["index"] = .number(Double(top))
        await runner.run(list, at: "\(location).\(event)", locals: cardLocals)
    }

    /// `button`・`icon` の `menu`（仕様 13 節）を開いて `item` 番目（読めない項目を飛ばして詰めた番号）の項目を選んだのと同じ。Kotlin と同じ。
    func menu(_ id: String, item: Int, fail: ScreenTestFail) async {
        guard let operable = operable(id, event: "menu", fail: fail) else { return }
        let (target, locals) = operable
        guard case let .node(found, _) = target, !found.node.menu.isEmpty else {
            fail(.step, id, "\(id) に menu が無い")
            return
        }
        let items = found.node.menu
        guard item < items.count else {
            fail(.step, id, "\(id) の menu は \(items.count) 項目で、\(item) 番目が無い")
            return
        }
        await runner.run(items[item].onTap, at: "\(found.location).menu.\(item).onTap", locals: locals)
    }

    /// 一覧の行を払って出したボタン（`swipeActions`、仕様 14.1 節）の `side` 側の `item` 番目を押したのと同じ。
    /// 効くのは縦の `list` の `template` のルート（行）だけで、ほかの所のノードは手順の失敗。Kotlin と同じ。
    func swipeAction(_ id: String, side: String, item: Int, fail: ScreenTestFail) async {
        guard let operable = operable(id, event: "swipeAction", fail: fail) else { return }
        let (target, locals) = operable
        guard case let .node(found, indices) = target, let actions = found.node.swipeActions, found.viaTemplate.last == true,
              found.path.count >= 2, found.path[found.path.count - 2].type == "list",
              found.path[found.path.count - 2].propsBinding.evaluate(
                  // list の axis は list 自身のスコープ（行の item ではなく、list の外の item・部品の args）で評価する（描画と同じ）。
                  in: scope().adding(found.locals(in: scope(), indices: indices, ignoringVisible: true, upTo: found.path.count - 1) ?? [:]),
                  report: nil
              )["axis"]?.stringValue != "horizontal"
        else {
            fail(.step, id, "\(id) は縦の list の行（template のルート）で swipeActions を持つノードでない")
            return
        }
        let buttons = side == "leading" ? actions.leading : actions.trailing
        guard item < buttons.count else {
            fail(.step, id, "\(id) の swipeActions.\(side) は \(buttons.count) 個で、\(item) 番目が無い")
            return
        }
        // 部品を使う行の swipeActions は使う側に書くので、行の item・index のスコープで実行する（部品の args は入れない）。
        let rowLocals = found.locals(in: scope(), indices: indices, ownArgs: false) ?? locals
        await runner.run(buttons[item].onTap, at: "\(found.location).swipeActions.\(side).\(item).onTap", locals: rowLocals)
    }

    /// 縦の `list` の `from` 番の行を長押しして `to` 番の場所で離したのと同じ（仕様 14.1 節の `reorder`、`ScreenTestReorder`）。Kotlin と同じ。
    func reorder(_ id: String, from: Int, to: Int, fail: ScreenTestFail) async {
        guard let operable = operable(id, event: "onReorder", fail: fail) else { return }
        let (target, locals) = operable
        guard case let .node(found, _) = target else { return fail(.step, id, "\(id) は list でない") }
        let props = found.node.propsBinding.evaluate(in: scope().adding(locals), report: nil).objectValue ?? [:]
        switch ScreenTestReorder.of(type: found.node.type, props: props, from: from, to: to, current: { store.value(at: $0) }) {
        case let .refused(reason):
            fail(.step, id, "\(id) の行を動かせない（\(reason)）")
        case .unchanged:
            return
        case let .write(bind, value, moved):
            let bindAt = "\(found.location).props.reorder.bind"
            guard store.writeBound(value, at: bind, location: bindAt, what: "reordered items", report: { issues.append($0) }) else { return }
            guard let list = found.node.events.exactValue(forKey: "onReorder") else { return }
            await runner.run(list, at: "\(found.location).onReorder", locals: lets.value.refreshed(locals, in: scope()).merging(moved) { $1 })
        }
    }
}

/// `bind` の無い `swipeCards` の番号を、テストの間だけ持つ。
final class DeckIndices {
    private var stored: [String: Int] = [:]

    func value(_ key: String) -> Int { stored[key] ?? 0 }

    func set(_ key: String, _ value: Int) { stored[key] = value }
}
