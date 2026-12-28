/// アクション（`onTap` などに書くもの）。
///
/// 組み込みのアクションは型付きで、`custom` と未知の `type` は名前とパラメータのままアプリに渡します。
/// パラメータの中の `${}` は、実行するときに評価します（ここでは JSON のまま持ちます）。
public enum SduiAction: Sendable, Hashable {
    /// `state` を書き換える。`path` は `state.` を省いたパス（`${}` を含めば実行のときに決める）。
    case setState(path: SduiStatePath, value: JsonValue)
    /// データソースを取得し直す。
    case reload(source: String)
    /// データソースの続きのページを読み、前の値の後ろにつなぐ（`paging` を書いたデータソース。仕様 11.2 節）。
    case loadMore(source: String)
    /// データソースの値を、取得し直さずに `value` に替える（書き込みの応答で、カートなどを差し替える。仕様 11.5 節）。`value` は実行のときに評価する。
    case setData(source: String, value: JsonValue)
    /// 書き込み系のリクエストをアプリの Fetcher に送る。
    case request(request: JsonValue, onSuccess: SduiActionList, onFailure: SduiActionList)
    /// 画面遷移をアプリに頼む。`presentation` は開き方（上に積む・モーダル・下から出るシート・履歴を消して `route` の画面だけにする。
    /// シートの高さと移り方も持つ）。
    /// `onResult` は、開いた画面が `back` の `result` で値を返したときに、この画面で実行する列（一時スコープの `result` で
    /// 返った値を読む。仕様 1.5 節）。``SduiPresentation/root`` では使わない（パースで報告する）。
    case navigate(route: JsonValue, params: JsonValue, presentation: SduiPresentation = .push(), onResult: SduiActionList = .empty)
    /// 外部 URL・ディープリンクを開く。
    case openURL(url: JsonValue)
    /// 前の画面に戻る。`result` は開いた側（`navigate` の `onResult`）に返す値（式。実行のときに評価する）。
    /// `nil` は `result` を書いていない（値を返さない）。`result: null` は `null` を返す。
    case back(result: JsonValue? = nil)
    /// 解析イベントを送る。
    case track(name: JsonValue, params: JsonValue)
    /// 名前付きアクション（ドキュメントの `actions`）を呼ぶ。
    case call(name: String, args: JsonValue)
    /// 条件分岐。
    case `if`(condition: JsonValue, then: SduiActionList, else: SduiActionList)
    /// ダイアログを出すようアプリに頼む。アプリは選ばれたボタンの番号を `.handled(.number(i))` で返し、
    /// ランナーがそのボタンの `onTap` を実行する（ボタンを選ばずに閉じたら `.handled(.null)`）。
    /// `style` は出し方（中央のダイアログか、下から出る選択肢か）。
    case alert(title: JsonValue, message: JsonValue, buttons: [SduiAlertButton], style: SduiAlertStyle = .alert)
    /// 短いお知らせ（トースト・スナックバー）を出すようアプリに頼む。
    case toast(message: JsonValue)
    /// id が `target` の `textField` にフォーカスを移す（キーボードを出す）。`target` が `null` ならフォーカスを外す（キーボードを下げる）。
    /// `target` は実行のときに評価する（仕様 10 節）。
    case focus(target: JsonValue)
    /// 文と URL を OS の共有シートで出す（仕様 1.3 節）。`text`・`url` の少なくとも一方を書く。
    /// アプリのハンドラが処理しなければ（`notHandled`）、ライブラリの画面が OS の共有シートを出す。
    case share(text: JsonValue, url: JsonValue)
    /// 文をクリップボードに入れる。アプリのハンドラが処理しなければ、ライブラリの画面が OS のクリップボードに入れる。
    case copy(text: JsonValue)
    /// 触覚の反応（端末を短く震わせる）。アプリのハンドラが処理しなければ、ライブラリの画面が OS の触覚を鳴らす。
    case haptic(style: SduiHapticStyle)
    /// OS のこのアプリの設定画面（通知・位置などの許可を直す所）を開く（仕様 1.3 節）。
    /// アプリのハンドラが処理しなければ、ライブラリの画面が OS の標準で開く。
    case openSettings
    /// OS のレビュー依頼を出す（出すか・いつ出すかは OS が決める。仕様 1.3 節）。
    /// アプリのハンドラが処理しなければ、iOS はライブラリの画面が OS の標準で頼み、Android は `actionNotHandled` を報告して続ける
    /// （Android の OS 自体にはレビュー依頼の仕組みが無く、ストアのライブラリが要るため）。
    case requestReview
    /// 画面の中の `scroll`・`list`・`grid`（`id` が `target` のもの）のスクロールの位置を動かす（仕様 9 節）。
    /// ライブラリが描いた画面が受け持ち、アプリのハンドラには渡さない。
    case scrollTo(target: String, to: SduiScrollTo, animated: Bool)
    /// 画面の中の `swipeCards`（`id` が `target` のもの）のいちばん上のカードを、`direction` へ指で払ったときと同じに飛ばす
    /// （仕様 14.4 節）。ライブラリが描いた画面が受け持ち、アプリのハンドラには渡さない。
    case swipeCard(target: String, direction: SduiSwipeDirection)
    /// アプリ登録のハンドラに委譲する。ハンドラが `.handled(値)` を返したら `onSuccess` を、`.failed` を返したら
    /// `onFailure` を実行する（どちらも一時スコープの `result` で値を読む。`request` と同じ形）。ハンドラは
    /// `onSuccess`・`onFailure` を実行しない。
    case custom(name: String, params: JsonValue, onSuccess: SduiActionList = .empty, onFailure: SduiActionList = .empty)
    /// このライブラリが知らない `type`。アプリに `custom` と同じ形で渡す。
    case unknown(type: String, params: JsonValue)

