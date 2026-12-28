// 状態をたどる検査（`SduiScreenExplorer`）の手のうち、ノードの `props`・バー・データソースと今の値から組み立てるもの。

/// 候補を少数しか試さない入力部品。
let exploreFreeInputTypes: Set<String> = ["textField", "slider", "datePicker", "calendar"]
/// swipeCards を払う向きのイベント（左 → 右）。
let exploreSwipeEvents = ["onSwipeLeft", "onSwipeRight"]
/// 入力の手・データの応答の手の `event`。
let exploreInputEvent = "input"
let exploreDataEvent = "data"
/// ナビゲーションのバーの検索欄の場所。
let exploreSearchPlace = "navigation.search"
/// 探索の状態（Store の値）に足す、`bind` の無い `swipeCards` の場所 → 払った数。Store には戻さない。Kotlin の `DECKS` と同じ。
let exploreDecks = "explore.decks"

@MainActor
extension Operation {
    /// 入力部品に値を入れる手。onChange を単独では起こさず、値を入れる手として起こす
    /// （今の表示と同じ値なら何も起きないので除く。描画と同じ判定）。
    static func inputs(
        _ entry: ExploreNode, input: ExploreInputs.Input, props: [String: JsonValue], locals: [String: JsonValue], store: SduiStore
    ) -> [Operation] {
        // JsonValue は nil から作れるので、型を書かないと「映していない」が `.null` になる。
        let shown: JsonValue? = input.bind == nil
            ? (SduiComponent.shownInputValue(type: entry.node.type, props: props) ?? .null) : Optional.none
        let current = input.bind.map { store.value(at: $0) } ?? shown ?? .null
        let onChange = entry.node.events["onChange"]
        // value を映す入力は、onChange が無ければ見るだけで入れられない（仕様 13.1 節）。
        let onlyShows = shown != nil && (onChange?.isEmpty ?? true)
        if onlyShows { return [] }
        return input.values.compactMap { value in
            guard case .write = ScreenTestInput.of(type: entry.node.type, props: props, location: entry.location, value: value, current: current)
            else { return nil }
            return Operation(
                entry: entry, event: exploreInputEvent, list: onChange,
                locals: shown == nil ? locals : locals.merging([SduiEnteredValue.scope: value]) { _, new in new }, value: value, bind: input.bind,
                free: exploreFreeInputTypes.contains(entry.node.type)
            )
        }
    }

    /// イベントの列を起こす手（カードを払う手を含む）。
    static func events(
        _ entry: ExploreNode, props: [String: JsonValue], locals: [String: JsonValue], store: SduiStore, snapshot: JsonValue
    ) -> [Operation] {
        var out: [Operation] = []
        for event in utf16Sorted(entry.node.events.keys) {
            if ExploreInputs.inputTypes.contains(entry.node.type), event == "onChange" { continue }
            // 表の onChange は見出しの並べ替えの後に走る。並べ替えは手にしないので、単独でも起こさない（screen-explore.md）。
            if entry.node.type == "table", event == "onChange" { continue }
            // 並べ替えは、行を動かす手としてだけ起こす（`reorder`）。
            if entry.node.type == "list", event == "onReorder" { continue }
            // menu を持つノードを押すとメニューが開き、onTap・onLongPress は走らない（screen-tests.md と同じ）。
            if !entry.node.menu.isEmpty, event == "onTap" || event == "onLongPress" { continue }
            // 枠を押せない部品の onTap など、描画では走らないイベントは手にしない（screen-tests.md と同じ）。
            if ScreenTestEvents.isSilent(event, on: entry.node.type, props: props) { continue }
            // 文字の入力の確定（onSubmit）と欄を離れたとき（onBlur）も、入れた文字から state を書く。
            let free = exploreFreeInputTypes.contains(entry.node.type) && (event == "onSubmit" || event == "onBlur")
            if entry.node.type == "swipeCards", exploreSwipeEvents.contains(event) {
                if let op = deckSwipe(entry, event: event, props: props, locals: locals, store: store, snapshot: snapshot) { out.append(op) }
                continue
            }
            // 地図のピン・表の行は、番号がいちばん小さいものを押す（無ければ手にしない）。
            guard let picked = ScreenTestEvents.picked(event, on: entry.node.type, props: props, item: nil) else { continue }
            let opened = locals.merging(picked) { $1 }
            out.append(Operation(entry: entry, event: event, list: entry.node.events[event], locals: opened, free: free, element: picked["index"]))
        }
        // bind のある swipeCards は、払う向きのイベントが無くても払えば番号が進むので、その向きも払う手にする。Kotlin と同じ。
        if entry.node.type == "swipeCards", let bind = props.exactValue(forKey: "bind"), bind != .null {
            for event in exploreSwipeEvents where entry.node.events[event] == nil {
                if let op = deckSwipe(entry, event: event, props: props, locals: locals, store: store, snapshot: snapshot) { out.append(op) }
            }
        }
        return out
    }

