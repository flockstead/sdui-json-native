#if canImport(SwiftUI)
@_spi(Renderer) import SduiNativeCore
import Foundation
import SwiftUI

/// 1 画面の Store と、イベントの実行を持つ。SwiftUI の再描画の仕組みはこの型の中に閉じ込める（設計 10.2 節）。
///
/// - `env` が変わったら、変わったすぐ下のキーを読むノード（``SduiNode/envReads``）の合図（`envTickers`）だけを進める（アプリが
///   ログイン状態などを変えるたびに、大きな画面をまるごと評価し直さない。仕様 2.2 節）。`env` の `now` だけが変わったときは `nowTicker`
///   だけを進め、`env.now` を読むノード（``SduiNode/readsNow``）だけが描き直す（カウントダウンのある大きな画面を、毎秒まるごと
///   評価し直さない。仕様 5.4 節）。`env` がオブジェクトでなくなったときは `revision` を進め、画面ごと描き直す。`state` が変わったときは、変わったすぐ下のキーを読むノード（``SduiNode/stateReads``）の
///   合図（`stateTickers`）だけを進める（スクロールの様子・絞り込みを書くたびに、大きな画面をまるごと評価し直さない。仕様 2.2 節）。
///   `state` がオブジェクトでなくなったときは画面ごと描き直す。画面の `data` も同じく、変わったデータソースの名前を読むノード
///   （``SduiNode/dataReads``）の合図（`dataTickers`）だけを進める（取得のたび・`append` の流し込みのたびに、大きな画面をまるごと
///   評価し直さない）。ノードの `data`（nodeData）も、変わったデータソースの名前（持ち主をまたいで合わせる）の合図を進める。どれも Kotlin と同じ。
/// - 購読は画面が見えている間だけ張る（`start` / `stop`）。実行中のアクション列は、上に別の画面を押した・タブを
///   切り替えたなどで隠れただけでは止めず、画面が閉じた（``close()``）・このモデルが破棄されたときに取り消す。
/// - 画面の式が `env.now` を読むなら（`SduiDocument.readsNow`）、見えていてアプリが前面にいる間、`env.now` を秒の切れ目ごとに
///   進める（`SduiNowClock`。仕様 5.4 節）。アプリが `env` に `now` を入れていれば進めない。
/// - 画面の `data` のデータソースを持つ。初めて描くときに作り（`initial` は最初の描画から見える）、出るたびに `start`、
///   隠れたら `stop` する（仕様 11 節）。破棄の前には必ず `stop` が来る前提（SwiftUI は消す前に `onDisappear` を呼ぶ）。
@MainActor
final class SduiScreenModel: ObservableObject {
    let document: SduiDocument
    let store: SduiStore
    @Published private(set) var revision = 0
    /// `env` の `now` だけが変わった合図。`env.now` を読むノードだけが見る（`SduiLiveRefresh`）。
    /// このモデルの `@Published` にすると画面全体が描き直すので、別の入れ物にする。
    let nowTicker = SduiRedrawTicker()
    /// `state` のキーごとの描き直しの合図。`state` を読むノードだけが見る（`SduiLiveRefresh`）。
    let stateTickers = SduiStateTickers()
    /// `state` のどこかが変わった合図（`navigation` のバー・保存が見る。``SduiStateReads/everything`` の合図）。
    var anyStateTicker: SduiRedrawTicker { stateTickers.ticker(for: .everything) }
    /// `data` のキー（データソースの名前）ごとの描き直しの合図。画面の `data`・ノードの `data` のどちらが変わっても進む。
    /// `data` を読むノードだけが見る（`SduiLiveRefresh`）。
    let dataTickers = SduiStateTickers()
    /// 画面の `data` のキーごとの、1 ページ目が別の `request` の結果に替わった合図（``SduiDataSources/onReplaced``）。
    /// その値を読む `list`・`grid` が購読し、先頭に戻す（仕様 14.1 節）。
    let dataResets = SduiStateTickers()
    /// 画面の `data` のどこかが変わった合図（`navigation` のバーが見る）。
    var anyDataTicker: SduiRedrawTicker { dataTickers.ticker(for: .everything) }
    /// `env` のキーごとの描き直しの合図。`env` を読むノードだけが見る（`SduiLiveRefresh`）。`now` だけが進んだときは進めない（`nowTicker`）。
    let envTickers = SduiStateTickers()
    /// `env` のどこかが変わった合図（`navigation` のバーが見る）。
    var anyEnvTicker: SduiRedrawTicker { envTickers.ticker(for: .everything) }
    /// 進まない合図（`env.now`・`env`・`state`・`data` の一部だけを読むノードの、読まないほう）。
    let idleTicker = SduiRedrawTicker()
    /// 画面ごと描き直した回の番号（`SduiRenderContext.generation`）。描画の合図ではない。
    private var generation = 0

