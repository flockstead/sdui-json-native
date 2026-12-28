import Foundation

/// 画面ドキュメント（スキーマ v1 のルート）。
///
/// ```json
/// { "version": 1, "state": {…}, "data": {…}, "actions": {…}, "navigation": {…}, "components": {…}, "body": { "type": "column", … } }
/// ```
///
/// `components` の部品（仕様 1.6 節）は、パースのときに使う場所へ展開します（展開したノードは ``SduiNode/componentArgs`` を持つ）。
///
/// ノード単体の JSON（`{"type": "column", …}`）も、`body` だけを持つドキュメントとして読みます。
public struct SduiDocument: Sendable {
    /// このライブラリが読めるスキーマの版。
    public static let supportedVersion = 1

    public internal(set) var version: Int
    /// `state` の初期値（オブジェクト）。
    public internal(set) var state: JsonValue
    /// 画面のルートで宣言したデータソース。
    @_spi(Renderer) public internal(set) var data: [String: SduiDataSource]
    /// 名前付きアクション（`call` で呼ぶ）。
    public internal(set) var actions: [String: SduiActionList]
    @_spi(Renderer) public internal(set) var body: SduiNode
    /// 画面のタイトルとナビゲーションバー（1.4 節）。書いていなければ `nil`。
    public internal(set) var navigation: SduiNavigation? = nil
    /// パースの途中で見つかった問題。描画はこれがあっても続けられます。
    public internal(set) var issues: [SduiIssue]
    /// 式が `env.now`（今の時刻）を読むか（`SduiNowClock.reads`）。読む画面だけ、レンダラが `env.now` を進めて描き直す。
    public internal(set) var readsNow = false

    /// JSON のバイト列からパースします。JSON として不正、またはルートが読めない形のときだけエラーになります。
    public static func parse(_ data: Data) throws -> SduiDocument {
        try parse(data, componentLibrary: .empty)
    }

    public static func parse(_ string: String) throws -> SduiDocument {
        try parse(Data(string.utf8))
    }

    public static func parse(_ json: JsonValue) throws -> SduiDocument {
        try parse(json, componentLibrary: .empty)
    }

    /// 部品の束（``SduiComponentLibrary``。画面とは別に配った部品）を使ってパースします。画面の `components` に無い名前の
    /// `@component/名前` は、束の部品を展開します（仕様 1.6 節）。
    public static func parse(_ data: Data, componentLibrary library: SduiComponentLibrary) throws -> SduiDocument {
        // 読んだ JSON の値も大きいスタックのスレッドで作って捨てる（深い値を手放す再帰も、小さいスタックでは落ちうる）。
        try SduiDeepStack.runThrowing(deep: true) { try parseOnThisThread(JsonParser.parse(Array(data)), library: library) }
    }

    /// JSON の文字列から、部品の束を使ってパースします。
    public static func parse(_ string: String, componentLibrary library: SduiComponentLibrary) throws -> SduiDocument {
        try parse(Data(string.utf8), componentLibrary: library)
    }

    /// 読んだ JSON の値から、部品の束を使ってパースします。
    public static func parse(_ json: JsonValue, componentLibrary library: SduiComponentLibrary) throws -> SduiDocument {
        // 部品の木・式・バインディングを再帰で読むので、いつも大きいスタックのスレッドで読む（入れ子が上限の内側でも、
        // 小さいスタックのスレッドで落ちた）。画面を読むのは画面を開くときだけなので、スレッドを作る手間は小さい。
        try SduiDeepStack.runThrowing(deep: true) { try parseOnThisThread(json, library: library) }
    }

    private static func parseOnThisThread(_ json: JsonValue, library: SduiComponentLibrary) throws -> SduiDocument {
        guard case let .object(root) = json else {
            throw SduiDocumentError.rootIsNotAnObject
        }
        // ノード単体（旧形式）: ルートに type があり body が無い。
        if root["body"] == nil, root["type"] != nil {
            return try parseSingleNode(json, library: library)
        }

        var issues: [SduiIssue] = []
        let version = parseVersion(root["version"], supported: supportedVersion, issues: &issues)
        let state = parseState(root["state"], issues: &issues)
        let data = SduiDataSource.parseTable(root["data"], location: "data", issues: &issues)

        let actions = parseActions(root["actions"], issues: &issues)

        let navigation = SduiNavigation.parse(root["navigation"], location: "navigation", issues: &issues)

        let components = SduiComponentTable.parse(root["components"], library: library.tableEntries, issues: &issues)
        guard let bodyValue = root["body"],
              let body = SduiNode.parse(bodyValue, location: "body", issues: &issues, components: components)
        else {
            throw SduiDocumentError.invalidBody
        }
        issues.append(contentsOf: components.expansionIssues)
        return SduiDocument(
            version: version, state: state, data: data, actions: actions, body: body, navigation: navigation, issues: issues,
            readsNow: SduiNowClock.reads(json) || components.libraryReadsNow
        )
    }

    /// ノード単体（旧形式）のルートを、state・data・actions の無い画面として読む。
    private static func parseSingleNode(_ json: JsonValue, library: SduiComponentLibrary) throws -> SduiDocument {
        var issues: [SduiIssue] = []
        let components = SduiComponentTable()
        components.library = library.tableEntries
        guard let body = SduiNode.parse(json, location: "body", issues: &issues, components: components) else {
            throw SduiDocumentError.invalidBody
        }
        issues.append(contentsOf: components.expansionIssues)
        return SduiDocument(
            version: supportedVersion, state: .object([:]), data: [:], actions: [:], body: body, issues: issues,
            readsNow: SduiNowClock.reads(json) || components.libraryReadsNow
        )
    }

    /// `state`。無い・`null` なら空のオブジェクト。オブジェクトでなければ報告して空のオブジェクト。
    private static func parseState(_ value: JsonValue?, issues: inout [SduiIssue]) -> JsonValue {
        guard let value, value != .null else { return .object([:]) }
        guard case .object = value else {
            issues.append(SduiIssue(.invalidState, at: "state", "state must be an object"))
            return .object([:])
        }
        return value
    }

    /// `actions`（名前の付いたアクション列の表）。キーは UTF-16 の順に読む（報告の順を決めるため）。オブジェクトでなければ報告して空。
    private static func parseActions(_ value: JsonValue?, issues: inout [SduiIssue]) -> [String: SduiActionList] {
        guard let value, value != .null else { return [:] }
        guard case let .object(table) = value else {
            issues.append(SduiIssue(.invalidAction, at: "actions", "actions must be an object"))
            return [:]
        }
        var actions: [String: SduiActionList] = [:]
        for key in table.keys.sorted(by: JsonValue.utf16Less) {
            actions[key] = SduiActionList.parse(table[key], location: "actions.\(key)", issues: &issues)
        }
        return actions
    }
}

public enum SduiDocumentError: Error, Sendable, Equatable {
    /// ルートが JSON のオブジェクトでない。
    case rootIsNotAnObject
    /// `body`（またはノード単体のルート）が読めない。
    case invalidBody
}
