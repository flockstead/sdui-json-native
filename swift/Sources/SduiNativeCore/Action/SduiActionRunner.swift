import Foundation

/// アクション列を実行した結果。
@_spi(Renderer) public enum SduiRunOutcome: Sendable, Hashable {
    /// 最後まで実行した。
    case completed
    /// 途中で失敗して止まった（`finally` は実行した）。
    case failed
    /// 取り消された（`Task` のキャンセル）。続くアクションも `finally` も実行していない。
    case cancelled
}

/// アクション列を実行します。
///
/// 決まりは `docs/spec/schema-v1.md` の 9 節と、共有の表 `schema/samples/actions/` にあります。
/// - 列は順に実行し、前のアクション（`request` など）の完了を待ってから次に進む。失敗したらそこで止まる。
/// - パラメータの `${}` は、そのアクションを実行する直前に評価する（前のアクションの書き込みが見える）。
/// - `finally` は、列が成功しても失敗しても実行する。
@MainActor
@_spi(Renderer) public struct SduiActionRunner {
    /// `call` の入れ子の上限（仕様 9 節）。
    static let maxCallDepth = 32
    /// 1 回の実行で実行するアクションの数の上限（仕様 9 節）。
    static let maxActions = 1000
    /// `setState` のパスの区切りの数の上限（仕様 9 節）。
    static let maxStatePathSegments = SduiStateLimits.maxPathSegments

    private let store: SduiStore
    private let actions: [String: SduiActionList]
    private let handler: (any SduiActionHandler)?
    private let fetcher: (any SduiDataFetcher)?
    private let functions: SduiFunctions
    private let strings: SduiStrings
    private let report: SduiIssueReporter?
    private let reload: (@MainActor (String) async -> SduiActionResult)?
    private let loadMore: (@MainActor (String) async -> SduiActionResult)?
    private let setData: (@MainActor (String, JsonValue) -> SduiActionResult)?
    private let scroll: (@MainActor (SduiScrollRequest) async -> SduiActionResult)?
    private let swipe: (@MainActor (String, SduiSwipeDirection) async -> SduiActionResult)?
    private let focus: (@MainActor (String?) async -> Bool)?
    /// 式の評価の印（無いキーの読み・型の食い違い）を受け取る先。画面の状態をたどる検査（`SduiScreenExplorer`）だけが付ける。
    var probe: SduiEvaluationProbe?
    /// 式から見えるノードの `data`（仕様 11.1 節）。`scoped(to:)` で替える。
    private var dataScope = SduiDataScope()