    /// 画面ごと描き直す回の番号を進めて返す（`SduiView` が描くたびに呼ぶ）。
    func nextGeneration() -> Int {
        generation &+= 1
        return generation
    }
    /// 購読する Store の場所（`start` が張り、描いたときの値と比べる）。nodeData は式からは見えないが、ノードの data の値の
    /// 置き場所なので、変われば、変わった名前を読むノードを描き直す（仕様 11.1 節）。
    private static let observedScopes = [SduiStore.nodeDataScope, SduiStore.dataScope, SduiStore.envScope, SduiStore.stateScope]
    /// 描いた画面が映している Store の値（場所ごと）。描いたとき（`markDrawn`）と、購読が描き直しの合図を出したとき・
    /// `catchUp` のときに書く。購読を張り直すときに今の値と比べる（隠れている間に変わって元に戻った値も、
    /// 見えている間に合図を出した値と比べるので落とさない）。
    private var drawn: [String: JsonValue]?

    /// 画面を描いたときの Store の値を覚える（`SduiView` が描くたびに呼ぶ）。出たときに、ここから変わった所だけを描き直す（`catchUp`）。
    /// 下のノードは、これより後に描くので、ここで覚えた値と同じか新しい値で描いている。
    func markDrawn() {
        drawn = currentObserved()
    }

    private func currentObserved() -> [String: JsonValue] {
        Dictionary(uniqueKeysWithValues: Self.observedScopes.map { ($0, store.value(at: JsonPath([$0]))) })
    }

    /// 購読が `scope` の描き直しの合図を出した（その値を画面が映す）。まだ描いていなければ何もしない（`catchUp` が画面ごと描く）。
    private func signaled(_ scope: String, _ value: JsonValue) {
        drawn?[scope] = value
    }

    /// 描いたときの値（`drawn`）から変わった所の合図だけを進め、今の値を描いた値にする。`state`・画面の `data`・ノードの `data`・`env` は変わったキー（名前）の合図
    /// （`env` の `now` だけなら `nowTicker`）、オブジェクトでなくなったら `revision`。描いたときの値が無ければ（まだ描いていない）、念のため画面ごと描き直す。
    private func catchUp() {
        let now = currentObserved()
        defer { drawn = now }
        guard let before = drawn else {
            revision &+= 1
            return
        }
        for scope in Self.observedScopes {
            let (old, new) = (before[scope] ?? .null, now[scope] ?? .null)
            // 画面ごと描き直すなら、残りの合図は要らない。
            if !old.strictlyEquals(new), !advance(scope, from: old, to: new) { return }
        }
    }

    /// `scope` の値が `old` から `new` に変わったときの合図を進める。変わったキー（データソースの名前）を読むノードだけを描き直し、
    /// どちらかがオブジェクトでなければ画面ごと描き直して（`revision`）`false` を返す。Compose と同じ。
    @discardableResult
    private func advance(_ scope: String, from old: JsonValue, to new: JsonValue) -> Bool {
        if scope == SduiStore.envScope {
            if let change = SduiStateReads.envChange(from: old, to: new) {
                envTickers.advance(change.keys)
                // 時刻だけが進んだなら nowTicker だけ。ほかのキーと一緒に変わったときも進める（`env.now` を読むノードには、式の外で読むもの（締め切りのイベント）がある）。
                if change.now { nowTicker.advance() }
                return true
            }
        } else if let changed = scope == SduiStore.nodeDataScope ? SduiStateReads.changedNodeDataNames(from: old, to: new) : SduiStateReads.changedKeys(from: old, to: new) {
            (scope == SduiStore.stateScope ? stateTickers : dataTickers).advance(changed)
            return true
        }
        revision &+= 1
        return false
    }