    /// ナビゲーションのバーのボタンと検索欄（いつも出ていて押せる）を起こす手。
    static func bar(_ nav: SduiNavigation, store: SduiStore, compared: [String]) -> [Operation] {
        var out: [Operation] = []
        for action in nav.buttons {
            out.append(Operation(
                entry: nil, event: "onTap", list: action.onTap, locals: [:], place: action.location, placeId: action.id
            ))
        }
        if let search = nav.search {
            let current = store.value(at: search.bind)
            for text in ExploreInputs.texts(compared) {
                let value = JsonValue.string(text)
                guard case .write = ScreenTestInput.search(value: value, current: current) else { continue }
                out.append(Operation(
                    entry: nil, event: exploreInputEvent, list: search.onChange, locals: [:], value: value, bind: search.bind, place: exploreSearchPlace,
                    free: true
                ))
            }
            out.append(Operation(entry: nil, event: "onCancel", list: search.onCancel, locals: [:], place: exploreSearchPlace))
            out.append(Operation(entry: nil, event: "onSubmit", list: search.onSubmit, locals: [:], place: exploreSearchPlace, free: true))
        }
        return out
    }

    /// データソース `source` の応答（読み込み中・失敗の見本・成功の見本）を届ける手。今と同じ値になるものは除く。
    static func data(
        _ source: String, paging: SduiDataSource.Paging?, successes: [JsonValue], failures: [JsonValue], store: SduiStore
    ) -> [Operation] {
        let current = store.value(at: JsonPath([SduiStore.dataScope, source]))
        let value = current["value"] ?? .null
        let base = current.objectValue ?? [:]
        // paging のあるデータソースは、続きの読み込み中・続きの失敗・続きのページも届ける（ExplorePaging。Kotlin と同じ）。
        let firsts = successes.map { success in
            paging.map { ExplorePaging.firstPage(base, success, $0) } ?? published(base, "success", success, .null)
        }
        let more = paging.map { ExplorePaging.more(current, successes, $0, failure: defaultFailure) } ?? []
        let candidates = [published(base, "loading", value, .null)]
            + failures.map { published(base, "error", value, $0) }
            + firsts + more
        return candidates.filter { !$0.strictlyEquals(current) }.map {
            Operation(entry: nil, event: exploreDataEvent, list: nil, locals: [:], value: $0, source: source)
        }
    }

    /// データソースの値（`data.<名前>` で読める形）。`base` のほかのキーは残す。
    private static func published(_ base: [String: JsonValue], _ status: String, _ value: JsonValue, _ error: JsonValue) -> JsonValue {
        var out = base
        out["status"] = .string(status)
        out["value"] = value
        out["error"] = error
        return .object(out)
    }

