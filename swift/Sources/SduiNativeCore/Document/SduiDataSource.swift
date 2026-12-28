import Foundation

/// データソースの宣言。
@_spi(Renderer) public struct SduiDataSource: Sendable, Hashable {
    public enum Load: String, Sendable, Hashable {
        /// ノード（画面）が表示されたときに読む（既定）。
        case onAppear
        /// `reload` アクションで初めて読む。
        case manual
    }

    /// アプリの Fetcher に渡すリクエストの記述。中身はライブラリでは解釈しない（`${}` は評価してから渡す）。
    public internal(set) var request: JsonValue
    public internal(set) var load: Load
    /// 変わったら取得し直す、Store のパス（`state.reviewSort`）。
    public internal(set) var reloadOn: [JsonPath]
    /// 取得前の値。
    public internal(set) var initial: JsonValue?
    /// 続きのページを足す取り方（`loadMore`）。書いていなければ `nil`（仕様 11.2 節）。
    public internal(set) var paging: Paging? = nil
    /// 表示中に、前の取得が終わってからこの秒数ごとに取得し直す（仕様 11.3 節）。書いていなければ `nil`。
    /// 読んだ値は `minRefreshInterval`〜`maxRefreshInterval` に収めてある。
    public internal(set) var refreshInterval: Double? = nil
    /// 購読型の取得で値が届いたときの扱い（仕様 11.4 節）。既定は差し替え。
    public internal(set) var mode: Mode = .replace
    /// `mode` が `append` のときに残す項目の数・コードポイントの数（1〜`maxAppendLimit`）。
    public internal(set) var limit: Int = SduiDataSource.defaultAppendLimit
    /// `refreshInterval` に `${式}` を書いたときの式（そのときの `refreshInterval` は `nil`）。取得が終わるたびと、
    /// 時が来たときに評価し直し、`resolveRefreshInterval` で秒にする（`null`・0 以下なら止める。仕様 11.3 節）。
    public internal(set) var refreshIntervalExpression: JsonValue? = nil

    /// 購読で届いた値の扱い。
    public enum Mode: String, Sendable, Hashable {
        /// 差し替える（既定）。
        case replace
        /// 今の値に足す（配列は後ろにつなぎ、文字列は連結する）。
        case append
    }

    /// `limit` の既定。
    public static let defaultAppendLimit = 1000
    /// `limit` の上限（`list` の項目の上限と同じ）。
    public static let maxAppendLimit = 10000

    /// `refreshInterval` の下限（秒）。これより短い値は下限にして報告する（サーバへの負荷を抑えるため）。
    public static let minRefreshInterval: Double = 5
    /// `refreshInterval` の上限（秒。1 日）。
    public static let maxRefreshInterval: Double = 86400

    /// 続きのページを足す取り方。パスはどれも取得した値（1 ページ分の応答）の中のパス。
    ///
    /// `items`・`cursor`・`hasMore` には、パスの代わりに候補のパスの配列（1〜8 個）も書ける。
    /// 読み方で答えの形が変わる API（同じ一覧を、絞り方によって別の欄で返す GraphQL など）のため。
    /// 前から順に見て、`items` は値が配列の最初の候補、`cursor`・`hasMore` は値が `null` でない最初の候補を使う（仕様 11.2 節）。
    public struct Paging: Sendable, Hashable {
        /// 項目の配列のパスの候補（1 つ以上）。空のパスなら値そのものが配列。
        public let itemsCandidates: [JsonPath]
        /// 次のページを指す値（カーソル）のパスの候補。`request` の `${page.cursor}` に渡す。書かなければ空。
        public let cursorCandidates: [JsonPath]
        /// 続きがあるかの真偽のパスの候補。書かなければ空で、最後のページが空になるまで続きがあるとみなす。
        public let hasMoreCandidates: [JsonPath]
        /// 続きのページを足す向き。既定は後ろ（`append`）。
        public let direction: Direction

        /// パスの候補の数の上限。
        static let maxPathCandidates = 8

        /// 項目の配列のパス（候補の最初）。
        public var items: JsonPath { itemsCandidates.first ?? .root }
        /// カーソルのパス（候補の最初。書いていなければ `nil`）。
        public var cursor: JsonPath? { cursorCandidates.first }
        /// 続きがあるかのパス（候補の最初。書いていなければ `nil`）。
        public var hasMore: JsonPath? { hasMoreCandidates.first }

        /// `value` の中で項目の配列を指すパス。値が配列の最初の候補、どれも配列でなければ最初の候補。
        public func itemsPath(in value: JsonValue) -> JsonPath {
            itemsCandidates.first { path in
                if case .array? = value.value(at: path) { return true }
                return false
            } ?? items
        }

        /// `value` の中の項目の配列（どの候補も配列でなければ `nil`）。
        public func items(in value: JsonValue) -> [JsonValue]? {
            if case let .array(found)? = value.value(at: itemsPath(in: value)) { return found }
            return nil
        }