    /// - Parameters:
    ///   - actions: `call` で呼べる名前付きアクション（ドキュメントの `actions`）。
    ///   - reload: `reload` で呼ぶ、データソースの取り直し。返事の扱いはアプリのハンドラと同じ（`notHandled` や `nil` なら
    ///     `actionNotHandled` を報告して続ける）。データソースの実行をコアに入れるときに、この引数はコアの型に置き換える予定。
    ///   - loadMore: `loadMore` で呼ぶ、データソースの続きのページの取得（`SduiDataSources.loadMore(_:)`）。返事の扱いは `reload` と同じ。
    ///   - setData: `setData` で呼ぶ、データソースの値の差し替え（`SduiDataSources.write(_:to:)`）。返事の扱いは `reload` と同じ。
    ///   - scroll: `scrollTo` で呼ぶ、画面の並びのスクロール。画面は次の描画を待ってから（同じ列の前の `setState` が描かれてから）
    ///     行き先を引く。動かし始めたら `handled`（動き終わるのは待たない）、`target` の並びが無い・行き先が無いなら `notHandled`
    ///     （`actionNotHandled` を報告して続ける）。`nil` なら `scrollTo` を報告して飛ばす。
    ///   - swipe: `swipeCard` で呼ぶ、画面の `swipeCards` のカードを払う操作（`id`・向き）。画面は次の描画を待ってから、`id` の
    ///     重ねたカードのいちばん上を飛ばし始めたら `handled`（飛び終わるのは待たない）、重ねたカードが無い・残りが無い・飛ばしている
    ///     途中なら `notHandled`（`actionNotHandled` を報告して続ける）。`nil` なら `swipeCard` を報告して飛ばす。
    ///   - focus: `focus` で呼ぶ、入力欄のフォーカスの移し替え（レンダラが渡す）。次の描画を待ってから（直前の `setState` で
    ///     出した欄にも移せるように）、`id` の欄にフォーカスを移せたら（`nil` なら外せたら）`true`。`false` なら `actionFailed` を報告して失敗にする。`nil` なら `actionNotHandled` を報告して続ける。
    public init(
        store: SduiStore,
        actions: [String: SduiActionList] = [:],
        handler: (any SduiActionHandler)? = nil,
        fetcher: (any SduiDataFetcher)? = nil,
        functions: SduiFunctions = SduiFunctions(),
        report: SduiIssueReporter? = nil,
        strings: SduiStrings = SduiStrings(),
        reload: (@MainActor (String) async -> SduiActionResult)? = nil,
        loadMore: (@MainActor (String) async -> SduiActionResult)? = nil,
        setData: (@MainActor (String, JsonValue) -> SduiActionResult)? = nil,
        scroll: (@MainActor (SduiScrollRequest) async -> SduiActionResult)? = nil,
        swipe: (@MainActor (String, SduiSwipeDirection) async -> SduiActionResult)? = nil,
        focus: (@MainActor (String?) async -> Bool)? = nil
    ) {
        self.strings = strings
        self.store = store
        self.actions = actions
        self.handler = handler
        self.fetcher = fetcher
        self.focus = focus
        self.functions = functions
        self.report = report
        self.reload = reload
        self.loadMore = loadMore
        self.setData = setData
        self.scroll = scroll
        self.swipe = swipe
    }

    /// 式から `data` の範囲（ノードに書いた `data`。仕様 11.1 節）が見える実行器を返します。
    ///
    /// レンダラは、`data` を持つノードに入るたびに、その子孫のイベントをこの実行器で実行します。`reload`・`loadMore`・`setData` の先は
    /// 作るときに渡した処理のままなので、同じ範囲で引くものを渡してください。
    public func scoped(to data: SduiDataScope) -> SduiActionRunner {
        var copy = self
        copy.dataScope = data
        return copy
    }

    /// アクション列を実行します。
    ///
    /// - Parameters:
    ///   - location: 報告に使う、列の場所（`body.children.0.onTap`）。中のアクションの場所はパース時と同じになる
    ///     （`location.0`・`location.do.0`・`location.finally.0`）。
    ///   - locals: 外側の一時スコープ（繰り返しの `item`・`index` など）。
    @discardableResult
    public func run(_ list: SduiActionList, at location: String, locals: [String: JsonValue] = [:]) async -> SduiRunOutcome {
        let chain = SduiRunningChain(named: actions)
        let activity = SduiChainActivity.writer?.activity
        activity?.begin(chain)
        let outcome = await execute(list, location: location, locals: locals, depth: 0, budget: chain)
        activity?.end(chain, cancelled: outcome == .cancelled)
        return outcome
    }

    private func execute(
        _ list: SduiActionList, location: String, locals: [String: JsonValue], depth: Int, budget: SduiRunningChain
    ) async -> SduiRunOutcome {
        // 取り消されたときは外さない：どこで止まったかを、書き残した値の判定に使う。
        budget.frames.append(.init(list: list))
        var outcome = await executeSteps(
            list.steps, at: { location + list.stepLocation($0) }, locals: locals, depth: depth, budget: budget
        )
        if outcome == .cancelled { return .cancelled }
        if outcome != .completed { budget.skipRest() }
        if !list.finally.isEmpty {
            budget.frames[budget.frames.count - 1].inFinally = true
            let after = await executeSteps(
                list.finally, at: { location + list.finallyLocation($0) }, locals: locals, depth: depth, budget: budget
            )
            if after == .cancelled { return .cancelled }
            if after != .completed { outcome = after }
        }
        budget.frames.removeLast()
        return outcome
    }

