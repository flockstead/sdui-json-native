/// `setState` の書き先（`state.` を省いたパス）。Kotlin の `SduiStatePath` と同じ。
public enum SduiStatePath: Sendable, Hashable {
    /// パースのときに決まるパス。
    case fixed(JsonPath)
    /// `${}` を含むパス（`liked.${item.id}`）。実行の直前に評価して埋め込みの文字列にし、ドット区切りのパスとして読む
    /// （読めなければ `actionFailed`）。
    case template(String)
}

/// `alert` の出し方（仕様 1.3 節）。Kotlin の `SduiAlertStyle` と同じ。
public enum SduiAlertStyle: String, Sendable, Hashable, CaseIterable {
    /// 画面の中央のダイアログ（iOS の `alert`、Android の `AlertDialog`）。既定。
    case alert
    /// 下から出る選択肢の並び（iOS の `confirmationDialog`、Android の下から出るシートの一覧）。
    case actionSheet

    /// `alert` の `style` を読む。省略・`null` は ``alert``。知らない値・文字列でない値は `invalidAction` を報告して
    /// ``alert`` で読む（`alert` 自体は読む。新しい版で増える出し方を、古いアプリがダイアログで出せるように）。
    static func parse(_ value: JsonValue?, location: String, issues: inout [SduiIssue]) -> SduiAlertStyle {
        guard let value, value != .null else { return .alert }
        if let style = value.stringValue.flatMap(SduiAlertStyle.init(rawValue:)) { return style }
        issues.append(SduiIssue(.invalidAction, at: "\(location).style", "alert 'style' must be 'alert' or 'actionSheet'"))
        return .alert
    }
}

/// `haptic` の種類（仕様 1.3 節）。Kotlin の `SduiHapticStyle` と同じ。
public enum SduiHapticStyle: String, Sendable, Hashable, CaseIterable {
    /// 軽い反応（選択の切り替えなど）。
    case light
    /// ふつうの反応。既定。
    case medium
    /// 成功の知らせ。
    case success
    /// 注意の知らせ。
    case warning
    /// 失敗の知らせ。
    case error

    /// `haptic` の `style` を読む。省略・`null` は ``medium``。知らない値・文字列でない値は `invalidAction` を報告して
    /// ``medium`` で読む（`haptic` 自体は読む。新しい版で増える種類を、古いアプリがふつうの反応で鳴らせるように）。
    static func parse(_ value: JsonValue?, location: String, issues: inout [SduiIssue]) -> SduiHapticStyle {
        guard let value, value != .null else { return .medium }
        if let style = value.stringValue.flatMap(SduiHapticStyle.init(rawValue:)) { return style }
        issues.append(SduiIssue(
            .invalidAction, at: "\(location).style", "haptic 'style' must be 'light', 'medium', 'success', 'warning' or 'error'"
        ))
        return .medium
    }
}

/// `scrollTo` の行き先（評価する前）。Kotlin の `SduiScrollTo` と同じ。
public enum SduiScrollTo: Sendable, Hashable {
    /// 先頭（横の並びでは書く向きの始まりの側。左から右の言語では左端）。
    case top
    /// 末尾（横の並びでは書く向きの終わりの側。左から右の言語では右端）。
    case bottom
    /// `scroll` のすぐ中の子の `id`、`list`・`grid` の項目のキー（`key` で引いた値）。`${}` を書ける。
    case key(JsonValue, align: SduiScrollAlign = .start)
}

/// `scrollTo` の `key` の先を、並びの枠のどこに合わせるか（`align`）。Kotlin の `SduiScrollAlign` と同じ。
public enum SduiScrollAlign: String, Sendable, Hashable {
    /// 並びの先頭の側（既定）。
    case start
    /// 並びの枠の真ん中。端まで動ききる項目は、端で止まる。
    case center
}

/// `alert` のボタン。
public struct SduiAlertButton: Sendable, Hashable {
    /// ボタンの役割。見た目（太字・赤など）と、取り消しのボタンの置き場所を決める。
    public enum Role: String, Sendable, Hashable {
        /// ふつうのボタン。
        case `default`
        /// 取り消し。1 つの `alert` に 1 つまで。
        case cancel
        /// 削除など、元に戻せない操作。
        case destructive
    }

    /// ボタンの文字。ハンドラに渡すときは評価し終えた値で、文字列とは限らない（式の誤りなら `null`）。
    /// 文字列でなければ、`${}` の埋め込みと同じ規則で文字列にして表示する。
    public var label: JsonValue
    /// ボタンの役割。既定は `default`。
    public var role: Role
    /// 選ばれたときに実行するアクション列。ハンドラは実行しない（ランナーが実行する）。
    public var onTap: SduiActionList

    public init(label: JsonValue, role: Role = .default, onTap: SduiActionList = .empty) {
        self.label = label
        self.role = role
        self.onTap = onTap
    }
}