    /// `type` の文字列。
    public var typeName: String {
        switch self {
        case .setState: "setState"
        case .focus: "focus"
        case .reload: "reload"
        case .loadMore: "loadMore"
        case .setData: "setData"
        case .request: "request"
        case .navigate: "navigate"
        case .openURL: "openURL"
        case .back: "back"
        case .track: "track"
        case .call: "call"
        case .if: "if"
        case .alert: "alert"
        case .toast: "toast"
        case .share: "share"
        case .copy: "copy"
        case .haptic: "haptic"
        case .openSettings: "openSettings"
        case .requestReview: "requestReview"
        case .scrollTo: "scrollTo"
        case .swipeCard: "swipeCard"
        case .custom: "custom"
        case let .unknown(type, _): type
        }
    }
}

extension SduiAction {
    /// アクション 1 つをパースします。不正なものは報告して `nil`。
    static func parse(_ value: JsonValue, location: String, issues: inout [SduiIssue]) -> SduiAction? {
        guard case let .object(f) = value else {
            issues.append(SduiIssue(.invalidAction, at: location, "action must be an object"))
            return nil
        }
        guard let type = f["type"]?.stringValue else {
            issues.append(SduiIssue(.invalidAction, at: location, "action needs a string 'type'"))
            return nil
        }
        func invalid(_ message: String) -> SduiAction? {
            issues.append(SduiIssue(.invalidAction, at: location, message))
            return nil
        }
        let params = f["params"] ?? .object([:])
        switch type {
        case "setState":
            return parseSetState(f, invalid: invalid)
        case "reload":
            guard let s = f["source"]?.nonEmptyString else { return invalid("reload needs 'source'") }
            return .reload(source: s)
        case "loadMore":
            guard let s = f["source"]?.nonEmptyString else { return invalid("loadMore needs 'source'") }
            return .loadMore(source: s)
        case "setData":
            guard let s = f["source"]?.nonEmptyString else { return invalid("setData needs 'source'") }
            guard let value = f["value"] else { return invalid("setData needs 'value'") }
            return .setData(source: s, value: value)
        case "request":
            guard let r = f["request"], r != .null else { return invalid("request needs 'request'") }
            return .request(
                request: r,
                onSuccess: SduiActionList.parse(f["onSuccess"], location: "\(location).onSuccess", issues: &issues),
                onFailure: SduiActionList.parse(f["onFailure"], location: "\(location).onFailure", issues: &issues)
            )
        case "navigate":
            return parseNavigate(f, params: params, location: location, issues: &issues)
        case "openURL":
            guard let url = f["url"], url != .null else { return invalid("openURL needs 'url'") }
            return .openURL(url: url)
        case "back":
            // キーがあれば（null を含めて）値を返す。
            return .back(result: f["result"])
        case "track":
            guard let name = f["name"], name != .null else { return invalid("track needs 'name'") }
            return .track(name: name, params: params)
        case "call":
            guard let name = f["name"]?.nonEmptyString else { return invalid("call needs 'name'") }
            return .call(name: name, args: f["args"] ?? .object([:]))
        case "if":
            guard let condition = f["condition"] else { return invalid("if needs 'condition'") }
            return .if(
                condition: condition,
                then: SduiActionList.parse(f["then"], location: "\(location).then", issues: &issues),
                else: SduiActionList.parse(f["else"], location: "\(location).else", issues: &issues)
            )
        case "alert":
            return parseAlert(f, location: location, issues: &issues)
        case "toast":
            guard let message = f["message"], message != .null else { return invalid("toast needs 'message'") }
            return .toast(message: message)
        case "focus":
            // null は「フォーカスを外す」なので書ける。キーが無いのは書き忘れとして読まない。
            // 後ろの id は 0.3 までの名前。
            guard let target = f["target"] ?? f["id"] else { return invalid("focus needs 'target' (null to clear the focus)") }
            return .focus(target: target)
        case "share":
            let text = f["text"] ?? .null
            let url = f["url"] ?? .null
            guard text != .null || url != .null else { return invalid("share needs 'text' or 'url'") }
            return .share(text: text, url: url)
        case "copy":
            guard let text = f["text"], text != .null else { return invalid("copy needs 'text'") }
            return .copy(text: text)
        case "haptic":
            return .haptic(style: SduiHapticStyle.parse(f["style"], location: location, issues: &issues))
        case "openSettings":
            return .openSettings
        case "requestReview":
            return .requestReview
        case "scrollTo":
            return parseScrollTo(f, invalid: invalid)
        case "swipeCard":
            guard let target = f["target"]?.nonEmptyString else { return invalid("swipeCard needs 'target'") }
            guard let raw = f["direction"]?.stringValue, let direction = SduiSwipeDirection(rawValue: raw) else {
                return invalid("swipeCard 'direction' must be 'left' or 'right'")
            }
            return .swipeCard(target: target, direction: direction)
        case "custom":
            guard let name = f["name"]?.nonEmptyString else { return invalid("custom needs 'name'") }
            return .custom(
                name: name, params: params,
                onSuccess: SduiActionList.parse(f["onSuccess"], location: "\(location).onSuccess", issues: &issues),
                onFailure: SduiActionList.parse(f["onFailure"], location: "\(location).onFailure", issues: &issues)
            )
        default:
            // 未知のアクションは、type 以外のキーをそのまま渡す。
            var rest = f
            rest["type"] = nil
            return .unknown(type: type, params: .object(rest))
        }
    }