    private func executeSteps(
        _ steps: [SduiAction], at locationOf: (Int) -> String, locals: [String: JsonValue], depth: Int, budget: SduiRunningChain
    ) async -> SduiRunOutcome {
        for (i, step) in steps.enumerated() {
            if Task.isCancelled { return .cancelled }
            budget.frames[budget.frames.count - 1].index = i
            if budget.exhausted { return .failed }
            let location = locationOf(i)
            budget.count += 1
            if budget.count > Self.maxActions {
                budget.exhausted = true
                issue(.actionLimit, location, "more than \(Self.maxActions) actions in one run")
                return .failed
            }
            let outcome = await perform(step, location: location, locals: locals, depth: depth, budget: budget)
            // 最後のアクションの途中で取り消されたときも、完了ではなく取り消しとして返す。
            if Task.isCancelled { return .cancelled }
            if outcome != .completed { return outcome }
        }
        return .completed
    }

    private func perform(
        _ action: SduiAction, location: String, locals: [String: JsonValue], depth: Int, budget: SduiRunningChain
    ) async -> SduiRunOutcome {
        func eval(_ value: JsonValue, _ key: String) -> JsonValue {
            evaluate(value, at: "\(location).\(key)", locals: locals)
        }
        switch action {
        case let .setState(statePath, value):
            return setState(statePath, value: value, location: location, locals: locals, budget: budget)

        case let .reload(source):
            guard let reload else {
                issue(.actionNotHandled, location, "reload is not available")
                return .completed
            }
            let result = await reload(source)
            if Task.isCancelled { return .cancelled }
            return resolve(result, action: action, location: location)

        case let .loadMore(source):
            guard let loadMore else {
                issue(.actionNotHandled, location, "loadMore is not available")
                return .completed
            }
            let result = await loadMore(source)
            if Task.isCancelled { return .cancelled }
            return resolve(result, action: action, location: location)

        case let .setData(source, value):
            guard let setData else {
                issue(.actionNotHandled, location, "setData is not available")
                return .completed
            }
            let v = eval(value, "value")
            // 今の値を包み直す・つなぐ JSON で膨らみ続けないよう、書く値にも state と同じ上限を付ける（仕様 9 節）。
            if let exceeded = SduiStateLimits.violation(of: v) {
                issue(.actionFailed, location, "setData: the value has \(exceeded)")
                return .failed
            }
            return resolve(setData(source, v), action: action, location: location)

        case let .request(request, onSuccess, onFailure):
            return await self.request(
                request, onSuccess: onSuccess, onFailure: onFailure, location: location, locals: locals, depth: depth, budget: budget
            )

        case let .if(condition, then, otherwise):
            if eval(condition, "condition").isTruthy {
                return await execute(then, location: "\(location).then", locals: locals, depth: depth, budget: budget)
            }
            return await execute(otherwise, location: "\(location).else", locals: locals, depth: depth, budget: budget)

        case let .call(name, args):
            return await call(name, args: args, location: location, locals: locals, depth: depth, budget: budget)

        case let .navigate(route, params, presentation, onResult):
            // onResult は評価しない（開いた画面が値を返したときに、ホストがこの画面で実行する。仕様 1.5 節）。
            return await delegate(
                .navigate(
                    route: eval(route, "route"), params: eval(params, "params"), presentation: presentation, onResult: onResult
                ),
                location: location
            )
        case let .openURL(url):
            return await delegate(.openURL(url: eval(url, "url")), location: location)
        case let .back(result):
            return await delegate(.back(result: result.map { eval($0, "result") }), location: location)
        case let .focus(target):
            return await moveFocus(to: target, location: location, locals: locals)
        case let .track(name, params):
            return await delegate(.track(name: eval(name, "name"), params: eval(params, "params")), location: location)
        case let .alert(title, message, buttons, style):
            return await alert(
                title: title, message: message, buttons: buttons, style: style,
                location: location, locals: locals, depth: depth, budget: budget
            )
        case let .toast(message):
            return await delegate(.toast(message: eval(message, "message")), location: location)
        case let .share(text, url):
            return await share(text: eval(text, "text"), url: eval(url, "url"), location: location)
        case let .copy(text):
            return await delegate(.copy(text: eval(text, "text")), location: location)
        case .haptic, .openSettings, .requestReview:
            return await delegate(action, location: location)
        case let .scrollTo(target, to, animated):
            return await scrollTo(target: target, to: to, animated: animated, location: location, locals: locals)
        case let .swipeCard(target, direction):
            return await swipeCard(target: target, direction: direction, location: location)
        case let .custom(name, params, onSuccess, onFailure):
            let resolved = SduiAction.custom(name: name, params: eval(params, "params"), onSuccess: onSuccess, onFailure: onFailure)
            return await custom(
                resolved, onSuccess: onSuccess, onFailure: onFailure, location: location, locals: locals, depth: depth, budget: budget
            )
        case let .unknown(type, params):
            // 未知のアクションのパラメータは type 以外のキーそのものなので、場所はアクションの直下。
            return await delegate(.unknown(type: type, params: evaluate(params, at: location, locals: locals)), location: location)
        }
    }

