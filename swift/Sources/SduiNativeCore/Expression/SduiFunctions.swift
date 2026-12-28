import Foundation

/// 式から呼べる、アプリが登録する純粋関数。
///
/// 同じ引数には同じ値を返し、副作用を持たないものにしてください（描画のたびに何度も呼ばれます）。
/// 組み込み関数と同じ名前は登録できますが、組み込み関数が優先されます。
public struct SduiFunction: Sendable {
    public let name: String
    let body: @Sendable ([JsonValue]) -> JsonValue

    public init(_ name: String, _ body: @escaping @Sendable ([JsonValue]) -> JsonValue) {
        self.name = name
        self.body = body
    }

    func call(_ args: [JsonValue]) -> JsonValue { body(args) }
}

/// アプリが登録した関数の表。
///
/// 関数は、式を評価したスレッドで呼ばれる。深い値の評価は sdui-json-native が作った別のスレッドで走ることがあるので、
/// どのスレッドから呼ばれても動くように書き、メインスレッドへ同期で戻って待たない（メインが評価を待っていると止まる）。
/// 深い値の評価はやり直すことがあり、そのとき同じ関数がもう一度呼ばれる。副作用を持たせない。
public struct SduiFunctions: Sendable {
    private var table: [String: SduiFunction] = [:]

    public init(_ functions: [SduiFunction] = []) {
        for f in functions { table[f.name] = f }
    }

    public subscript(name: String) -> SduiFunction? { table[name] }
}

/// 組み込み関数。引数の型が合わないときは `null` を返します。
enum SduiBuiltinFunctions {
    /// 報告を出すので、評価器が直接扱う組み込み関数（`SduiPattern`）。
    static let matchesName = "matches"
    /// 文言の表（スコープ）を引くので、評価器が直接扱う組み込み関数（16 節）。
    static let translateName = "t"
    /// 長すぎる結果を報告するので、評価器が直接扱う組み込み関数（5.4 節）。
    static let replaceName = "replace"

    /// `replace(s, a, b)`: `s` の中の `a` を、前から重ならずに全部 `b` に置き換えた文字列（UTF-16 のコード単位で比べ、正規化しない）。
    /// 引数が 3 つの文字列でなければ `.null`。`a` が空なら `s` のまま。結果が `SduiTemplate.maxLength`（UTF-16）を超えるなら `nil`
    /// （評価器が `evaluationStepLimit` を報告して `null` にする）。Kotlin の `SduiBuiltinFunctions.replace` と同じ。
    static func replace(_ args: [JsonValue]) -> JsonValue? {
        guard args.count == 3, case let .string(s) = args[0], case let .string(a) = args[1], case let .string(b) = args[2] else {
            return .null
        }
        let pattern = Array(a.utf16)
        if pattern.isEmpty { return .string(s) }
        let text = Array(s.utf16)
        let with = Array(b.utf16)
        let limit = SduiTemplate.maxLength
        var out: [UInt16] = []
        out.reserveCapacity(min(text.count, limit))
        var i = 0
        var over = false
        forEachMatch(text, pattern) { j in
            if out.count + (j - i) + with.count > limit {
                over = true
                return false
            }
            out.append(contentsOf: text[i ..< j])
            out.append(contentsOf: with)
            i = j + pattern.count
            return true
        }
        if over || out.count + (text.count - i) > limit { return nil }
        out.append(contentsOf: text[i...])
        return .string(String(decoding: out, as: UTF16.self))
    }

    /// 長すぎる結果を報告するので、評価器が直接扱う組み込み関数（5.4 節）。
    static let encodeUrlName = "encodeURL"

