#if canImport(SwiftUI)
@_spi(Renderer) import SduiNativeCore
import SwiftUI

/// ライブラリ標準の画面の遷移（仕様 1.5 節）。`navigate`・`back` を受けて、iOS の標準の `NavigationStack`（積む・戻る）と
/// シート（`presentation: "modal"` は画面いっぱい、`"sheet"` は `detents` の高さで止まるシート）で画面を移る。
///
/// ```swift
/// SduiNavigationHost(root: "home", canOpen: { screens.contains($0) }) { entry, navigator in
///     MyScreen(route: entry.route)   // SduiView(document:env:) で描く。env の route に entry.params を入れるとよい
/// }
/// .sduiActionHandler(MyHandler())  // navigate・back 以外（と、canOpen が断った navigate）はこちらに届く
/// ```
///
/// - `navigate` の `route` が文字列で `canOpen` が `true` なら、ここで移る（積む・モーダル・`root` で入れ替え）。
///   それ以外の `navigate` と、最初の画面での `back` は、外側で渡したハンドラに回す（無ければ `actionNotHandled`）。
///   画面が上限（``SduiNavigationStack/maxEntries``）まで積んであれば、移らずに失敗にする。
/// - 画面のタイトルとボタン（1.4 節）は中の `SduiView` が標準のバーに出す。モーダルの最初の画面には、閉じるボタン（×）を出す
///   （sdui-json-native でない画面にも出す。`navigation.back: hidden` の sdui-json-native の画面には出さない。スワイプで閉じる操作は止めない）。
/// - 戻る・閉じる・スワイプで戻る・シートを下に払うは、どれも履歴をそのとおりに縮める（中の画面の `state` は捨てる）。
/// - `navigate` の `onResult` を付けて開いた画面が `back` の `result` で値を返すと、開いた画面の中の `SduiView` が
///   `onResult` を実行する（仕様 1.5 節）。下に払う・スワイプで戻る・×・`result` の無い `back` で閉じたときは実行しない。
/// - `link` に URL を渡すと、`links`（仕様 18.2 節）で行き先を決め、JSON の `navigate` と同じく開く。結果は `onLink` に届く
///   （下の ``init(root:params:canOpen:links:link:onLink:screen:)``）。
/// - 履歴はこのビューが持つ（`.id(...)` を変えると初めから）。プロセスの作り直しの後には戻さない。
public struct SduiNavigationHost<Screen: View>: View {
    @StateObject private var model: SduiNavigationModel
    /// 最後に開いた `link`（同じ値のままでは開き直さない。仕様 18.2 節）。
    @State private var handledLink: String?
    private let canOpen: @MainActor (String) -> Bool
    private let links: SduiDeepLinks
    private let link: String?
    private let onLink: @MainActor (String, Bool) -> Void
    private let screen: @MainActor (SduiNavigationStack.Entry, SduiNavigator) -> Screen

    @Environment(\.sduiActionHandler) private var outer
    @Environment(\.sduiTheme) private var theme

    /// - Parameters:
    ///   - root: 最初の画面の `route`。
    ///   - params: 最初の画面の `params`。
    ///   - canOpen: `navigate` の `route` をここで開くか。`false` ならアプリのハンドラに回す（外部のブラウザで開くなど）。
    ///   - screen: 履歴の 1 項目の画面。アプリのコードから移るときは ``SduiNavigator`` を使う。
    public init(
        root: String,
        params: JsonValue = .null,
        canOpen: @escaping @MainActor (String) -> Bool = { _ in true },
        @ViewBuilder screen: @escaping @MainActor (SduiNavigationStack.Entry, SduiNavigator) -> Screen
    ) {
        self.init(root: root, params: params, canOpen: canOpen, links: .empty, link: nil, screen: screen)
    }