    /// `setState` を実行する。書き先が決まらない・深すぎる・書けないときは報告して失敗。
    private func setState(
        _ statePath: SduiStatePath, value: JsonValue, location: String, locals: [String: JsonValue], budget: SduiRunningChain
    ) -> SduiRunOutcome {
        guard let path = resolve(statePath, location: location, locals: locals) else { return .failed }
        if path.segments.count > Self.maxStatePathSegments {
            // 実行時のデータからも深いパスを作れるので、書く前に止める（入れ子の再帰を深くしすぎない）。
            issue(.actionFailed, location, "setState: the path has more than \(Self.maxStatePathSegments) segments")
            return .failed
        }
        let v = evaluate(value, at: "\(location).value", locals: locals)
        do {
            let target = JsonPath([SduiStore.stateScope] + path.segments)
            // 書いた後の state が上限を超えるなら書かない（値を積み上げる JSON で落ちない・固まらないように）。
            // すでに超えた state では、小さくする書き込みだけ通す（片付けられるように）。
            let current = store.value(at: JsonPath([]))
            let next = try current.setting(v, at: target)
            if let exceeded = SduiStateLimits.violation(of: next[SduiStore.stateScope] ?? .null),
               SduiStateLimits.violation(of: current[SduiStore.stateScope] ?? .null) == nil
                || !SduiStateLimits.allowsShrinking(to: v, from: current.value(at: target)) {
                issue(.actionFailed, location, "setState: the state would have \(exceeded)")
                return .failed
            }
            try store.set(v, at: target)
            // 入力欄が「ほかのアクションが書いた値か」を見分けるため、どの列が書いたかを残す（仕様 13.1 節）。
            if let writer = SduiChainActivity.writer {
                writer.activity.record(writer.chain, path: target)
                writer.activity.wrote(budget, path: statePath, target: target, before: current.value(at: target) ?? .null, after: v)
            }
            return .completed
        } catch {
            issue(.actionFailed, location, "setState failed: \(error)")
            return .failed
        }
    }