        /// `value` の中のカーソル（`null` でない最初の候補の値。無ければ `null`）。
        public func cursor(in value: JsonValue) -> JsonValue {
            Self.firstPresent(cursorCandidates, in: value) ?? .null
        }

        /// `value` の中の「続きがあるか」の値（`null` でない最初の候補の値）。`hasMore` を書いていなければ `nil`。
        public func hasMore(in value: JsonValue) -> JsonValue? {
            // JsonValue は nil リテラルで .null になるので、三項演算子の nil に頼らず guard で Optional の nil を返す。
            guard !hasMoreCandidates.isEmpty else { return nil }
            return Self.firstPresent(hasMoreCandidates, in: value) ?? .null
        }

        private static func firstPresent(_ paths: [JsonPath], in value: JsonValue) -> JsonValue? {
            for path in paths {
                if let found = value.value(at: path), found != .null { return found }
            }
            return nil
        }

        /// 続きのページを、今の項目のどちら側に足すか（仕様 11.2 節）。
        public enum Direction: String, Sendable, Hashable {
            /// 後ろに足す（新しいものが下に増える一覧。既定）。
            case append
            /// 前に足す（チャットの古いメッセージのように、上へ読み返す一覧）。
            case prepend
        }

        init(items: [JsonPath], cursor: [JsonPath] = [], hasMore: [JsonPath] = [], direction: Direction = .append) {
            itemsCandidates = items
            cursorCandidates = cursor
            hasMoreCandidates = hasMore
            self.direction = direction
        }

        static func parse(_ value: JsonValue, location: String, issues: inout [SduiIssue]) -> Paging? {
            guard case let .object(f) = value else {
                issues.append(SduiIssue(.invalidDataSource, at: location, "paging must be an object"))
                return nil
            }
            /// 読めなければ報告して `nil`。無い・`null` は `.some([])`。空文字は `allowRoot` のときだけ値そのもの。
            /// 配列なら候補のパスの並び（1〜`maxPathCandidates` 個。どれか 1 つでも読めなければ全体を読めないものとする）。
            func paths(_ key: String, allowRoot: Bool) -> [JsonPath]? {
                guard let raw = f[key], raw != .null else { return [] }
                func one(_ entry: JsonValue) -> JsonPath? {
                    if allowRoot, entry.stringValue == "" { return .root }
                    if let s = entry.stringValue { return JsonPath(parsing: s) }
                    return nil
                }
                if case let .array(entries) = raw {
                    let found = entries.compactMap(one)
                    if !entries.isEmpty, entries.count <= maxPathCandidates, found.count == entries.count { return found }
                } else if let found = one(raw) {
                    return [found]
                }
                issues.append(SduiIssue(.invalidDataSource, at: "\(location).\(key)", "\(key) must be a dot path in the response, or an array of 1 to \(maxPathCandidates) of them"))
                return nil
            }
            for key in f.keys.sorted(by: JsonValue.utf16Less) where !["items", "cursor", "hasMore", "direction"].contains(key) {
                issues.append(SduiIssue(.invalidDataSource, at: "\(location).\(key)", "unknown paging key '\(key)'"))
            }
            let items = paths("items", allowRoot: true)
            let cursor = paths("cursor", allowRoot: false) ?? []
            let hasMore = paths("hasMore", allowRoot: false) ?? []
            var direction = Direction.append
            if let raw = f["direction"], raw != .null {
                if let s = raw.stringValue, let d = Direction(rawValue: s) {
                    direction = d
                } else {
                    issues.append(SduiIssue(.invalidDataSource, at: "\(location).direction", "direction must be 'append' or 'prepend'"))
                }
            }
            guard let items else { return nil }
            guard !items.isEmpty else {
                issues.append(SduiIssue(.invalidDataSource, at: "\(location).items", "paging needs 'items'"))
                return nil
            }
            return Paging(items: items, cursor: cursor, hasMore: hasMore, direction: direction)
        }
    }

    static func parseTable(_ value: JsonValue?, location: String, issues: inout [SduiIssue]) -> [String: SduiDataSource] {
        guard let value, value != .null else { return [:] }
        guard case let .object(table) = value else {
            issues.append(SduiIssue(.invalidDataSource, at: location, "data must be an object"))
            return [:]
        }
        var out: [String: SduiDataSource] = [:]
        for key in table.keys.sorted(by: JsonValue.utf16Less) {
            if let source = parse(table[key] ?? .null, location: "\(location).\(key)", issues: &issues) {
                out[key] = source
            }
        }
        return out
    }