    /// `setState` を読む。`path` はドット区切り。`${}` を含むパスは、実行のときに評価してから読む（仕様 9 節。list の項目ごとの値を書くため）。
    private static func parseSetState(_ f: [String: JsonValue], invalid: (String) -> SduiAction?) -> SduiAction? {
        guard let p = f["path"]?.stringValue else {
            return invalid("setState needs a dot-separated 'path'")
        }
        if SduiTemplate.hasMarker(p) { return .setState(path: .template(p), value: f["value"] ?? .null) }
        guard let path = JsonPath(parsing: p) else {
            return invalid("setState needs a dot-separated 'path'")
        }
        return .setState(path: .fixed(path), value: f["value"] ?? .null)
    }

    /// `navigate` を読む。`presentation` は `push`（null・省略）・`modal`・`sheet`・`root`。
    private static func parseNavigate(
        _ f: [String: JsonValue], params: JsonValue, location: String, issues: inout [SduiIssue]
    ) -> SduiAction? {
        func invalid(_ message: String) -> SduiAction? {
            issues.append(SduiIssue(.invalidAction, at: location, message))
            return nil
        }
        guard let route = f["route"], route != .null else { return invalid("navigate needs 'route'") }
        // null（指定なし）だけが既定の push。文字列でない値は、知らない値と同じく不正（仕様 1.3 節）。
        let p = f["presentation"] ?? .null
        // detents は sheet、transition は push・modal のときだけ読む（ほかでは知らないパラメータと同じく読み飛ばす。sheet は
        // 下から出るシートそのものが動き、root は履歴を入れ替える）。
        let presentation: SduiPresentation
        switch p == .null ? .push() : p.stringValue.flatMap(SduiPresentation.init(rawValue:)) {
        case .push: presentation = .push(transition: .parse(f["transition"], location: location, issues: &issues))
        case .modal: presentation = .modal(transition: .parse(f["transition"], location: location, issues: &issues))
        case .sheet: presentation = .sheet(.parse(f["detents"], location: location, issues: &issues))
        case .root: presentation = .root
        case nil: return invalid("presentation must be 'push', 'modal', 'sheet' or 'root'")
        }
        let onResult = SduiActionList.parse(f["onResult"], location: "\(location).onResult", issues: &issues)
        // root は履歴を入れ替え、結果を返す前の画面が残らないので、onResult は走らない（読んで捨てる）。
        if presentation == .root, !onResult.isEmpty {
            issues.append(SduiIssue(.invalidAction, at: "\(location).onResult", "onResult never runs with presentation 'root'"))
            return .navigate(route: route, params: params, presentation: presentation)
        }
        return .navigate(route: route, params: params, presentation: presentation, onResult: onResult)
    }