    /// `encodeURL(x)`: URL の一部（`?` より後ろの値など）に入れられる形の文字列。ASCII の英数字と `-_.!~*'()` 以外を、UTF-8 の
    /// バイトごとの `%XX`（大文字）にする（JavaScript の `encodeURIComponent` と同じ）。
    /// 数値・bool は埋め込みと同じ文字にしてから。ほかは `null`。長すぎるときは ``replace(_:)`` と同じ。
    static func encodeURL(_ args: [JsonValue]) -> JsonValue? {
        guard args.count == 1 else { return .null }
        switch args[0] {
        case .string, .number, .bool: break
        default: return .null
        }
        let hex = Array("0123456789ABCDEF".utf8)
        let plain = Set("-_.!~*'()".utf8)
        var out: [UInt8] = []
        for byte in SduiTemplate.embed(args[0]).utf8 {
            switch byte {
            case 0x30 ... 0x39, 0x41 ... 0x5A, 0x61 ... 0x7A: out.append(byte)
            case _ where plain.contains(byte): out.append(byte)
            default: out += [0x25, hex[Int(byte >> 4)], hex[Int(byte & 0xF)]]
            }
            if out.count > SduiTemplate.maxLength { return nil }
        }
        return .string(String(decoding: out, as: UTF8.self))
    }

    static let table: [String: @Sendable ([JsonValue]) -> JsonValue] = [
        "length": length,
        "isEmpty": isEmpty,
        "lowercase": { args in mapString(args) { $0.lowercased() } },
        "uppercase": { args in mapString(args) { $0.uppercased() } },
        "trim": { args in mapString(args) { trim($0) } },
        "halfwidth": { args in mapString(args) { halfwidth($0) } },
        "contains": contains,
        "toNumber": toNumber,
        "substring": substring,
    ]

    /// 全角の英数字・記号（U+FF01〜U+FF5E）と全角スペース（U+3000）を、対応する ASCII の文字にする。カタカナなどほかの文字は変えない。
    static func halfwidth(_ s: String) -> String {
        String(decoding: s.utf16.map { (c: UInt16) -> UInt16 in
            switch c {
            case 0xFF01 ... 0xFF5E: c - 0xFEE0
            case 0x3000: 0x20
            default: c
            }
        }, as: UTF16.self)
    }

    /// `substring(s, from)`・`substring(s, from, to)`: コードポイントで数えた `from` 番目から `to` 番目の手前までの文字列（`slice` の文字版）。
    ///
    /// 負の添字は末尾から数える。範囲の外は端に収め、`to` が `from` 以下なら空文字。添字が整数でない・`s` が文字列でなければ `null`。
    static func substring(_ args: [JsonValue]) -> JsonValue {
        guard args.count == 2 || args.count == 3, case let .string(s) = args[0] else { return .null }
        let scalars = Array(s.unicodeScalars)
        guard let range = SduiArrayFunctions.range(args, count: scalars.count) else { return .null }
        var out = String.UnicodeScalarView()
        out.append(contentsOf: scalars[range])
        return .string(String(out))
    }

    /// 数値はそのまま。文字列は前後の空白を除いて `-?[0-9]+(\.[0-9]+)?`（ASCII の数字だけ）なら数値。ほかは `null`。
    static func toNumber(_ args: [JsonValue]) -> JsonValue {
        guard args.count == 1 else { return .null }
        switch args[0] {
        case let .number(n): return .number(n)
        case let .string(s):
            let t = trim(s)
            guard isDecimal(Array(t.utf8)), let n = Double(t), n.isFinite else { return .null }
            return .number(n)
        default: return .null
        }
    }

    /// UTF-8 のバイト列が `-?[0-9]+(\.[0-9]+)?` か（受け付ける文字はどれも ASCII なので、バイトで見てよい）。
    private static func isDecimal(_ s: [UInt8]) -> Bool {
        var i = 0
        if i < s.count, s[i] == 0x2D { i += 1 }
        func digits() -> Bool {
            let start = i
            while i < s.count, (0x30 ... 0x39).contains(s[i]) { i += 1 }
            return i > start
        }
        guard digits() else { return false }
        if i < s.count, s[i] == 0x2E {
            i += 1
            guard digits() else { return false }
        }
        return i == s.count
    }

    /// 文字列はコードポイントの数、配列・オブジェクトは要素の数。
    static func length(_ args: [JsonValue]) -> JsonValue {
        guard args.count == 1 else { return .null }
        switch args[0] {
        case let .string(s): return .number(Double(s.unicodeScalars.count))
        case let .array(a): return .number(Double(a.count))
        case let .object(o): return .number(Double(o.count))
        default: return .null
        }
    }