    static func parse(_ value: JsonValue, location: String, issues: inout [SduiIssue]) -> SduiDataSource? {
        guard case let .object(f) = value else {
            issues.append(SduiIssue(.invalidDataSource, at: location, "data source must be an object"))
            return nil
        }
        guard let request = f["request"], request != .null else {
            issues.append(SduiIssue(.invalidDataSource, at: location, "data source needs 'request'"))
            return nil
        }
        var load = Load.onAppear
        if let l = f["load"] {
            if let s = l.stringValue, let parsed = Load(rawValue: s) {
                load = parsed
            } else {
                issues.append(SduiIssue(.invalidDataSource, at: "\(location).load", "load must be 'onAppear' or 'manual'"))
            }
        }
        var reloadOn: [JsonPath] = []
        if let r = f["reloadOn"] {
            if case let .array(items) = r {
                for (i, item) in items.enumerated() {
                    // data.* を許すと、取得の結果がまた取得を呼んで止まらなくなるので、state と env だけにする。
                    if let s = item.stringValue, let path = JsonPath(parsing: s),
                       path.segments.first == "state" || path.segments.first == "env" {
                        if !reloadOn.contains(path) { reloadOn.append(path) }
                    } else {
                        issues.append(SduiIssue(
                            .invalidDataSource, at: "\(location).reloadOn.\(i)", "reloadOn entries must be state.* or env.* paths"
                        ))
                    }
                }
            } else {
                issues.append(SduiIssue(.invalidDataSource, at: "\(location).reloadOn", "reloadOn must be an array"))
            }
        }
        var paging: Paging?
        if let p = f["paging"], p != .null {
            paging = Paging.parse(p, location: "\(location).paging", issues: &issues)
        }
        var refreshInterval: Double?
        var refreshIntervalExpression: JsonValue?
        if let r = f["refreshInterval"], r != .null {
            if case let .string(text) = r, SduiTemplate.hasMarker(text) {
                refreshIntervalExpression = r
            } else {
                refreshInterval = parseRefreshInterval(r, location: "\(location).refreshInterval", issues: &issues)
            }
        }
        var mode = Mode.replace
        if let m = f["mode"], m != .null {
            if let s = m.stringValue, let parsed = Mode(rawValue: s) {
                mode = parsed
            } else {
                issues.append(SduiIssue(.invalidDataSource, at: "\(location).mode", "mode must be 'replace' or 'append'"))
            }
        }
        if mode == .append, paging != nil {
            issues.append(SduiIssue(.invalidDataSource, at: "\(location).mode", "mode 'append' cannot be used with paging"))
            mode = .replace
        }
        var limit = defaultAppendLimit
        if let l = f["limit"], l != .null {
            if case let .number(n) = l, n.isFinite, n == n.rounded(.down) {
                let clamped = min(max(n, 1), Double(maxAppendLimit))
                limit = Int(clamped)
                if clamped != n {
                    issues.append(SduiIssue(.invalidDataSource, at: "\(location).limit", "limit must be between 1 and \(maxAppendLimit)"))
                }
            } else {
                issues.append(SduiIssue(.invalidDataSource, at: "\(location).limit", "limit must be an integer"))
            }
        }
        return SduiDataSource(
            request: request, load: load, reloadOn: reloadOn, initial: f["initial"], paging: paging, refreshInterval: refreshInterval,
            mode: mode, limit: limit, refreshIntervalExpression: refreshIntervalExpression
        )
    }

    /// 式の `refreshInterval` を評価した値を秒にする（仕様 11.3 節）。`null`・0 以下の数は止める（`nil`、報告しない）。
    /// 0 より大きい数は `minRefreshInterval`〜`maxRefreshInterval` に収め、外なら報告する。数でも `null` でもなければ報告して止める。
    static func resolveRefreshInterval(_ value: JsonValue, location: String, issues: inout [SduiIssue]) -> Double? {
        if value == .null { return nil }
        guard case let .number(n) = value, n.isFinite else {
            issues.append(SduiIssue(.invalidDataSource, at: location, "refreshInterval must evaluate to a number of seconds or null"))
            return nil
        }
        if n <= 0 { return nil }
        return parseRefreshInterval(value, location: location, issues: &issues)
    }

    /// `refreshInterval` を読む。数でなければ報告して `nil`。範囲の外なら範囲に収めて報告する。
    static func parseRefreshInterval(_ value: JsonValue, location: String, issues: inout [SduiIssue]) -> Double? {
        guard case let .number(n) = value, n.isFinite else {
            issues.append(SduiIssue(.invalidDataSource, at: location, "refreshInterval must be a number of seconds"))
            return nil
        }
        let clamped = min(max(n, minRefreshInterval), maxRefreshInterval)
        if clamped != n {
            issues.append(SduiIssue(
                .invalidDataSource, at: location,
                "refreshInterval must be between \(JsonNumberFormat.canonical(minRefreshInterval)) and \(JsonNumberFormat.canonical(maxRefreshInterval)) seconds"
            ))
        }
        return clamped
    }
}