    /// データソースが呼ぶアプリの fetcher・文言の表・報告先。描くたびに今のものに差し替える。
    let services = SduiCurrentServices()
    /// `focus` アクションで引く、この画面の `textField`（仕様 9 節）。
    let focusTargets = SduiFocusTargets()
    /// `list`・`grid`・`pager` の項目を、`items`・`key` が変わらない間使い回す表（仕様 14.1 節）。
    let listEntries = SduiListEntryCache()
    /// `scrollTo` が動かせる、画面の中の並び（仕様 9 節）。
    let scrollTargets: SduiScrollTargets
    /// `swipeCard` で払える、画面の重ねたカード（仕様 14.4 節）。
    let swipeTargets = SduiSwipeTargets()
    /// 画面の中の `video` のどれを再生するか（仕様 13 節「動画の再生」）。
    let videos = SduiVideoCoordinator()
    /// `appear` の動きを済ませたノード（``SduiDataScope/owner(location:itemKeys:)`` の名前）。同じ画面では一度動いたら繰り返さない
    /// （遅延描画の項目を作り直しても動かさない。仕様 1.1 節「出現の動き」）。描き直しの合図ではない。
    var appeared: Set<String> = []
    /// 画面とノードの `data` のデータソース。
    let data: SduiScreenData

    private var subscriptions: [Task<Void, Never>] = []
    /// 締め切りのイベントの判定の印（ノード・項目ごと。``checkExpiry(owner:expiresAt:now:location:report:)``）。
    private var expiryMarks: [String: SduiExpiry.Mark] = [:]
    /// 列と入力欄の `state` への書き込み（キーはゲートのキー）。入力欄が変換中に値を合わせるかを決めるのに使う（仕様 13.1 節）。
    let activity = SduiChainActivity()
    /// イベントの列を走らせる所。
    let events: SduiScreenEvents
    /// 保存する `state`（仕様 2.1 節）。
    var settledState: JsonValue { activity.settled(store.value(at: JsonPath([SduiStore.stateScope]))) }
    /// この画面を読んだ ``SduiScreenView`` の読み込み役に、利用者が触ったことを伝える（触った画面を、後から届いた版で作り直さないため）。
    var screenTouch: SduiScreenTouch?
    private let issues = SduiIssueBuffer()
    private var parseIssuesReported = false
    /// 保存した state を戻すかを見終えたか（`restorationID` のある画面は、見終えるまで中身を描かない）。
    @Published private(set) var restoreChecked = false
    /// アプリが渡した `env`（`env.now` を足す前）。
    private var appEnv: JsonValue
    /// `env.now` を進める Task。見えていて（`start` から `stop` まで）前面にいる間だけ回す。
    private var nowTask: Task<Void, Never>?
    private(set) var shown = false
    private var active = true

    init(document: SduiDocument, env: JsonValue) {
        self.document = document
        self.scrollTargets = SduiScrollTargets { SduiHiddenScrollTargets.contains(document.body, target: $0) }
        self.appEnv = env
        // 最初の描画から env.now が見えるよう、作るときに入れる。
        self.store = SduiStore(state: document.state, env: SduiNowClock.env(env, readsNow: document.readsNow, now: Self.wallClock()))
        self.data = SduiScreenData(store: store, screen: document.data, services: services, resets: dataResets)
        self.events = SduiScreenEvents(activity: activity)
        events.touched = { [weak self] in self?.screenTouch?.touched() }
    }

    /// 今の時刻（エポックからのミリ秒）。
    private static func wallClock() -> Double {
        Date().timeIntervalSince1970 * 1000
    }

