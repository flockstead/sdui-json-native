import Foundation

/// 配列を作り替える組み込み関数（仕様 5.4 節）。どれも新しい配列を返し、元の値は変えません。
///
/// 1 つ目の引数の `null` は空の配列として読みます（まだ書いていない `state` に足せるように）。
/// 配列でも `null` でもない値・添字に整数でない値を渡したときは、ほかの関数と同じく報告なしで `null`。
/// 結果の要素数の上限は `maxCount`（`list` の項目の上限と同じ）。足して超えたら評価器が `null` にして報告します。
enum SduiArrayFunctions {
    /// 結果の配列の要素数の上限。
    static let maxCount = SduiComponent.List.maxItems

    /// 結果が上限を超えて、しかも引数のどの配列よりも長い（足したことで超えた）か。
    ///
    /// もとから上限を超える配列（サーバの JSON から入りうる）に `remove`・`move`・`slice`・`filter`・`sortBy` を使っても、
    /// `null` にして `setState` で一覧を消さないように、増えない結果には上限をかけない。
    static func exceedsLimit(_ count: Int, args: [JsonValue]) -> Bool {
        guard count > maxCount else { return false }
        let longest = args.map { if case let .array(a) = $0 { a.count } else { 0 } }.max() ?? 0
        return count > longest
    }

    static let table: [String: @Sendable ([JsonValue]) -> JsonValue] = [
        "append": append,
        "remove": remove,
        "toggle": toggle,
        "concat": concat,
        "slice": slice,
        "move": move,
        "filter": filter,
        "sortBy": sortBy,
        "every": every,
        "some": some,
        "sum": sum,
        "split": split,
        "pick": pick,
        "pluck": pluck,
        "indexOf": indexOf,
        "range": range,
        "keys": keys,
        "values": values,
    ]

    /// 長すぎる結果を報告するので、評価器が直接扱う関数（``join(_:)``）。
    static let joinName = "join"

    /// `join(a, 区切り)`・`join(a, 区切り, 'path')`: 要素（`path` があれば、その中の `path` の値）を、間に区切りを入れてつないだ文字列。
    ///
    /// 要素は `${}` の埋め込みと同じ形で文字にし、`null`（パスが無いものも）は飛ばす。空の配列・`null` は空文字。
    /// 結果が `SduiTemplate.maxLength`（UTF-16）を超えるなら `nil`（評価器が `evaluationStepLimit` を報告して `null` にする）。
    static func join(_ args: [JsonValue]) -> JsonValue? {
        guard args.count == 2 || args.count == 3, let a = items(args[0]), case let .string(separator) = args[1] else { return .null }
        var path: JsonPath?
        if args.count == 3 {
            guard case let .string(raw) = args[2], let parsed = JsonPath(parsing: raw) else { return .null }
            path = parsed
        }
        var out = ""
        var length = 0
        var first = true
        for element in a {
            let value = path.map { key(of: element, at: $0) } ?? element
            if value.isNull { continue }
            let piece = SduiTemplate.embed(value)
            length += piece.utf16.count + (first ? 0 : separator.utf16.count)
            if length > SduiTemplate.maxLength { return nil }
            if !first { out += separator }
            out += piece
            first = false
        }
        return .string(out)
    }

    /// `split(s, 区切り)`: `s` を区切りの所で前から分けた文字列の配列（`join` の逆。UTF-16 のコード単位で探し、正規化しない）。
    ///
    /// 区切りが無ければ `s` 1 つ、端や続いた区切りの間は空文字。文字列でない・区切りが空文字なら `null`。
    /// `maxCount` を超えたら、評価器が捨てるので 1 つ超えた所で分けるのをやめる。
    static func split(_ args: [JsonValue]) -> JsonValue {
        guard args.count == 2, case let .string(s) = args[0], case let .string(raw) = args[1] else { return .null }
        let separator = Array(raw.utf16)
        if separator.isEmpty { return .null }
        let text = Array(s.utf16)
        var out: [JsonValue] = []
        var start = 0
        SduiBuiltinFunctions.forEachMatch(text, separator) { i in
            out.append(.string(String(decoding: text[start ..< i], as: UTF16.self)))
            start = i + separator.count
            return out.count < maxCount
        }
        out.append(.string(String(decoding: text[start...], as: UTF16.self)))
        return .array(out)
    }

