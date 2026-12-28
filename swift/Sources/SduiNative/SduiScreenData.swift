#if canImport(SwiftUI)
@_spi(Renderer) import SduiNativeCore
import Foundation

/// 1 画面のデータソース（``SduiScreenModel/data``）。画面の `data` のものと、ノードに書いた `data` のもの（仕様 11.1 節）を持つ。
/// いつ読むか・どう書くかはコアの `SduiDataSources` が決める。Kotlin の `SduiScreenData` と同じ。
///
/// 持つのは画面のモデルだけ。モデルが破棄されると一緒に破棄され、取得を取り消す。
@MainActor
final class SduiScreenData {
    /// 覚えておく、消えたノードの `data` の数の上限（仕様 11.1 節。Compose と同じ）。
    static let maxHiddenNodes = 1000

    private let store: SduiStore
    private let screenSources: [String: SduiDataSource]
    /// 今の、アプリの fetcher・文言の表・報告先。
    private let services: SduiCurrentServices
    /// 画面の `data` の、1 ページ目が別の `request` の結果に替わった合図（``SduiDataSources/onReplaced``）。
    private let resets: SduiStateTickers
    /// 画面の `data` のデータソース（`data` が無ければ作らない）。初めて描くときに作る。
    private var screen: SduiDataSources?
    private var prepared = false
    /// データソースの `request` を評価する関数（初めて描いたときのもの）。
    private var functions = SduiFunctions()
    /// ノードに書いた `data` のデータソース（持ち主のノードごと。初めて描くときに作る。仕様 11.1 節）と、作ったときの一時スコープ。
    private var nodes: [String: (sources: SduiDataSources, locals: [String: JsonValue])] = [:]
    /// 出ているノード（``startNode(_:)`` から ``stopNode(_:)`` まで）と、出ている数。`transition` の消える途中で出し直すと、
    /// 消えていく古いビューと新しいビューが同時にあるので数える（古い方が消えたときに止めない）。
    private var shown: [String: Int] = [:]
    /// 消えたノードと、消えた順の番号。`maxHiddenNodes` 個を超えた分は、新しいノードを作るときに古いものから捨てる
    /// （行が入れ替わり続ける一覧で増え続けないように）。
    private var hidden: [String: Int] = [:]
    private var hiddenCount = 0

    /// `refreshInterval` の取得し直しを止めているか（仕様 11.3 節。後から作るデータソースにも渡す）。
    var refreshPaused = false {
        didSet {
            screen?.refreshPaused = refreshPaused
            for node in nodes.values { node.sources.refreshPaused = refreshPaused }
        }
    }

    init(store: SduiStore, screen: [String: SduiDataSource], services: SduiCurrentServices, resets: SduiStateTickers) {
        self.store = store
        self.screenSources = screen
        self.services = services
        self.resets = resets
    }

    deinit {
        // 待つ側（「もう一度」・`onDisappear` の列）がデータソースを生かしていても、閉じた画面の取得は取り消して失敗で返す（仕様 11 節）。
        let sources = nodes.values.map(\.sources) + (screen.map { [$0] } ?? [])
        Task { @MainActor in sources.forEach { $0.close() } }
    }

    /// 画面を閉じた。取得を取り消し、待っているアクションには失敗を返す。
    func close() {
        nodes.values.forEach { $0.sources.close() }
        screen?.close()
    }

    /// 画面の `data` のデータソースを作り、取得前の値（`initial`）を書く。初めて描くときに呼ぶ（2 回目からは何もしない）。
    /// `functions` はデータソースの `request` を評価する関数（このとき渡したものを使い続ける）。購読の前なので、書いても描き直さない。
    func prepare(functions: SduiFunctions) {
        guard !prepared else { return }
        prepared = true
        self.functions = functions
        guard !screenSources.isEmpty else { return }
        screen = create(screenSources)
        screen?.onReplaced = { [resets] name in resets.advance([name]) }
    }

    private func create(
        _ sources: [String: SduiDataSource], owner: String? = nil, outer: SduiDataScope = SduiDataScope(), locals: [String: JsonValue] = [:],
        location: String = "data"
    ) -> SduiDataSources {
        let services = self.services
        let created = SduiDataSources(
            store: store,
            sources: sources,
            currentFetcher: { services.fetcher },
            functions: functions,
            report: services.forwardingReport,
            owner: owner,
            dataScope: outer,
            locals: locals,
            location: location,
            strings: services.strings
        )
        created.refreshPaused = refreshPaused
        return created
    }