    /// `alert` を読む。`title` が要る。ボタンが読めなければ（報告して）読まない。
    private static func parseAlert(
        _ f: [String: JsonValue], location: String, issues: inout [SduiIssue]
    ) -> SduiAction? {
        func invalid(_ message: String) -> SduiAction? {
            issues.append(SduiIssue(.invalidAction, at: location, message))
            return nil
        }
        guard let title = f["title"], title != .null else { return invalid("alert needs 'title'") }
        guard let buttons = parseAlertButtons(f["buttons"], location: location, issues: &issues) else { return nil }
        let style = SduiAlertStyle.parse(f["style"], location: location, issues: &issues)
        return .alert(title: title, message: f["message"] ?? .null, buttons: buttons, style: style)
    }

    /// `scrollTo` を読む。`target` は空でない文字列。行き先は `to`（`top`・`bottom`）か `key` のどちらか 1 つ。
    /// `animated` は bool（省略・`null` は `true`）。`align` は `start`・`center`（省略・`null` は `start`。`key` のときだけ効く）。
    private static func parseScrollTo(
        _ f: [String: JsonValue], invalid: (String) -> SduiAction?
    ) -> SduiAction? {
        guard let target = f["target"]?.nonEmptyString else { return invalid("scrollTo needs 'target'") }
        let to = f["to"] ?? .null
        let key = f["key"] ?? .null
        var align = SduiScrollAlign.start
        switch f["align"] ?? .null {
        case .null: break
        case let value:
            guard let parsed = value.stringValue.flatMap(SduiScrollAlign.init(rawValue:)) else {
                return invalid("scrollTo 'align' must be 'start' or 'center'")
            }
            align = parsed
        }
        let destination: SduiScrollTo
        switch (to, key) {
        case (.null, .null):
            return invalid("scrollTo needs 'to' or 'key'")
        case (.null, _):
            destination = .key(key, align: align)
        case (.string("top"), .null):
            destination = .top
        case (.string("bottom"), .null):
            destination = .bottom
        case (_, .null):
            return invalid("scrollTo 'to' must be 'top' or 'bottom'")
        default:
            return invalid("scrollTo takes either 'to' or 'key', not both")
        }
        var animated = true
        switch f["animated"] ?? .null {
        case .null: break
        case let .bool(b): animated = b
        default: return invalid("scrollTo 'animated' must be a boolean")
        }
        return .scrollTo(target: target, to: destination, animated: animated)
    }

    /// `alert` のボタンを読む。形が誤っていたら報告して `nil`（`alert` ごと読み飛ばす）。
    /// 形を確かめ終えてから `onTap` を読むので、読み飛ばす `alert` の `onTap` の誤りは報告しない。
    private static func parseAlertButtons(
        _ value: JsonValue?, location: String, issues: inout [SduiIssue]
    ) -> [SduiAlertButton]? {
        func invalid(_ message: String) -> [SduiAlertButton]? {
            issues.append(SduiIssue(.invalidAction, at: location, message))
            return nil
        }
        guard let value, value != .null else { return [] }
        guard case let .array(items) = value else { return invalid("alert 'buttons' must be an array") }
        var shapes: [(fields: [String: JsonValue], label: JsonValue, role: SduiAlertButton.Role)] = []
        for item in items {
            guard case let .object(b) = item else { return invalid("alert button must be an object") }
            guard let label = b["label"], label != .null else { return invalid("alert button needs 'label'") }
            var role = SduiAlertButton.Role.default
            if let r = b["role"], r != .null {
                guard let s = r.stringValue, let parsed = SduiAlertButton.Role(rawValue: s) else {
                    return invalid("alert button 'role' must be 'default', 'cancel' or 'destructive'")
                }
                role = parsed
            }
            shapes.append((b, label, role))
        }
        if shapes.filter({ $0.role == .cancel }).count > 1 {
            return invalid("alert can have at most one 'cancel' button")
        }
        return shapes.enumerated().map { i, shape in
            SduiAlertButton(
                label: shape.label,
                role: shape.role,
                onTap: SduiActionList.parse(shape.fields["onTap"], location: "\(location).buttons.\(i).onTap", issues: &issues)
            )
        }
    }
}