    /// `pick(o, キーの配列)`: オブジェクト `o` から、キーの並びの順に値を引いた配列（無いキーは `null`。同じ長さになる）。
    ///
    /// 数のキーは `${}` の埋め込みと同じ形の文字で引く（`setState` の `why.${item.id}` が書くキーと同じ）。ほかの型のキーは `null`。
    /// `o` の `null` は空のオブジェクト。
    static func pick(_ args: [JsonValue]) -> JsonValue {
        guard args.count == 2, let keys = items(args[1]), let fields = fields(args[0]) else { return .null }
        return .array(keys.map { key in
            switch key {
            case let .string(name): fields.exactValue(forKey: name) ?? .null
            case .number: fields.exactValue(forKey: SduiTemplate.embed(key)) ?? .null
            default: .null
            }
        })
    }

    /// `keys(o)`: オブジェクトのキーの配列。キーは UTF-16 のコード単位の順（JSON のオブジェクトは順番を持たないので、`sortBy` と同じ比べ方で並べる）。
    static func keys(_ args: [JsonValue]) -> JsonValue {
        guard args.count == 1, let fields = fields(args[0]) else { return .null }
        return .array(fields.keys.sorted(by: JsonValue.utf16Less).map { .string($0) })
    }

    /// `values(o)`: オブジェクトの値の配列。並びは `keys(o)` と同じ。
    static func values(_ args: [JsonValue]) -> JsonValue {
        guard args.count == 1, let fields = fields(args[0]) else { return .null }
        return .array(fields.sorted { JsonValue.utf16Less($0.key, $1.key) }.map(\.value))
    }

    /// `null` は空のオブジェクト、オブジェクトはその中身、ほかは読めない（`nil`）。
    private static func fields(_ v: JsonValue) -> [String: JsonValue]? {
        switch v {
        case .null: [:]
        case let .object(o): o
        default: nil
        }
    }

    /// `pluck(a, 'path')`: 要素の中の `path` の値だけの配列（同じ長さ。パスが無い要素は `null`）。要素の値の読み方は `filter` と同じ。
    static func pluck(_ args: [JsonValue]) -> JsonValue {
        guard args.count == 2, let a = items(args[0]), case let .string(raw) = args[1], let path = JsonPath(parsing: raw) else { return .null }
        return .array(a.map { key(of: $0, at: path) })
    }

    /// `indexOf(a, x)`: `a` の中で `==` で `x` と等しい最初の要素の番号（0 から）。無ければ `-1`。`a` の `null` は空の配列。
    ///
    /// 比べ方は `contains` と同じ（型が違えば等しくない・文字列は正規化しない）。配列でも `null` でもない `a` は `null`。
    static func indexOf(_ args: [JsonValue]) -> JsonValue {
        guard args.count == 2, let a = items(args[0]) else { return .null }
        return .number(Double(a.firstIndex { $0.strictlyEquals(args[1]) } ?? -1))
    }

    /// `range(from, to)`: `from` から `to` までの整数を 1 ずつ並べた配列（両端を含む）。`from` が `to` より大きければ空の配列。
    ///
    /// 整数でない・±2^53 の外の数（1 ずつ並べられない）なら `null`。``maxCount`` を超えたら、評価器が捨てるので 1 つ超えた所で並べるのをやめる。
    static func range(_ args: [JsonValue]) -> JsonValue {
        guard args.count == 2, let from = exactInteger(args[0]), let to = exactInteger(args[1]) else { return .null }
        return .array(from <= to ? (from ... min(to, from + maxCount)).map { .number(Double($0)) } : [])
    }

    /// `null` は空の配列、配列はそのまま、ほかは読めない（`nil`）。
    private static func items(_ v: JsonValue) -> [JsonValue]? {
        switch v {
        case .null: []
        case let .array(a): a
        default: nil
        }
    }

