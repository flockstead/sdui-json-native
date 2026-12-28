import Foundation

/// ``SduiAppDocument`` のタブの式を評価した、描く値。Kotlin の `SduiAppTab` と同じ。
public struct SduiAppTab: Sendable, Hashable, Identifiable {
    /// アプリの中で一意の名前。
    public let id: String
    /// タブの名前。アイコンで描くときも読み上げに使う。
    public let label: String
    /// アイコンの名前。`nil` なら文字だけ。
    public let icon: String?
    /// 選んでいるときのアイコンの名前（書いていなければ `nil`）。
    public let selectedIcon: String?
    /// アイコンの画像（書いていなければ `nil`）。
    public let iconImage: SduiAppIconImage?
    /// タブの最初の画面の `route`。
    public let route: String
    /// 最初の画面の `params`。
    public let params: JsonValue
    /// バッジ。`nil` は出さない、空文字は印（点）だけ、それ以外はその文字。
    public let badge: String?
    /// 骨格の中の場所（`tabs.<元の添字>`）。画像を取れなかったときの報告に使う。
    public let location: String

    /// 描く画像の URL（仕様 18 節）。選んでいるときは `selectedUrl`、無い・まだ読めていないなら `url`。選んでいないときは `url`。
    /// 読めている画像が無ければ `nil`（``iconName(selected:exists:)`` の絵で描く）。`loaded` は、その URL の画像を読めているか。
    public func iconImageUrl(selected: Bool, loaded: (String) -> Bool) -> String? {
        guard let iconImage else { return nil }
        if selected, let url = iconImage.selectedUrl, loaded(url) { return url }
        return loaded(iconImage.url) ? iconImage.url : nil
    }

    /// 描くアイコンの名前（仕様 18 節）。選んでいるときは `selectedIcon`、無ければ `icon` + `.fill`（`exists` がその絵を
    /// 持つと言えば）、無ければ `icon`。選んでいないときは `icon`。`nil` なら文字だけ。
    /// `exists` は、アプリが登録した絵か組み込みにその名前があるか。
    public func iconName(selected: Bool, exists: (String) -> Bool) -> String? {
        guard selected else { return icon }
        if let selectedIcon { return selectedIcon }
        guard let icon else { return nil }
        let filled = icon + ".fill"
        return exists(filled) ? filled : icon
    }
}

/// 下のタブのアイコンの画像（仕様 18 節の `iconImage`）。絵の形だけを使い、名前のアイコンと同じ色で塗る。Kotlin の `SduiAppIconImage` と同じ。
public struct SduiAppIconImage: Sendable, Hashable {
    /// 画像の URL。
    public let url: String
    /// 選んでいるときの画像の URL。`nil` なら `url`。
    public let selectedUrl: String?

    public init(url: String, selectedUrl: String? = nil) {
        self.url = url
        self.selectedUrl = selectedUrl
    }

    /// 取る画像の URL（同じものは 1 つにまとめる）。
    public var urls: [String] {
        guard let selectedUrl, !sameText(selectedUrl, url) else { return [url] }
        return [url, selectedUrl]
    }
}

/// タブを切り替えるときの動き（仕様 18 節）。Kotlin の `SduiAppTabTransition` と同じ。
public enum SduiAppTabTransition: String, Sendable, Hashable, CaseIterable {
    /// その OS の標準（既定）。iOS は `TabView` の標準どおり、すぐ切り替える。Android は Material の「フェードスルー」
    /// （前の画面が薄れて消えてから、次の画面が少し小さい所から浮かび上がる）。
    case standard
    /// 動かさず、すぐ切り替える。
    case none
}