    /// URL から画面を開くホスト（仕様 18.2 節）。`link` が `nil` なら、上の init と同じ。
    ///
    /// ```swift
    /// let links = try SduiDeepLinks.parse(data)    // タブの無いアプリは、links の配列を単独で読む（1 回だけ読んで持つ）
    /// @State private var link: String?
    ///
    /// SduiNavigationHost(root: "home", links: links, link: link, onLink: { url, opened in
    ///     link = nil                                  // 同じ URL がもう一度来ても開けるように、受け取ったら消す
    ///     if !opened, let url = URL(string: url) { openURL(url) }   // 当たらなければブラウザで開くなど
    /// }) { entry, navigator in MyScreen(route: entry.route, params: entry.params) }
    /// .onOpenURL { link = $0.absoluteString }
    /// ```
    ///
    /// - `link` が `nil` でない値になったとき（最初に出たときも）、`links` の ``SduiDeepLinks/match(_:canOpen:)`` に `canOpen` を
    ///   渡して行き先を決め、JSON の `navigate` と同じく開く（いちばん上の画面から）。
    /// - 開いたら `onLink(url, true)`。当たらない・`canOpen` が断った・上限で積めなかったときは `onLink(url, false)`。
    /// - 同じ値のままでは 2 回開かない（描き直し・ほかの引数の変化・出し直しでも）。`link` を `nil` に戻すと、次に同じ URL が来たら
    ///   開く。アプリは `onLink` で自分の値を `nil` に戻す。
    /// - 最後に入れた値が勝つ。開く前に別の値・`nil` に変わった URL は開かず、`onLink` も呼ばない。まだ開いていない URL は保存しない。
    ///
    /// - Parameters:
    ///   - root: 最初の画面の `route`。
    ///   - params: 最初の画面の `params`。
    ///   - canOpen: `navigate` の `route` をここで開くか。`false` ならアプリのハンドラに回す。URL の行き先にも使う。
    ///   - links: URL から開く画面の対応表（``SduiDeepLinks/parse(_:)-(Data)`` で読む）。
    ///   - link: 開く URL（`nil` なら何もしない）。
    ///   - onLink: `link` を開いたか（URL と、開けたら `true`）。
    ///   - screen: 履歴の 1 項目の画面。アプリのコードから移るときは ``SduiNavigator`` を使う。
    public init(
        root: String,
        params: JsonValue = .null,
        canOpen: @escaping @MainActor (String) -> Bool = { _ in true },
        links: SduiDeepLinks = .empty,
        link: String?,
        onLink: @escaping @MainActor (String, Bool) -> Void = { _, _ in },
        @ViewBuilder screen: @escaping @MainActor (SduiNavigationStack.Entry, SduiNavigator) -> Screen
    ) {
        _model = StateObject(wrappedValue: SduiNavigationModel(stack: SduiNavigationStack(root: root, params: params)))
        self.canOpen = canOpen
        self.links = links
        self.link = link
        self.onLink = onLink
        self.screen = screen
    }

    public var body: some View {
        // ハンドラが次に呼ぶものを、今の環境のものにする（描き直しの合図ではない）。
        let _ = model.update(outer: outer, canOpen: canOpen)
        let model = model
        let screen = screen
        SduiNavigationLayer(model: model, layer: 0, fallback: nil) { AnyView(screen($0, SduiNavigator(model: model))) }
            .environment(\.sduiActionHandler, model)
            // いちばん上の画面（navigation.appearance。仕様 1.4 節）かテーマで見た目を固定したら、バー・背景・シート・状態バーを
            // 含めた画面全体をその見た目にする（仕様 15.3 節）。テーマはホストの外側に付ける（`SduiNavigationHost(…).sduiTheme(theme)`）。
            // system・テーマなしなら何も付けない。
            .modifier(SduiHostColorScheme(scheme: model.topScreenScheme ?? theme?.fixedScheme))
            // URL から開く（仕様 18.2 節）。JSON の navigate と同じ。
            .modifier(SduiLinkOpener(link: link, handled: $handledLink) { [links, canOpen, onLink] url in
                onLink(url, SduiNavigator(model: model).open(url, links: links, canOpen: canOpen))
            })
    }
}

/// ``SduiNavigationHost`` の履歴を、アプリのコード（sdui-json-native でない画面のボタンなど）から動かすもの。
/// JSON の `navigate`・`back` と同じ規則で履歴を変える（`canOpen` は見ない）。``SduiTabHost`` の中では、`presentation: "root"` で
/// タブの最初の画面を指すと、JSON の `navigate` と同じくそのタブに移る。
@MainActor
public struct SduiNavigator {
    let model: SduiNavigationModel

    /// 今の履歴。
    public var stack: SduiNavigationStack { model.stack }

    /// `navigate` と同じ（`presentation` は開き方。シートの高さと移り方も持つ）。上限で移れなければ `false`。
    @discardableResult
    public func navigate(_ route: String, params: JsonValue = .null, presentation: SduiPresentation = .push()) -> Bool {
        if let handled = model.intercept?(route, params, presentation) { return handled }
        return model.change { $0.navigate(route, params: params, presentation: presentation) }
    }

    /// 1 つ前の画面に戻る（モーダルの最初の画面ならそのモーダルを閉じる）。最初の画面だけなら `false`。
    @discardableResult
    public func back() -> Bool {
        model.change { $0.back() }
    }

    /// `back` の `result` と同じ（閉じた画面を `onResult` 付きで開いた画面に `result` を返す）。最初の画面だけなら `false`。
    @discardableResult
    public func back(result: JsonValue) -> Bool {
        model.change { $0.back(result: result) }
    }

    /// [url] を `links` で当てて、JSON の `navigate` と同じく開く（仕様 18.2 節。`canOpen` は行き先の `route` に当てる）。
    /// 当たらない・`canOpen` が断った・上限で積めなかったら `false`。
    func open(_ url: String, links: SduiDeepLinks, canOpen: @MainActor (String) -> Bool) -> Bool {
        guard let target = links.match(url, canOpen: { canOpen($0) }) else { return false }
        return navigate(target.route, params: target.params, presentation: target.presentation)
    }

    /// いちばん上のモーダルを、中で積んだ画面ごと閉じる。モーダルが無ければ `false`。
    @discardableResult
    public func dismiss() -> Bool {
        model.change { $0.dismiss() }
    }
}
#endif