    /// 画面を閉じた（履歴から消えて、見えなくなった）。破棄と同じく、実行中の列（`onDisappear` を除く）と取得を止める。
    /// SwiftUI は閉じた画面のモデルを持ち続けることがあるので、破棄だけに頼らない（``SduiScreenHistory``）。
    func close() {
        events.close()
        data.close()
    }

    /// プロセスの作り直しの後に、保存した state を戻す（仕様 2.1 節）。画面ごとに 1 回だけ見る（2 回目からは何もしない）。
    /// 戻せないとき（読めない・文書が変わった）は初めの値のまま。
    func restore(from text: String?, report: SduiIssueReporter?) {
        guard !restoreChecked else { return }
        restoreChecked = true
        guard let text, let state = SduiStateSnapshot.decode(text, initial: document.state, report: report) else { return }
        do {
            try store.set(state, at: JsonPath([SduiStore.stateScope]))
            // 初めの値と違う state を戻した画面は、触った後の画面として始める（取得し直した版で作り直すと、戻した入力が消える）。
            if !state.strictlyEquals(document.state) { screenTouch?.touched() }
        } catch {
            report?(SduiIssue(.invalidState, at: SduiStore.stateScope, "the saved state could not be restored: \(error)"))
        }
    }

    /// 画面が出たときに購読を始め、データソースを読む（`onAppear` のもの）。何度呼んでもよい。
    func start() {
        guard subscriptions.isEmpty else { return }
        for scope in Self.observedScopes {
            let path = JsonPath([scope])
            let initial = store.value(at: path)
            let stream = store.values(at: path)
            subscriptions.append(Task { [weak self] in
                var first = true
                var last = initial
                for await value in stream {
                    // 購読を始めたときに今の値が 1 回届く。描き直すのは、その後の変化だけ。
                    // ただし流れは最新の 1 つだけを残すので、Task が回り出す前に値が変わると、最初の値が
                    // 変わった後の値になる。そのときは描き直す（読み飛ばすと変化を落とす）。
                    if first {
                        first = false
                        if value.strictlyEquals(initial) { continue }
                    }
                    guard let self else { return }
                    let previous = last
                    last = value
                    self.advance(scope, from: previous, to: value)
                    self.signaled(scope, value)
                }
            })
        }
        // 隠れていた間（描いてから購読を張るまで）の変化を描く。描いたときの値と比べ、変わった所の合図だけを進める
        // （何も変わっていなければ描き直さない。出た直後に画面をまるごと描き直さないため）。
        catchUp()
        data.start()
        shown = true
        updateNowTask()
        videos.setShown(true)
    }

    /// アプリが前面にいるか（``SduiForegroundReader`` が知らせる）。前面にいない間は `env.now` を進めない。
    func setActive(_ active: Bool) {
        guard self.active != active else { return }
        self.active = active
        updateNowTask()
        videos.setForeground(active)
        #if os(iOS)
        // macOS の窓は後ろに回っても見えているので止めない。
        data.refreshPaused = !active
        #endif
    }

    /// `env.now` を進めるかを見直す。進め始めるときは、止まっていた間の分をすぐに入れる。
    private func updateNowTask() {
        let runs = shown && active && SduiNowClock.ticks(readsNow: document.readsNow, appEnv: appEnv)
        guard runs != (nowTask != nil) else { return }
        nowTask?.cancel()
        nowTask = nil
        guard runs else { return }
        writeNow()
        nowTask = Task { [weak self] in
            while !Task.isCancelled {
                let wait = SduiNowClock.delay(after: Self.wallClock())
                try? await Task.sleep(for: .milliseconds(Int(wait)))
                guard !Task.isCancelled, let self else { return }
                self.writeNow(ticking: true)
            }
        }
    }