    /// 整数の数値なら `Int`。範囲は ±2^53 に収める（それより大きい数は、どの配列でも範囲外なので丸めてよい）。
    private static func integer(_ v: JsonValue) -> Int? {
        guard case let .number(n) = v, n.isFinite, n == n.rounded() else { return nil }
        return Int(max(-9_007_199_254_740_992, min(9_007_199_254_740_992, n)))
    }

    /// ±2^53 の中の整数だけを `Int` にする（``integer(_:)`` と違い、丸めない）。
    private static func exactInteger(_ v: JsonValue) -> Int? {
        guard case let .number(n) = v, abs(n) <= 9_007_199_254_740_992 else { return nil }
        return integer(v)
    }

    /// `append(a, x)`: 末尾に `x` を足した配列。
    static func append(_ args: [JsonValue]) -> JsonValue {
        guard args.count == 2, let a = items(args[0]) else { return .null }
        return .array(a + [args[1]])
    }

    /// `remove(a, x)`: `==` で `x` と等しい要素をすべて除いた配列。
    static func remove(_ args: [JsonValue]) -> JsonValue {
        guard args.count == 2, let a = items(args[0]) else { return .null }
        return .array(a.filter { !$0.strictlyEquals(args[1]) })
    }

    /// `toggle(a, x)`: `x` を含んでいれば `remove`、含んでいなければ `append`。
    static func toggle(_ args: [JsonValue]) -> JsonValue {
        guard args.count == 2, let a = items(args[0]) else { return .null }
        if a.contains(where: { $0.strictlyEquals(args[1]) }) {
            return .array(a.filter { !$0.strictlyEquals(args[1]) })
        }
        return .array(a + [args[1]])
    }

    /// `concat(a, b)`: 2 つの配列をつないだ配列。
    static func concat(_ args: [JsonValue]) -> JsonValue {
        guard args.count == 2, let a = items(args[0]), let b = items(args[1]) else { return .null }
        return .array(a + b)
    }

    /// `slice(a, from)`・`slice(a, from, to)`: `from` 以上 `to` 未満の部分（範囲は ``range(_:count:)``）。
    static func slice(_ args: [JsonValue]) -> JsonValue {
        guard args.count == 2 || args.count == 3, let a = items(args[0]), let range = range(args, count: a.count) else { return .null }
        return .array(Array(a[range]))
    }

    /// `slice`・`substring` の引数 `args`（2 番目が `from`、3 番目があれば `to`）が指す、`count` 個の並びの中の範囲。
    ///
    /// 負の添字は末尾から数える（`-1` は最後の要素）。範囲の外は端に収め、`to` が `from` 以下なら空。添字が整数でなければ `nil`。
    static func range(_ args: [JsonValue], count: Int) -> Range<Int>? {
        guard let from = integer(args[1]), let to = args.count == 3 ? integer(args[2]) : count else { return nil }
        func clamp(_ i: Int) -> Int { i < 0 ? max(0, count + i) : min(count, i) }
        let start = clamp(from)
        return start ..< max(start, clamp(to))
    }

    /// `move(a, from, to)`: `from` 番目の要素を抜き、`to` 番目に入れた配列（並べ替え）。
    ///
    /// どちらかの添字が 0〜要素数 − 1 の外なら、元の配列のまま（`setState` で一覧を消さないように）。
    static func move(_ args: [JsonValue]) -> JsonValue {
        guard args.count == 3, let a = items(args[0]), let from = integer(args[1]), let to = integer(args[2]) else {
            return .null
        }
        guard a.indices.contains(from), a.indices.contains(to) else { return .array(a) }
        var out = a
        let item = out.remove(at: from)
        out.insert(item, at: to)
        return .array(out)
    }

    /// 要素の中の `path` の値。要素がオブジェクト・配列でない・パスが無いときは `null`。
    private static func key(of element: JsonValue, at path: JsonPath) -> JsonValue {
        element.value(at: path) ?? .null
    }

