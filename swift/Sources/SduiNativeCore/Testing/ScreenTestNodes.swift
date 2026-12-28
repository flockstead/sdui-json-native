import Foundation

/// テストが指す先（仕様 `docs/spec/screen-tests.md` の「ノードの指し方」）。本文のノード（項目の中なら外側から順の項目の番号付き）か、
/// ナビゲーションのバーのボタン・検索欄。Kotlin の `Target` と同じ。
enum ScreenTestTarget {
    case node(ScreenTestFoundNode, indices: [Int])
    case bar(ScreenTestBarTarget)
}

/// バーは、`navigation.bar` が `hidden` でなければいつも出ていて押せる（`shown`）。`events` はボタンの `onTap`、
/// 検索欄の `onChange`・`onSubmit`・`onCancel`。
struct ScreenTestBarTarget {
    let location: String
    let events: [String: SduiActionList]
    let bind: JsonPath?
    let label: SduiBinding?
    let shown: Bool
}

/// 木の中のノードと、その場所・ルートからの道（ルートから自分まで）。`viaSlot` は `path` の各ノードを親のどのスロットから辿ったか
/// （子・ルートは `nil`）。
struct ScreenTestFoundNode {
    let node: SduiNode
    let location: String
    let path: [SduiNode]
    let viaSlot: [String?]

    /// `path` の各ノードが親の `template` か。
    var viaTemplate: [Bool] { viaSlot.map { $0 == "template" } }

    /// 自分を囲む項目（`template`）の段の数。
    var templateDepth: Int { viaTemplate.filter { $0 }.count }

    /// ルートから自分まで `visible` を見て、出ていれば自分の中の一時スコープ（部品の `args`、項目の `item`・`index`）を返す。どこかが偽なら `nil`。
    /// 描画と同じく、`async` のスロットは `data.<source>` で選ばれたものだけ、並び（`list`・`grid`・`pager`・`swipeCards`）の `empty` は
    /// 項目が無いとき（`swipeCards` は `bind` の番号で払い終えたときも）だけ、`panel` の中身は `bind` が `true` の間だけ出ているとみなす
    /// （`ignoringVisible` では見ない）。Kotlin と同じ。
    /// 部品を使うノードは、`visible` を使う側のスコープで見てから、中を `args` だけのスコープにする（描画と同じ。仕様 1.6 節）。
    /// 項目の中では、持ち主の `items` の `indices` 番目（外側から順）を `item` にする。`items` が配列でない・番号の項目が無いなら
    /// （`ignoringVisible` でも）`nil`。
    /// `upTo` は道の先頭から何個のノードまで見るか（行の持ち主の list のスコープを取るときは、行の手前まで）。Kotlin と同じ。
    func locals(
        in scope: SduiScope, indices: [Int], ignoringVisible: Bool = false, ownArgs: Bool = true, upTo: Int? = nil
    ) -> [String: JsonValue]? {
        var lets = ScreenTestLet()
        return locals(in: scope, indices: indices, ignoringVisible: ignoringVisible, ownArgs: ownArgs, upTo: upTo, lets: &lets)
    }

    /// `lets` に、辿ったノードの `let` を覚える。
    func locals(
        in scope: SduiScope, indices: [Int], ignoringVisible: Bool = false, ownArgs: Bool = true, upTo: Int? = nil,
        lets: inout ScreenTestLet
    ) -> [String: JsonValue]? {
        var locals: [String: JsonValue] = [:]
        var level = 0
        let viaTemplate = viaTemplate
        for (i, n) in path.prefix(upTo ?? path.count).enumerated() {
            if viaTemplate[i] {
                let owner = path[i - 1]
                let here = locals.isEmpty ? scope : scope.adding(locals)
                guard level < indices.count else { return nil }
                let index = indices[level]
                level += 1
                // row・column・stack が並べるのは 100 個まで（仕様 13 節）。
                if owner.repeatsTemplate, index >= SduiComponent.Row.maxItems { return nil }
                let items = owner.propsBinding.evaluate(in: here, report: nil)["items"]?.arrayValue ?? []
                guard index < items.count else { return nil }
                locals["item"] = items[index]
                locals["index"] = .number(Double(index))
            }
            let here = locals.isEmpty ? scope : scope.adding(locals)
            if !ignoringVisible, i > 0, !Self.slotShown(owner: path[i - 1], slot: viaSlot[i], in: here) { return nil }
            if !ignoringVisible, let visible = n.visible, !visible.evaluate(in: here, report: nil).isTruthy { return nil }
            // ownArgs が偽なら、自分（部品を使うノード）の args は入れない（使う側に書いた swipeActions は使う側のスコープで評価する）。
            if ownArgs || i < path.count - 1 {
                lets.enter(n, outside: locals)
                locals = n.innerLocals(base: scope, locals: locals, report: nil)
            }
        }
        return locals
    }