    /// `env.now` を書く。`ticking` なら、刻みの値として秒の切れ目にそろえる（`SduiNowClock.tick`。起きる遅れで秒が飛ばないように）。
    private func writeNow(ticking: Bool = false) {
        var now = Self.wallClock()
        if ticking {
            now = SduiNowClock.tick(previous: store.value(at: JsonPath([SduiStore.envScope, SduiNowClock.key])), now: now)
        }
        store.updateEnv(SduiNowClock.env(appEnv, readsNow: document.readsNow, now: now))
    }

    /// 画面が隠れたら購読とデータソースの取得を止める（実行中のアクション列は止めない）。
    func stop() {
        subscriptions.forEach { $0.cancel() }
        subscriptions = []
        shown = false
        updateNowTask()
        videos.setShown(false)
        data.stop()
    }

    /// 描画中の報告を受ける関数。同じ報告（`code@location` と説明）は画面ごとに 1 回だけにし、
    /// 描画の外（次のメインキューの順番）でアプリの報告先に流す（描画中に呼ぶと、アプリが状態を書き換えられない）。
    func reporter(forwardingTo report: SduiIssueReporter?) -> SduiIssueReporter? {
        guard let report else { return nil }
        let issues = self.issues
        return { issue in
            guard issues.insert(issue) else { return }
            DispatchQueue.main.async { report(issue) }
        }
    }

    /// パースの問題を報告に流すのは、画面ごとに 1 回だけ。初めて呼んだときだけ true。
    func takeParseIssues() -> Bool {
        defer { parseIssuesReported = true }
        return !parseIssuesReported
    }

    /// アプリが渡した `env` を、前と違えば入れる（``SduiView`` が描くたびに呼ぶ）。
    func receiveEnv(_ env: JsonValue) {
        if !env.strictlyEquals(appEnv) { updateEnv(env) }
    }

    func updateEnv(_ env: JsonValue) {
        appEnv = env
        store.updateEnv(SduiNowClock.env(env, readsNow: document.readsNow, now: Self.wallClock()))
        // アプリが now を入れた・外したら、進めるかが変わる。
        updateNowTask()
    }

    /// 入力を `bind` に書き、その後で `onChange` を実行する（仕様 13.1 節。受け付けるかは呼ぶ前にコアで決める）。
    /// `location` はノードの場所。書けたかを返す（書けなければ報告し、`onChange` は実行しない）。
    /// `locals` は列が読む一時スコープ（書いた後に読む）。
    @discardableResult
    func commitInput(
        _ value: JsonValue,
        to path: JsonPath,
        onChange: SduiActionList?,
        at location: String,
        gateKey: String,
        propsLocation: String,
        locals: @autoclosure () -> [String: JsonValue],
        runner: SduiActionRunner,
        report: SduiIssueReporter?
    ) -> Bool {
        do {
            try store.set(value, at: path)
            // 欄の入力は、その欄の onChange と同じキーで残す（自分の入力の流れの書き込み）。
            activity.record(gateKey, path: path)
            screenTouch?.touched()
        } catch {
            // bind は state の下のパスに読むので、ここには来ない想定。来たら報告して onChange は実行しない。
            report?(SduiIssue(.invalidProp, at: "\(propsLocation).bind", "could not write the input: \(error)"))
            return false
        }
        guard let onChange, !onChange.isEmpty else { return true }
        events.trigger(onChange, at: "\(location).onChange", gateKey: gateKey, locals: locals(), runner: runner)
        return true
    }

    /// 画面のバーの検索欄（仕様 1.4 節の `search`）に `input` が打たれた。`bind` の今の値と違えば書き、その後で `onChange` を
    /// `navigation.search.onChange` の場所・ゲートで実行する（`textField` と同じ）。
    func commitNavigationSearch(_ input: String, search: SduiNavigationBar.Search, runner: SduiActionRunner, report: SduiIssueReporter?) {
        let current = SduiNavigationBar.Search.text(of: store.value(at: search.bind)) ?? ""
        guard let value = SduiNavigationBar.Search.edit(input, current: current) else { return }
        let at = SduiNavigationBar.Search.location
        commitInput(
            .string(value), to: search.bind, onChange: search.onChange, at: at, gateKey: "\(at).onChange",
            propsLocation: at, locals: [:], runner: runner, report: report
        )
    }