    /// `request` を評価してアプリの Fetcher に渡し、成功なら `onSuccess`、失敗なら `onFailure` を実行する。
    private func request(
        _ request: JsonValue, onSuccess: SduiActionList, onFailure: SduiActionList,
        location: String, locals: [String: JsonValue], depth: Int, budget: SduiRunningChain
    ) async -> SduiRunOutcome {
        let resolved = evaluate(request, at: "\(location).request", locals: locals)
        guard let fetcher else {
            issue(.actionNotHandled, location, "no fetcher for request")
            return .failed
        }
        let result: Result<JsonValue, SduiError>
        do {
            result = try .success(await fetcher.fetch(resolved))
        } catch let error as SduiError {
            result = .failure(error)
        } catch {
            // SduiError でない失敗は、プラットフォームで文言が変わるので JSON には固定の文言だけを渡し、中身は報告に流す。
            if !Task.isCancelled { issue(.actionFailed, location, "request failed: \(error)") }
            result = .failure(SduiError("request failed"))
        }
        if Task.isCancelled { return .cancelled }
        switch result {
        case let .success(value):
            return await execute(
                onSuccess, location: "\(location).onSuccess",
                locals: locals.merging(["result": value]) { $1 }, depth: depth, budget: budget
            )
        case let .failure(error):
            return await runOnFailure(onFailure, error: error, location: location, locals: locals, depth: depth, budget: budget)
        }
    }

    /// 失敗したアクションの `onFailure` を、`result.error`（`message`・`data`）を見えるようにして実行する。
    /// 取り消されなければ、`onFailure` の結果によらず失敗にする。
    private func runOnFailure(
        _ onFailure: SduiActionList, error: SduiError,
        location: String, locals: [String: JsonValue], depth: Int, budget: SduiRunningChain
    ) async -> SduiRunOutcome {
        let value: JsonValue = ["error": ["message": .string(error.message), "data": error.data]]
        budget.skipRest()
        let after = await execute(
            onFailure, location: "\(location).onFailure",
            locals: locals.merging(["result": value]) { $1 }, depth: depth, budget: budget
        )
        return after == .cancelled ? .cancelled : .failed
    }

    /// `call` を実行する。呼び出し先からは `args` だけが見える（呼び出し元の item などは見えない）。
    private func call(
        _ name: String, args: JsonValue, location: String, locals: [String: JsonValue], depth: Int, budget: SduiRunningChain
    ) async -> SduiRunOutcome {
        guard let target = actions.exactValue(forKey: name) else {
            issue(.unknownAction, location, "unknown action '\(name)'")
            return .completed
        }
        guard depth < Self.maxCallDepth else {
            issue(.actionLimit, location, "call is nested more than \(Self.maxCallDepth) levels")
            return .failed
        }
        let resolvedArgs = evaluate(args, at: "\(location).args", locals: locals)
        return await execute(target, location: "actions.\(name)", locals: ["args": resolvedArgs], depth: depth + 1, budget: budget)
    }

    /// `focus` を実行する。式の誤りで null になったときにフォーカスを外さない（setState の `${}` のパスと同じく、報告が出たら失敗）。
    private func moveFocus(to action: JsonValue, location: String, locals: [String: JsonValue]) async -> SduiRunOutcome {
        let seen = ReportedFlag()
        let forward = report
        let target = evaluate(action, at: "\(location).target", locals: locals) { issue in
            seen.set()
            forward?(issue)
        }
        let name: String?
        switch target {
        case .null where !seen.value: name = nil
        case let .string(s) where !s.isEmpty && !seen.value: name = s
        default:
            issue(.actionFailed, location, "focus 'target' must be a node id (a non-empty string) or null")
            return .failed
        }
        guard let focus else {
            issue(.actionNotHandled, location, "focus is not available")
            return .completed
        }
        let moved = await focus(name)
        if Task.isCancelled { return .cancelled }
        guard moved else {
            issue(.actionFailed, location, "no text field with id '\(name ?? "")' can take the focus")
            return .failed
        }
        return .completed
    }