    /// 評価した props（出ていなくても評価する）。項目が無ければ `nil`。
    func props(in scope: SduiScope, indices: [Int]) -> [String: JsonValue]? {
        guard let locals = locals(in: scope, indices: indices) ?? locals(in: scope, indices: indices, ignoringVisible: true) else { return nil }
        return node.propsBinding.evaluate(in: scope.adding(locals), report: nil).objectValue ?? [:]
    }

    private static let asyncSlots: Set<String> = ["content", "loading", "error"]
    private static let collections: Set<String> = ["list", "grid", "pager", "swipeCards"]

    /// 親 `owner` のスロット `slot`（子なら `nil`）が今描かれているか（`async` の選ぶスロット、並びの `empty`、`panel` の中身）。
    /// ほかの子・スロットはいつも描かれている。Kotlin と同じ。
    private static func slotShown(owner: SduiNode, slot: String?, in scope: SduiScope) -> Bool {
        guard let slot else {
            // panel の中身は bind が true の間だけ描く（13 節。null・bool 以外は閉じている）。
            // template を繰り返す row・column・stack は、子を描かない。
            guard owner.type == "panel" else { return !owner.repeatsTemplate }
            let props = owner.propsBinding.evaluate(in: scope, report: nil).objectValue ?? [:]
            guard let bind = props.exactValue(forKey: "bind")?.stringValue.flatMap(JsonPath.init(statePath:)) else { return false }
            return scope.values[SduiStore.stateScope]?.value(at: bind) == .bool(true)
        }
        if owner.type == "async", asyncSlots.contains(slot) {
            let source = owner.fields.exactValue(forKey: "source")?.stringValue
            let published = source.flatMap { scope.values[SduiStore.dataScope]?.objectValue?.exactValue(forKey: $0) }
            return SduiAsyncPhase.of(published).rawValue == slot
        }
        if collections.contains(owner.type), slot == "empty" {
            let props = owner.propsBinding.evaluate(in: scope, report: nil).objectValue ?? [:]
            let count = props.exactValue(forKey: "items")?.arrayValue?.count ?? 0
            if count == 0 { return true }
            // swipeCards は bind の番号が項目の数に届けば払い終え（14.4 節）。bind の無い払い終えは実行器の中の番号なので見ない。
            guard owner.type == "swipeCards", let bind = props.exactValue(forKey: "bind")?.stringValue.flatMap(JsonPath.init(statePath:)) else {
                return false
            }
            let value = scope.values[SduiStore.stateScope]?.value(at: bind) ?? .null
            return SduiSwipeDeck.top(of: value, count: count, location: "", report: nil) >= count
        }
        return true
    }
}

/// `id` で指す先を引く。本文のノードと、ナビゲーションのバー（ボタンの `id`・検索欄の `navigation.search`）。
/// id はコードポイントの並びで比べる（正規化しない）。
struct ScreenTestNodeIndex {
    enum Hit {
        case found(ScreenTestTarget)
        case failed(String)
    }

    private enum Entry {
        case node(ScreenTestFoundNode)
        case bar(ScreenTestBarTarget)
        case duplicate
    }

    /// 検索欄を指す id。
    static let search = "navigation.search"
    /// 部品の使う側の `id` と中の `id` をつなぐ文字。
    private static let scope = "/"
    /// 壊れた入力でも止まる深さ（パースの入れ子の上限と同じ桁）。
    private static let maxDepth = 512
    private var byId: [[Unicode.Scalar]: Entry] = [:]

    init(_ root: SduiNode, navigation: SduiNavigation?) {
        visit(root, location: "body", ancestors: [], via: [nil], uses: [], depth: 0)
        // `bar: hidden` の画面はバーを描かない（仕様 1.4 節）ので、ボタン・検索欄は出ていないとみなす。
        let shown = navigation?.bar != .hidden
        for action in navigation?.buttons ?? [] {
            add(action.id, .bar(ScreenTestBarTarget(
                location: action.location, events: ["onTap": action.onTap], bind: nil, label: action.label, shown: shown
            )))
        }
        if let search = navigation?.search {
            let events = ["onChange": search.onChange, "onSubmit": search.onSubmit, "onCancel": search.onCancel]
            add(Self.search, .bar(ScreenTestBarTarget(location: Self.search, events: events, bind: search.bind, label: nil, shown: shown)))
        }
    }