    /// 画面のバーの検索欄を打ち消した。欄を空にし（空でなければ `bind` に書いて `onChange`）、その後で `onCancel` を実行する
    /// （Android の ← と同じ順。OS が先に空を書いていれば、ここでは書かない）。
    func cancelNavigationSearch(_ search: SduiNavigationBar.Search, runner: SduiActionRunner, report: SduiIssueReporter?) {
        commitNavigationSearch("", search: search, runner: runner, report: report)
        triggerNavigationSearch(search.onCancel, event: "onCancel", runner: runner)
    }

    /// 画面のバーの検索欄の `onSubmit`・`onCancel`（`event`）を、`navigation.search.<event>` の場所・ゲートで実行する。
    func triggerNavigationSearch(_ list: SduiActionList, event: String, runner: SduiActionRunner) {
        guard !list.isEmpty else { return }
        let at = "\(SduiNavigationBar.Search.location).\(event)"
        events.trigger(list, at: at, gateKey: at, locals: [:], runner: runner)
    }

    /// 画面のバーのボタン（仕様 1.4 節）が押された。`onTap` を `navigation.actions.<添字>.onTap`（左は `leadingActions`）の場所として実行する
    /// （ゲートもその場所ごと）。`onTap` が空なら何もしない。
    func triggerNavigationItem(_ item: SduiNavigationBar.Item, runner: SduiActionRunner) {
        guard !item.onTap.isEmpty else { return }
        events.trigger(item.onTap, at: item.onTapLocation, gateKey: item.onTapLocation, locals: [:], runner: runner)
    }

    /// 締め切りのイベント（`onExpire`。仕様 1.1 節）を今走らせるか。`owner` のノード（項目）の前の判定の印を渡して判定し、
    /// 返った印を覚える。印は画面を閉じるまで持つ（隠れて出直しても、同じ締め切りではもう走らない）。印は保存しないので、状態を復元して作り直した画面では、過ぎた締め切りでもう一度走る（仕様 1.1 節）。
    func checkExpiry(owner: String, expiresAt: JsonValue, now: JsonValue, location: String, report: SduiIssueReporter?) -> Bool {
        let decision = SduiExpiry.decide(expiresAt: expiresAt, now: now, mark: expiryMarks[owner], location: location, report: report)
        expiryMarks[owner] = decision.mark
        return decision.fires
    }
}

/// 一度報告したもの（`code@location` と説明）を覚えておく。どのスレッドからも触れる。
///
/// 説明に時刻や入力の値が入る報告は毎回違うものになるので、覚える数に上限を付ける（画面を開いたままでもメモリが増え続けない
/// ように）。最近 `limit` 種類の中にあるものは必ず覚えていて、それより古いものは忘れる（忘れたものがまた来たら、もう一度
/// 報告する）。Compose の `SduiIssueBuffer` と同じ。
final class SduiIssueBuffer: @unchecked Sendable {
    static let limit = 1000

    // 不変条件: `recent`・`older` は `lock` を持っている間だけ読み書きする。
    private let lock = NSLock()
    private let limit: Int
    /// `recent` が `limit` 種類になるたびに `older` へ移す。覚えるのは合わせて `limit` の 2 倍より少ない。
    private var recent: Set<String> = []
    private var older: Set<String> = []

    init(limit: Int = SduiIssueBuffer.limit) {
        self.limit = limit
    }

    /// 覚えている種類の数。
    var count: Int {
        lock.lock()
        defer { lock.unlock() }
        return recent.count + older.count
    }

    /// 初めての（または忘れた）報告なら true。
    func insert(_ issue: SduiIssue) -> Bool {
        lock.lock()
        defer { lock.unlock() }
        let key = issue.description
        if recent.contains(key) { return false }
        // 前のかたまりにあったものは、来続けている報告なので新しい側に移す（ほかの報告に押し出されない）。
        let isNew = older.remove(key) == nil
        recent.insert(key)
        if recent.count >= limit {
            older = recent
            recent = []
        }
        return isNew
    }
}
#endif