    /// `filter(a, 'path', x)`: 要素の中の `path` の値が `==` で `x` と等しい要素だけの配列（並びは元のまま）。
    ///
    /// パスが無い・要素がオブジェクトでないときは、その要素の値を `null` として比べる（`x` が `null` なら残る）。
    ///
    /// `filter(a, 'path', op, x)`: `==` の代わりに `op`（`selection`）で比べる。
    static func filter(_ args: [JsonValue]) -> JsonValue {
        guard args.count == 3 || args.count == 4, let a = items(args[0]), case let .string(raw) = args[1], let path = JsonPath(parsing: raw) else {
            return .null
        }
        if args.count == 3 { return .array(a.filter { key(of: $0, at: path).strictlyEquals(args[2]) }) }
        guard let selects = selection(args[2], args[3]) else { return .null }
        return .array(a.filter { selects(key(of: $0, at: path)) })
    }

    /// `filter` の比べ方 `op` で、値を `x` と比べる関数。`==`・`!=`・`<`・`<=`・`>`・`>=` は式の演算子と同じ、`in`・`notIn` は
    /// 配列 `x` に含まれるか（`contains` と同じ比べ方）、`contains` は値が `x` を含むか（`contains(値, x)` が `true`）。知らない比べ方・`in` の相手が配列でなければ `nil`。
    private static func selection(_ op: JsonValue, _ x: JsonValue) -> ((JsonValue) -> Bool)? {
        guard case let .string(name) = op else { return nil }
        switch name {
        case "in", "notIn":
            guard case let .array(list) = x else { return nil }
            // 文字列と数は集合で引く（並びの長さどうしの積の時間がかからないように）。文字列は UTF-8 の並びで引く（Swift の String の
            // 等しさは NFC と NFD を同じとするため）。NaN はどの値とも等しくない。オブジェクト・配列などは、正規化した JSON が同じものとだけ比べる。
            var texts: Set<[UInt8]> = []
            var numbers: Set<Double> = []
            var others: [[UInt8]: [JsonValue]] = [:]
            for v in list {
                switch v {
                case let .string(s): texts.insert(Array(s.utf8))
                case let .number(n): if !n.isNaN { numbers.insert(n) }
                default: others[Array(v.canonicalJSON.utf8), default: []].append(v)
                }
            }
            let wanted = name == "in"
            return { [texts, numbers, others] v in
                let found = switch v {
                case let .string(s): texts.contains(Array(s.utf8))
                case let .number(n): numbers.contains(n)
                default: !others.isEmpty && (others[Array(v.canonicalJSON.utf8)] ?? []).contains { $0.strictlyEquals(v) }
                }
                return found == wanted
            }
        case "==": return { $0.strictlyEquals(x) }
        case "contains": return { SduiBuiltinFunctions.contains([$0, x]) == .bool(true) }
        case "!=": return { !$0.strictlyEquals(x) }
        default:
            guard let order = BinaryOperator(rawValue: name), [.less, .lessOrEqual, .greater, .greaterOrEqual].contains(order) else { return nil }
            return { Evaluator.compare(order, $0, x) == .bool(true) }
        }
    }

    /// `every(a, 'path', x)`: どの要素の中の `path` の値も `==` で `x` と等しいか（空の配列・`null` は `true`）。
    ///
    /// 要素の値の読み方は `filter` と同じ。「全部が満たす」は「満たさないものが無い」で書く（`!some(a, 'size', null)`）。
    static func every(_ args: [JsonValue]) -> JsonValue {
        guard args.count == 3, let a = items(args[0]), case let .string(raw) = args[1], let path = JsonPath(parsing: raw) else {
            return .null
        }
        return .bool(a.allSatisfy { key(of: $0, at: path).strictlyEquals(args[2]) })
    }

    /// `some(a, 'path', x)`: 要素の中の `path` の値が `==` で `x` と等しい要素があるか（空の配列・`null` は `false`）。
    static func some(_ args: [JsonValue]) -> JsonValue {
        guard args.count == 3, let a = items(args[0]), case let .string(raw) = args[1], let path = JsonPath(parsing: raw) else {
            return .null
        }
        return .bool(a.contains { key(of: $0, at: path).strictlyEquals(args[2]) })
    }