    /// `swipeCards` のいちばん上のカードを `event` の向きに払う手（画面のユニットテストの `swipe` と同じ。仕様 14.4 節）。
    /// いちばん上の番号は `bind`（`SduiSwipeDeck.top`）から、`bind` が無い・読めないなら 0。残りのカードが無ければ `nil`。Kotlin と同じ。
    static func deckSwipe(
        _ entry: ExploreNode, event: String, props: [String: JsonValue], locals: [String: JsonValue], store: SduiStore,
        snapshot: JsonValue
    ) -> Operation? {
        let items = props.exactValue(forKey: "items")?.arrayValue ?? []
        // JsonValue は nil リテラルで .null になるので、null を外すのは Optional.none と書く（`nil` だと .null が残る）。
        let bindValue = props.exactValue(forKey: "bind").flatMap { value -> JsonValue? in value == .null ? Optional.none : value }
        let bindAt = "\(entry.location).props.bind"
        let bind = bindValue?.stringValue.flatMap(JsonPath.init(statePath:)).map { JsonPath([SduiStore.stateScope] + $0.segments) }
        var issues: [SduiIssue] = []
        // 読めない bind は報告して、無いときと同じく扱う（画面のユニットテストの実行器と同じ）。
        if bindValue != nil && bind == nil { issues.append(SduiIssue(.invalidProp, at: bindAt, "cannot read the swipeCards bind")) }
        // bind が無い・読めないなら、探索の状態に持つ払った数から（画面のユニットテストの実行器が中で数えるのと同じ）。Kotlin と同じ。
        var top = snapshot[exploreDecks]?[entry.location]?.numberValue.map { Int($0) } ?? 0
        if let bind {
            let sink = ExploreSink()
            top = SduiSwipeDeck.top(of: store.value(at: bind), count: items.count, location: bindAt, report: { sink.append($0) })
            issues += sink.issues
        }
        guard top < items.count else { return nil }
        var cardLocals = locals
        cardLocals["item"] = items[top]
        cardLocals["index"] = .number(Double(top))
        return Operation(
            entry: entry, event: event, list: entry.node.events[event], locals: cardLocals, value: .number(Double(top + 1)), bind: bind,
            deck: DeckSwipe(issues: issues, bound: bind != nil)
        )
    }

    /// 縦の `list` の行（`template` のルート）の `swipeActions` を押す手（仕様 14.1 節。先頭側 → 末尾側、それぞれ書いた順）。
    /// `list` の `axis` は `list` 自身のスコープで評価し、ボタンは行のスコープ（部品を使う行でも args は入れない）で実行する。Kotlin と同じ。
    static func swipeActions(_ entry: ExploreNode, scope: SduiScope) -> [Operation] {
        // sectionHeader のルートも項目の中として評価するが、払えるのは template のルート（行）だけ。
        guard let actions = entry.node.swipeActions, entry.location.hasSuffix(".template"), entry.path.count >= 2 else { return [] }
        let owner = entry.path[entry.path.count - 2]
        guard owner.type == "list", let ownerLocals = entry.locals(in: scope, report: nil, upTo: entry.path.count - 1) else { return [] }
        let ownerScope = ownerLocals.isEmpty ? scope : scope.adding(ownerLocals)
        if owner.propsBinding.evaluate(in: ownerScope, report: nil)["axis"]?.stringValue == "horizontal" { return [] }
        guard let rowLocals = entry.locals(in: scope, report: nil, ownArgs: false) else { return [] }
        let sides: [(name: String, buttons: [SduiMenuItem])] = [("leading", actions.leading), ("trailing", actions.trailing)]
        return sides.flatMap { side, buttons in
            buttons.enumerated().map { i, button in
                Operation(entry: entry, event: "swipeActions.\(side).\(i).onTap", list: button.onTap, locals: rowLocals, pick: i, side: side)
            }
        }
    }

    /// `list` の 1 行目を 2 行目の後ろへ動かす手（画面のユニットテストの `reorder` と同じ。もう一度起こすと並びは元に戻るので、並びの状態は 2 倍までしか
    /// 増えない）。動かせなければ `nil`。ほかの並びはたどらないので、書く `state` は `neverOperable` で確かめられない値とみなす。Kotlin と同じ。
    static func reorder(_ entry: ExploreNode, props: [String: JsonValue], locals: [String: JsonValue], store: SduiStore) -> Operation? {
        guard case let .write(bind, value, moved) = ScreenTestReorder.of(
            type: entry.node.type, props: props, from: 0, to: 1, current: { store.value(at: $0) }
        ) else { return nil }
        return Operation(
            entry: entry, event: "onReorder", list: entry.node.events["onReorder"], locals: locals.merging(moved) { $1 }, value: value, bind: bind,
            free: true, reorders: true
        )
    }
}