    /// 評価した `share` をアプリに渡す。出すものが何も無ければ（どちらも null・空文字）失敗にする（空の共有シートを出さない）。
    private func share(text: JsonValue, url: JsonValue, location: String) async -> SduiRunOutcome {
        guard !SduiTemplate.embed(text).isEmpty || !SduiTemplate.embed(url).isEmpty else {
            issue(.actionFailed, location, "share has nothing to share: 'text' and 'url' are both empty")
            return .failed
        }
        return await delegate(.share(text: text, url: url), location: location)
    }

    /// 評価した `custom` をアプリに渡し、返事が `handled` なら `onSuccess`、`failed` なら `onFailure` を実行する。
    private func custom(
        _ resolved: SduiAction, onSuccess: SduiActionList, onFailure: SduiActionList,
        location: String, locals: [String: JsonValue], depth: Int, budget: SduiRunningChain
    ) async -> SduiRunOutcome {
        let result = await handler?.handle(resolved) ?? .notHandled
        if Task.isCancelled { return .cancelled }
        switch result {
        case let .handled(value):
            return await execute(
                onSuccess, location: "\(location).onSuccess",
                locals: locals.merging(["result": value]) { $1 }, depth: depth, budget: budget
            )
        case let .failed(error):
            return await runOnFailure(onFailure, error: error, location: location, locals: locals, depth: depth, budget: budget)
        case .notHandled:
            return resolve(result, action: resolved, location: location)
        }
    }

    /// `alert` を評価してアプリに渡し、選ばれたボタンの `onTap` を実行する。
    private func alert(
        title: JsonValue, message: JsonValue, buttons: [SduiAlertButton], style: SduiAlertStyle,
        location: String, locals: [String: JsonValue], depth: Int, budget: SduiRunningChain
    ) async -> SduiRunOutcome {
        let resolved = SduiAction.alert(
            title: evaluate(title, at: "\(location).title", locals: locals),
            message: evaluate(message, at: "\(location).message", locals: locals),
            buttons: buttons.enumerated().map { i, button in
                var b = button
                b.label = evaluate(button.label, at: "\(location).buttons.\(i).label", locals: locals)
                return b
            },
            style: style
        )
        let result = await handler?.handle(resolved) ?? .notHandled
        if Task.isCancelled { return .cancelled }
        guard case let .handled(answer) = result else {
            return resolve(result, action: resolved, location: location)
        }
        if answer == .null { return .completed }
        guard let n = answer.numberValue, n == n.rounded(), n >= 0, n < Double(buttons.count) else {
            issue(.actionFailed, location, "alert answer must be null or a button index below \(buttons.count), got \(answer)")
            return .failed
        }
        let i = Int(n)
        return await execute(
            buttons[i].onTap, location: "\(location).buttons.\(i).onTap", locals: locals, depth: depth, budget: budget
        )
    }

    /// `scrollTo` を評価して画面に渡す。指す先が無い（並び・キーが無い、キーが文字列・数値でない）ときは報告して続ける
    /// （失敗にしない。仕様 9 節）。
    private func scrollTo(
        target: String, to: SduiScrollTo, animated: Bool, location: String, locals: [String: JsonValue]
    ) async -> SduiRunOutcome {
        let position: SduiScrollRequest.Position
        switch to {
        case .top: position = .top
        case .bottom: position = .bottom
        case let .key(value, align):
            let v = evaluate(value, at: "\(location).key", locals: locals)
            guard let key = SduiScrollRequest.key(of: v) else {
                issue(.actionNotHandled, location, "scrollTo: the key must be a string or a number, got \(v.canonicalJSON)")
                return .completed
            }
            position = .key(key, align: align)
        }
        guard let scroll else {
            issue(.actionNotHandled, location, "scrollTo is not available")
            return .completed
        }
        let request = SduiScrollRequest(target: target, position: position, animated: animated)
        let result = await scroll(request)
        if Task.isCancelled { return .cancelled }
        return resolve(result, location: location, notHandled: "scrollTo: nothing to scroll to in '\(target)'")
    }