    /// `sum(a)`・`sum(a, 'path')`: 要素（`path` があれば、その中の `path` の値）の数を、前から順に足した数（空の配列・`null` は 0）。
    ///
    /// `null`（パスが無いものも）は飛ばし、文字列は `toNumber` と同じ決まりで数にする（金額を文字列で返す API のため。0.4.0）。
    /// 数にできない値があれば `null`（一部だけを足した額を見せない）。結果が有限でなければ `null`。
    static func sum(_ args: [JsonValue]) -> JsonValue {
        guard args.count == 1 || args.count == 2, let a = items(args[0]) else { return .null }
        var path: JsonPath?
        if args.count == 2 {
            guard case let .string(raw) = args[1], let parsed = JsonPath(parsing: raw) else { return .null }
            path = parsed
        }
        var total = 0.0
        for element in a {
            let value = path.map { key(of: element, at: $0) } ?? element
            if value.isNull { continue }
            var number = value
            if case .string = value { number = SduiBuiltinFunctions.toNumber([value]) }
            guard case let .number(n) = number else { return .null }
            total += n
        }
        return total.isFinite ? .number(total) : .null
    }

    /// `sortBy(a, 'path')`・`sortBy(a, 'path', 'desc')`: 要素の中の `path` の値で並べ替えた配列（安定）。
    ///
    /// 比べ方は `<` と同じ（数値どうし・文字列どうしだけ比べられる。文字列は UTF-16 のコード単位の順）。
    /// 数値の要素・文字列の要素・それ以外（`null`・真偽値・配列・オブジェクト・有限でない数・パスが無い）の順にまとめ、それ以外は元の並びのまま
    /// いちばん後ろに置く。`desc` は数値どうし・文字列どうしの順だけを逆にする（まとまりの順と、後ろに置く要素は変えない）。
    /// 3 つ目の引数は `'asc'` か `'desc'` だけ（ほかは `null`）。
    static func sortBy(_ args: [JsonValue]) -> JsonValue {
        guard args.count == 2 || args.count == 3, let a = items(args[0]), case let .string(raw) = args[1],
              let path = JsonPath(parsing: raw) else { return .null }
        var descending = false
        if args.count == 3 {
            guard case let .string(order) = args[2], order == "asc" || order == "desc" else { return .null }
            descending = order == "desc"
        }
        func rank(_ v: JsonValue) -> Int {
            switch v {
            // 有限でない数（アプリの値から入りうる NaN など）は順が決まらないので、それ以外のまとまりに入れる。
            case let .number(n): n.isFinite ? 0 : 2
            case .string: 1
            default: 2
            }
        }
        /// 同じまとまりの 2 つの値の順（-1・0・1）。それ以外のまとまりは 0（元の並び）。
        func order(_ l: JsonValue, _ r: JsonValue) -> Int {
            switch (l, r) {
            // 有限な数どうしだけ比べる。±Infinity は NaN・null と同じまとまりなので、大小で比べると順が推移的でなくなる。
            case let (.number(x), .number(y)) where x.isFinite && y.isFinite: x < y ? -1 : (x > y ? 1 : 0)
            case let (.string(x), .string(y)): JsonValue.utf16Less(x, y) ? -1 : (JsonValue.utf16Less(y, x) ? 1 : 0)
            default: 0
            }
        }
        let keyed = a.enumerated().map { (index: $0.offset, element: $0.element, key: key(of: $0.element, at: path)) }
        let sorted = keyed.sorted { l, r in
            let rl = rank(l.key), rr = rank(r.key)
            if rl != rr { return rl < rr }
            let o = descending ? order(r.key, l.key) : order(l.key, r.key)
            if o != 0 { return o < 0 }
            // 等しいときは元の並び（Swift の sorted は安定とは限らないので、添字で決める）。
            return l.index < r.index
        }
        return .array(sorted.map(\.element))
    }
}