    /// 画面が出た。画面の `data` を読む（ノードの `data` は ``startNode(_:)`` で読む）。
    func start() {
        screen?.start()
    }

    /// 画面が隠れた。画面の `data` の取得と、中のノードの `data` の取得を止める（出直したら、ノードの onAppear が読み直す）。
    func stop() {
        screen?.stop()
        for owner in shown.keys.sorted() {
            nodes[owner]?.sources.stop()
            hide(owner)
        }
        shown = [:]
    }

    /// `reload`・`loadMore`・`setData` アクションの先。`name` をその場所から見える `data` の範囲（`dataScope`）で引く。見つからない・隠された名前なら `nil`。
    /// 待つ側はこれを引いてから待つ（モデルのメソッドの中で待つと、閉じた画面のモデルを返事が届くまで生かし、列が取り消されない）。
    func target(_ name: String, in dataScope: SduiDataScope) -> (sources: SduiDataSources, name: String)? {
        switch dataScope.target(of: name) {
        case nil: nil
        case .screen: screen.map { ($0, name) }
        case let .node(owner, sourceName): nodes[owner].map { ($0.sources, sourceName) }
        }
    }

    /// 既定のプレースホルダの「もう一度」。取得し直し、結果は待たない（失敗はデータソースの `error` に出る）。
    func retry(_ name: String, in dataScope: SduiDataScope) {
        Task { [weak self] in
            guard let target = self?.target(name, in: dataScope) else { return }
            _ = await target.sources.reload(target.name)
        }
    }

    /// `owner` のノードの `data` のデータソースを作り、取得前の値を書く。`request` はそのノードの外側の範囲（`outer`）と
    /// 一時スコープ（`locals`）で評価する。報告の場所は `<location>.<名前>`。
    /// 同じ `locals` なら 2 回目からは何もしない。項目（`item`・`index`）が替わったら作り直し、出ていればすぐ読む。式に付けた名前（`let`）の
    /// 値だけが変わったときは作り直さず、次の取得から `currentLocals` で評価し直した値を使う（仕様 11.1 節）。
    /// 購読を始めた後に初めて描いたノードは、取得前の値を書いたことで、その名前を読むノードを 1 回描き直す（同じノードでは繰り返さない）。
    func prepareNode(
        owner: String, sources: [String: SduiDataSource], outer: SduiDataScope, locals: [String: JsonValue], location: String,
        currentLocals: (@MainActor ([String: JsonValue]) -> [String: JsonValue])? = nil
    ) {
        guard !sources.isEmpty else { return }
        if shown[owner] == nil { hide(owner) }
        if let current = nodes[owner] {
            if JsonValue.object(current.locals.filter { $0.key != "let" }).strictlyEquals(.object(locals.filter { $0.key != "let" })) {
                current.sources.locals = locals
                current.sources.currentLocals = currentLocals
                return
            }
            current.sources.close()
        }
        let created = create(sources, owner: owner, outer: outer, locals: locals, location: location)
        created.currentLocals = currentLocals
        nodes[owner] = (created, locals)
        for _ in 0..<max(hidden.count - Self.maxHiddenNodes, 0) {
            guard let oldest = hidden.min(by: { $0.value < $1.value })?.key else { break }
            // アクションが結果を待っているものは残し、次の機会に見直す。
            if nodes[oldest]?.sources.discard() == false {
                hide(oldest)
            } else {
                hidden[oldest] = nil
                nodes[oldest] = nil
            }
        }
        if shown[owner] != nil { created.start() }
    }

    /// 出ていないノードの一番新しいものにする。
    private func hide(_ owner: String) {
        hiddenCount += 1
        hidden[owner] = hiddenCount
    }

    /// `owner` のノードが出た。
    func startNode(_ owner: String) {
        shown[owner, default: 0] += 1
        hidden[owner] = nil
        nodes[owner]?.sources.start()
    }

    /// `owner` のノードが、止まっていれば始める（出たままなら何もしない）。
    func resumeNode(_ owner: String) {
        if shown[owner] == nil { startNode(owner) }
    }

    /// `owner` のノードが消えた（読み終えた結果は残す）。
    func stopNode(_ owner: String) {
        guard let count = shown[owner] else { return }
        if count > 1 {
            shown[owner] = count - 1
            return
        }
        shown[owner] = nil
        hide(owner)
        nodes[owner]?.sources.stop()
    }
}
#endif
