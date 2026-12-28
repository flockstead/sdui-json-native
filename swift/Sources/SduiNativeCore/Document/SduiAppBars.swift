import Foundation

/// 下のタブのバーの色（仕様 18 節）。どちらも `nil` なら OS の既定（iOS の `TabView`、Android の Material 3 の `NavigationBar`）。
/// 色はテーマの `@color/<名前>` でも書ける。そのときは名前を `tintToken`・`backgroundToken` に残し、描くときに
/// `resolved(theme:scheme:report:)` でテーマから引く。Kotlin の `SduiAppTabBar` と同じ。
public struct SduiAppTabBar: Sendable, Hashable {
    /// 選んでいるタブのアイコンと文字の色。
    public var tint: SduiColor?
    /// バーの背景の色。
    public var background: SduiColor?
    /// `tint` を `@color/<名前>` で書いたときの名前（そのとき `tint` は `nil`）。
    public var tintToken: String?
    /// `background` を `@color/<名前>` で書いたときの名前（そのとき `background` は `nil`）。
    public var backgroundToken: String?

    public init(tint: SduiColor? = nil, background: SduiColor? = nil, tintToken: String? = nil, backgroundToken: String? = nil) {
        self.tint = tint
        self.background = background
        self.tintToken = tintToken
        self.backgroundToken = backgroundToken
    }

    /// テーマの色を引いた、描く色（トークンは無くなる）。`theme` の `scheme` の見た目の色（ダークなら `darkColors` が勝つ。
    /// 仕様 15.3 節）で引く。テーマが無い・その名前の色が無ければ、その色は `nil`（OS の既定）にして、
    /// `invalidApp@tabBar.<キー>` を `report` に流す。
    public func resolved(theme: SduiTheme?, scheme: SduiColorScheme, report: SduiIssueReporter? = nil) -> SduiAppTabBar {
        guard tintToken != nil || backgroundToken != nil else { return self }
        let colors = theme?.resolved(for: scheme).colors ?? [:]
        func look(_ token: String?, _ literal: SduiColor?, _ key: String) -> SduiColor? {
            guard let token else { return literal }
            if let color = colors.exactValue(forKey: token) { return color }
            report?(SduiIssue(.invalidApp, at: "tabBar.\(key)", "@color/\(token) is not in the theme"))
            return nil
        }
        return SduiAppTabBar(tint: look(tintToken, tint, "tint"), background: look(backgroundToken, background, "background"))
    }
}

/// 上のバー（画面のタイトルのバー。iOS の `NavigationStack` のバー、Android の Material 3 の `TopAppBar`）の色（仕様 18 節）。
/// `nil` なら OS の既定。色はテーマの `@color/<名前>` でも書ける。そのときは名前を `backgroundToken`・`tintToken`・`titleToken` に
/// 残し、描くときに `resolved(theme:scheme:report:)` でテーマから引く。`tint` はバーのボタン（戻る・閉じる・`actions`）の色、`title` は
/// 題の文字の色で、書かなければ見た目の向き（ライト・ダーク）に合った OS の色。iOS は `tint` をバーにだけ掛け、画面の中のボタンには
/// 伝えない。Kotlin の `SduiAppNavigationBar` と同じ。
public struct SduiAppNavigationBar: Sendable, Hashable {
    /// バーの背景の色。
    public var background: SduiColor?
    /// `background` を `@color/<名前>` で書いたときの名前（そのとき `background` は `nil`）。
    public var backgroundToken: String?
    /// バーのボタン（戻る・閉じる・`actions`）の色。
    public var tint: SduiColor?
    /// `tint` を `@color/<名前>` で書いたときの名前（そのとき `tint` は `nil`）。
    public var tintToken: String?
    /// 題の文字の色。
    public var title: SduiColor?
    /// `title` を `@color/<名前>` で書いたときの名前（そのとき `title` は `nil`）。
    public var titleToken: String?

    public init(
        background: SduiColor? = nil, tint: SduiColor? = nil, title: SduiColor? = nil,
        backgroundToken: String? = nil, tintToken: String? = nil, titleToken: String? = nil
    ) {
        self.background = background
        self.backgroundToken = backgroundToken
        self.tint = tint
        self.tintToken = tintToken
        self.title = title
        self.titleToken = titleToken
    }

    /// テーマの色を引いた、描く色（トークンは無くなる）。引き方は `SduiAppTabBar.resolved(theme:scheme:report:)` と同じ。
    /// その名前の色が無ければその色は `nil`（OS の既定）にして、`invalidApp@navigationBar.<キー>` を `report` に流す。
    public func resolved(theme: SduiTheme?, scheme: SduiColorScheme, report: SduiIssueReporter? = nil) -> SduiAppNavigationBar {
        guard backgroundToken != nil || tintToken != nil || titleToken != nil else { return self }
        let colors = theme?.resolved(for: scheme).colors
        func look(_ token: String?, _ color: SduiColor?, _ key: String) -> SduiColor? {
            guard let token else { return color }
            let found = colors?.exactValue(forKey: token)
            if found == nil {
                report?(SduiIssue(.invalidApp, at: "navigationBar.\(key)", "@color/\(token) is not in the theme"))
            }
            return found
        }
        return SduiAppNavigationBar(
            background: look(backgroundToken, background, "background"),
            tint: look(tintToken, tint, "tint"),
            title: look(titleToken, title, "title")
        )
    }
}