    /// 同じ id が 2 つ以上あれば指せない（項目の中も外も、バーも同じ）。
    private mutating func add(_ id: String, _ entry: Entry) {
        let key = Array(id.unicodeScalars)
        byId[key] = byId[key] == nil ? entry : .duplicate
    }

    /// `uses` は自分を囲む部品の使う側（`componentArgs` を持つノード）の `id` を外側から順に（`id` の無い使う側は飛ばす）。
    /// 部品の中のノードは、そのままの `id` と、`uses` と自分の `id` を `/` でつないだ名前の両方で引ける（同じ部品を 2 回使う画面のため）。Kotlin と同じ。
    private mutating func visit(_ node: SduiNode, location: String, ancestors: [SduiNode], via: [String?], uses: [String], depth: Int) {
        if depth > Self.maxDepth { return }
        let path = ancestors + [node]
        if let id = node.id {
            let found = ScreenTestFoundNode(node: node, location: location, path: path, viaSlot: via)
            add(id, .node(found))
            if !uses.isEmpty { add((uses + [id]).joined(separator: Self.scope), .node(found)) }
        }
        var inner = uses
        if node.componentArgs != nil, let id = node.id { inner.append(id) }
        for (i, child) in node.children.enumerated() {
            visit(child, location: "\(location).children.\(i)", ancestors: path, via: via + [nil], uses: inner, depth: depth + 1)
        }
        // スロットの順は場所に効かない（id ごとに引くだけ）が、決まった順で回す。
        for key in utf16Sorted(node.slots.keys) {
            guard let slot = node.slots[key] else { continue }
            visit(slot, location: "\(location).\(key)", ancestors: path, via: via + [key], uses: inner, depth: depth + 1)
        }
    }

    /// `target` を引く。そのままの id が無ければ、末尾の `[番号]`（項目の番号。入れ子なら外側から `[i][j]`）を外した id の
    /// 項目の中のノードとして引く。番号の数は、そのノードを囲む項目の段の数と同じでなければならない。Kotlin と同じ。
    func find(_ target: String) -> Hit {
        switch byId[Array(target.unicodeScalars)] {
        case .duplicate?:
            return .failed("id が \(target) のものが 2 つ以上ある")
        case let .node(found)?:
            if found.templateDepth == 0 { return .found(.node(found, indices: [])) }
            let hint = String(repeating: "[0]", count: found.templateDepth)
            return .failed("\(target) は項目（template）の中にある。\(target)\(hint) のように項目の番号を付けて指す")
        case let .bar(bar)?:
            return .found(.bar(bar))
        case nil:
            break
        }
        guard let split = Self.splitIndices(target) else { return .failed(missing(target, target)) }
        let (base, indices) = split
        switch byId[Array(base.unicodeScalars)] {
        case nil:
            return .failed(missing(target, base))
        case .duplicate?:
            return .failed("id が \(base) のものが 2 つ以上ある")
        case let .node(found)? where found.templateDepth == indices.count:
            return .found(.node(found, indices: indices))
        case let .node(found)?:
            return .failed("\(base) を囲む項目は \(found.templateDepth) 段で、番号の数 \(indices.count) と合わない")
        case .bar?:
            return .failed("\(base) を囲む項目は 0 段で、番号の数 \(indices.count) と合わない")
        }
    }

    /// 無い id の報告。近い id を 3 つまで添える（TS・Kotlin の実行器と同じ）。
    private func missing(_ target: String, _ base: String) -> String {
        let near = screenTestNearIds(base, byId.keys.map { String(String.UnicodeScalarView($0)) })
        return "id が \(target) のものが無い" + (near.isEmpty ? "" : "（近い id: \(near.joined(separator: "・"))）")
    }


    /// 末尾の `[番号]` の並び（`0` か、0 で始まらない数字）を外す。無ければ `nil`。
    /// Kotlin の Int（32 ビット）に収まらない番号は、どの items にも無い項目（出ていない）として `Int32.max` にする（Kotlin と同じ）。
    private static func splitIndices(_ target: String) -> (String, [Int])? {
        var scalars = Array(target.unicodeScalars)
        var indices: [Int] = []
        var found = false
        while scalars.last == "]" {
            guard let open = scalars.lastIndex(of: "[") else { break }
            let digits = scalars[(open + 1)..<(scalars.count - 1)]
            guard !digits.isEmpty, digits.allSatisfy({ ("0"..."9").contains($0) }), digits.count == 1 || digits.first != "0" else { break }
            let number = Int32(String(String.UnicodeScalarView(digits))).map(Int.init) ?? Int(Int32.max)
            indices.insert(number, at: 0)
            scalars.removeSubrange(open...)
            found = true
        }
        guard found else { return nil }
        return (String(String.UnicodeScalarView(scalars)), indices)
    }
}