    /// `swipeCard` を画面に渡す。払えるカードが無いときは報告して続ける（失敗にしない。仕様 14.4 節）。
    private func swipeCard(target: String, direction: SduiSwipeDirection, location: String) async -> SduiRunOutcome {
        guard let swipe else {
            issue(.actionNotHandled, location, "swipeCard is not available")
            return .completed
        }
        let result = await swipe(target, direction)
        if Task.isCancelled { return .cancelled }
        return resolve(result, location: location, notHandled: "swipeCard: no card to swipe in '\(target)'")
    }

    /// アプリのハンドラに渡す。
    private func delegate(_ action: SduiAction, location: String) async -> SduiRunOutcome {
        resolve(await handler?.handle(action) ?? .notHandled, action: action, location: location)
    }

    /// アプリの返事をアクションの結果にする。
    private func resolve(_ result: SduiActionResult, action: SduiAction, location: String) -> SduiRunOutcome {
        resolve(result, location: location, notHandled: "'\(action.typeName)' is not handled")
    }

    /// アプリ・画面の返事をアクションの結果にする。`failed` は報告しない（呼ばれた側が自分で知っている失敗のため）。
    /// `notHandled` は渡した文を報告して続ける。
    private func resolve(_ result: SduiActionResult, location: String, notHandled: String) -> SduiRunOutcome {
        switch result {
        case .handled:
            return .completed
        case .failed:
            return .failed
        case .notHandled:
            issue(.actionNotHandled, location, notHandled)
            return .completed
        }
    }

    /// `setState` の書き先を決める。`${}` を含むパスは評価して埋め込みの文字列にし、ドット区切りのパスとして読む
    /// （仕様 9 節）。評価で報告が出たとき（構文エラー・未知の関数など）、`${}` だけで書いて配列・オブジェクトになったとき、
    /// パスとして読めないときは `actionFailed` を報告して `nil`（打ち間違いで別のキーに書かない）。
    private func resolve(_ path: SduiStatePath, location: String, locals: [String: JsonValue]) -> JsonPath? {
        switch path {
        case let .fixed(p):
            return p
        case let .template(template):
            let seen = ReportedFlag()
            let forward = report
            let v = evaluate(.string(template), at: "\(location).path", locals: locals) { issue in
                seen.set()
                forward?(issue)
            }
            let text: String?
            switch v {
            case .array, .object: text = nil
            default: text = SduiTemplate.embed(v)
            }
            guard !seen.value, let text, let parsed = JsonPath(parsing: text) else {
                issue(.actionFailed, location, "setState: '\(text ?? v.canonicalJSON)' is not a state path")
                return nil
            }
            return parsed
        }
    }

    private func evaluate(_ value: JsonValue, at location: String, locals: [String: JsonValue]) -> JsonValue {
        evaluate(value, at: location, locals: locals, report: report)
    }

    private func evaluate(
        _ value: JsonValue, at location: String, locals: [String: JsonValue], report: SduiIssueReporter?
    ) -> JsonValue {
        let scope = store.scope(functions: functions, data: dataScope, strings: strings).probing(probe).adding(locals)
        return SduiBinding.compile(value, location: location, report: report).evaluate(in: scope, report: report)
    }

    private func issue(_ code: SduiIssue.Code, _ location: String, _ message: String) {
        report?(SduiIssue(code, at: location, message))
    }
}

/// 評価の途中で報告が出たかを覚える。報告のフックは `@Sendable` なので、ロックで守った箱に書く。
private final class ReportedFlag: @unchecked Sendable {
    private let lock = NSLock()
    private var hit = false

    func set() {
        lock.lock()
        hit = true
        lock.unlock()
    }

    var value: Bool {
        lock.lock()
        defer { lock.unlock() }
        return hit
    }
}