    /// `null`・空文字列・空の配列・空のオブジェクトなら `true`。
    static func isEmpty(_ args: [JsonValue]) -> JsonValue {
        guard args.count == 1 else { return .null }
        switch args[0] {
        case .null: return .bool(true)
        case let .string(s): return .bool(s.isEmpty)
        case let .array(a): return .bool(a.isEmpty)
        case let .object(o): return .bool(o.isEmpty)
        default: return .bool(false)
        }
    }

    /// 配列なら要素に含まれるか（`==` と同じ比較）、文字列なら部分文字列か（コードポイントの並びで探す）。
    static func contains(_ args: [JsonValue]) -> JsonValue {
        guard args.count == 2 else { return .null }
        switch (args[0], args[1]) {
        case let (.array(items), needle):
            return .bool(items.contains { $0.strictlyEquals(needle) })
        case let (.string(haystack), .string(needle)):
            // 長い方は含まれない（`filter` で項目ごとに長い `needle` を並べ直さない）。
            if needle.utf8.count > haystack.utf8.count { return .bool(false) }
            return .bool(containsScalars(Array(haystack.unicodeScalars), Array(needle.unicodeScalars)))
        default:
            return .null
        }
    }

    /// `n` が `h` の部分列か。KMP で、長さの和に比例する時間で決める（#444。始点ごとに比べ直すと最悪で長さの積の時間かかり、
    /// 長い文字列で評価が戻らなかった）。
    static func containsScalars(_ h: [Unicode.Scalar], _ n: [Unicode.Scalar]) -> Bool {
        if n.isEmpty { return true }
        var found = false
        forEachMatch(h, n) { _ in
            found = true
            return false
        }
        return found
    }

    /// `h` の中の `n`（空でない）の始まりの位置を、前から重ならずに `visit` に渡す（`false` を返したら止める）。
    /// KMP で、長さの和に比例する時間で探す（`contains`・`replace`・`split` が使う）。
    static func forEachMatch<T: Equatable>(_ h: [T], _ n: [T], _ visit: (Int) -> Bool) {
        guard !n.isEmpty, h.count >= n.count else { return }
        // fail[i]: n[0...i] の、真の接頭辞かつ接尾辞であるもののうち最長の長さ。
        var fail = [Int](repeating: 0, count: n.count)
        var k = 0
        for i in 1 ..< n.count {
            while k > 0, n[i] != n[k] { k = fail[k - 1] }
            if n[i] == n[k] { k += 1 }
            fail[i] = k
        }
        k = 0
        for i in h.indices {
            while k > 0, h[i] != n[k] { k = fail[k - 1] }
            if h[i] == n[k] { k += 1 }
            if k == n.count {
                if !visit(i + 1 - k) { return }
                k = 0
            }
        }
    }

    private static func mapString(_ args: [JsonValue], _ f: (String) -> String) -> JsonValue {
        guard args.count == 1, case let .string(s) = args[0] else { return .null }
        return .string(f(s))
    }

    /// Unicode の White_Space に当たるコードポイント（全角スペース U+3000 を含む）。Kotlin 側と同じ表。
    static func isWhitespace(_ v: UInt32) -> Bool {
        switch v {
        case 0x09 ... 0x0D, 0x20, 0x85, 0xA0, 0x1680, 0x2000 ... 0x200A, 0x2028, 0x2029, 0x202F, 0x205F, 0x3000:
            true
        default:
            false
        }
    }

    /// 前後の空白（`isWhitespace`）を除きます。
    static func trim(_ s: String) -> String {
        let scalars = Array(s.unicodeScalars)
        var start = 0
        var end = scalars.count
        while start < end, isWhitespace(scalars[start].value) { start += 1 }
        while end > start, isWhitespace(scalars[end - 1].value) { end -= 1 }
        var out = String.UnicodeScalarView()
        out.append(contentsOf: scalars[start ..< end])
        return String(out)
    }
}
