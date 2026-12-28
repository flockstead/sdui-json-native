#if canImport(SwiftUI)
@_spi(Renderer) import SduiNativeCore
import Foundation

/// 1 画面のイベントの列を走らせる（``SduiScreenModel/events``）。いつ走らせるか・捨てるかは、コアの `SduiEventGate`（連打・`debounceMs`）と
/// `SduiEndReachedGate`（一覧の端）が決め、ここは決まったことを Task で行う。Kotlin の `SduiScreenEvents` と同じ。
///
/// 持つのは画面のモデルだけ。モデルが破棄されると一緒に破棄され、実行中の列（`onDisappear` を除く）を取り消す。
@MainActor
final class SduiScreenEvents {
    /// 走らせる列と、走らせ方。
    private struct Chain {
        let list: SduiActionList
        /// 報告の場所（`body.children.0.onTap`）。
        let location: String
        /// ゲートと実行中の列を見分けるキー（テンプレートの項目ごとに別）。
        let key: String
        let locals: [String: JsonValue]
        let runner: SduiActionRunner
    }

    /// 一覧の端の判定（`onEndReached`・`onStartReached`）。描いている行がある間だけ持つ。
    private struct EndReached {
        var gate: SduiEndReachedGate
        /// 列の一時スコープ。前の列が書いた `state` で評価し直してからやり直すので、列を始めるたびに呼ぶ。
        var locals: @MainActor () -> [String: JsonValue]
        /// 端に近づいた後、項目がすぐ消えないかを確かめている最新の番号（``itemAppeared``）。
        var check: Int?
    }

    /// 列の `state` への書き込みを残す所。
    private let activity: SduiChainActivity
    /// 利用者の操作のイベントが来たことを伝える。
    var touched: (@MainActor () -> Void)?
    private var gates: [String: SduiEventGate] = [:]
    /// 一覧の端の判定（キーは `gates` と同じ）。
    private var endReached: [String: EndReached] = [:]
    /// ``EndReached/check`` の最後（画面で通し。捨てた後の新しい確かめが、待っている前の確かめと同じ番号にならないように）。
    private var lastCheck = 0
    /// 実行中の列とタイマー。破棄（deinit）から取り消せるよう、メインアクターの外からも触れる箱に入れる。
    private let tasks = SduiTaskBox()
    /// 画面を閉じても取り消さない列（`onDisappear`。仕様 1.1 節）。閉じた画面の計測（`track`）を最後まで送るため。
    private let lastingTasks = SduiTaskBox()
    /// 列が終わるたびに進める合図（保存する `state` は実行中の列の途中の値を外すので、終わったら保存し直す）。
    let chainTicker = SduiRedrawTicker()
    /// ``close()`` の後。新しい列とタイマーを始めない（`onDisappear` の列は始める）。
    private var closed = false
    private let clock = ContinuousClock()
    private let origin: ContinuousClock.Instant

    init(activity: SduiChainActivity) {
        self.activity = activity
        self.origin = clock.now
    }

    deinit {
        tasks.cancelAll()
    }

    /// 画面を閉じた。実行中の列（`onDisappear` を除く）を止める。
    func close() {
        closed = true
        tasks.cancelAll()
    }

    /// イベント（`location` は `body.children.0.onTap`）が来た。`concurrency`・`debounceMs` に従って実行する。
    /// `gateKey` はゲートと実行中の列を見分けるキー（テンプレートの項目ごとに別。`location` は報告の場所）。
    func trigger(
        _ list: SduiActionList,
        at location: String,
        gateKey key: String,
        locals: [String: JsonValue],
        runner: SduiActionRunner
    ) {
        if SduiScreenLoadState.isUserEvent(location.split(separator: ".").last.map(String.init) ?? "") { touched?() }
        step(Chain(list: list, location: location, key: key, locals: locals, runner: runner)) { $0.trigger(now: $1) }
    }

    /// `trigger` と同じ。今のイベントを受け付けたかを返す（実行中で `concurrency: "drop"` に捨てられたら偽）。
    func triggerAccepted(
        _ list: SduiActionList, at location: String, gateKey key: String, locals: [String: JsonValue], runner: SduiActionRunner
    ) -> Bool {
        trigger(list, at: location, gateKey: key, locals: locals, runner: runner)
        return gates[key]?.droppedLast != true
    }

    /// 引っ張って更新（`onRefresh`。仕様 14.1 節）の処理を作る。ふつうのイベントと同じゲートで列を実行し、そのゲートが空くまで
    /// （実行中の列と debounce の待ちが無くなるまで）待つ。インジケータはこの間出し続ける。実行中にもう一度引っ張っても、
    /// `concurrency` に従う（既定の `drop` なら何もせず、今の実行が終わるまで待つ）。
    func refreshAction(
        list: SduiActionList,
        at location: String,
        gateKey key: String,
        locals: @escaping @MainActor () -> [String: JsonValue],
        runner: SduiActionRunner
    ) -> @Sendable () async -> Void {
        let untilIdle = waitUntilIdle(gateKey: key)
        return { @MainActor [weak self] in
            self?.trigger(list, at: location, gateKey: key, locals: locals(), runner: runner)
            await untilIdle()
        }
    }

    /// `key` のゲートが空くまで（``isBusy(gateKey:)`` が偽になるまで）待つ処理を作る。
    /// - 待ちは短い間隔で見に行く（列の終わりはゲートの外の Task で決まるので、終わりの通知を足すより単純にする）。
    /// - 弱く持つ。待っている間に画面を閉じてモデルを手放したら、待つのをやめる（列はモデルの破棄で取り消される）。
    /// - 呼んだ側の Task が取り消されても待つのをやめる。列はモデルが持つので、そのときは取り消さない。
    func waitUntilIdle(gateKey key: String) -> @MainActor @Sendable () async -> Void {
        { [weak self] in
            while self?.isBusy(gateKey: key) == true {
                do {
                    try await Task.sleep(for: .milliseconds(50))
                } catch {
                    return
                }
            }
        }
    }

    /// `key` のゲートに、実行中の列か debounce の待ちがあるか。
    func isBusy(gateKey key: String) -> Bool {
        !closed && gates[key]?.isBusy == true
    }

    /// 一覧の項目が描かれた。末尾（`edge` が `.start` なら先頭）に近づいたら（`SduiEndReachedGate`）
    /// `onEndReached`（`onStartReached`）の列を実行する（仕様 14.1 節）。
    func itemAppeared(
        index: Int, count: Int, owner: UUID, threshold: Int, edge: SduiEndReachedGate.Edge,
        list: SduiActionList, at location: String, gateKey key: String, locals: @escaping @MainActor () -> [String: JsonValue], runner: SduiActionRunner
    ) {
        var end = endReached[key] ?? EndReached(gate: SduiEndReachedGate(threshold: threshold, edge: edge), locals: locals)
        end.locals = locals
        if end.gate.threshold != threshold || end.gate.edge != edge { end.gate = SduiEndReachedGate(threshold: threshold, edge: edge) }
        let fire = end.gate.appeared(index: index, count: count, owner: owner)
        if fire {
            lastCheck += 1
            end.check = lastCheck
        }
        endReached[key] = end
        guard fire else { return }
        // 並べ直しの途中で一度描かれただけの項目では走らせない（`SduiEndReachedGate.isZoneVisible`）。待つのは数コマ分だけ。
        let check = lastCheck
        Task { [weak self] in
            try? await Task.sleep(nanoseconds: Self.endReachedCheckDelay)
            guard let self, let end = endReached[key], end.check == check, end.gate.isZoneVisible else { return }
            step(Chain(list: list, location: location, key: key, locals: locals(), runner: runner)) { $0.trigger(now: $1) }
        }
    }

    /// 端の項目が描かれてから、まだ描かれているかを確かめるまで（50 ミリ秒）。
    private static let endReachedCheckDelay: UInt64 = 50_000_000

    /// 一覧の項目が消えた。
    func itemDisappeared(index: Int, count: Int, owner: UUID, gateKey key: String) {
        endReached[key]?.gate.disappeared(index: index, count: count, owner: owner)
        // 1 つも描いていなければ捨てる（行が入れ替わる一覧の中の一覧で増え続けないように）。
        if endReached[key]?.gate.isEmpty == true { endReached[key] = nil }
    }

    /// 覚えているイベントと端の判定の数（テスト用。消えた行の分が増え続けないこと）。
    var rememberedEventCount: Int { gates.count + endReached.count + tasks.count }

    /// `chain` のゲートを `advance` で 1 つ進めて、決まったことを行う。一覧の端の列が捨てられたら（前の列がまだ走っている。`debounceMs` が
    /// あれば期限のとき）、端の判定に伝えて、列が終わったときに見直させる（``finished(id:_:)``）。
    private func step(_ chain: Chain, _ advance: (inout SduiEventGate, Int) -> [SduiEventGate.Effect]) {
        var gate = gates[chain.key] ?? SduiEventGate(for: chain.list)
        let effects = advance(&gate, now())
        gates[chain.key] = gate
        if gate.droppedLast { endReached[chain.key]?.gate.dropped() }
        apply(effects, chain)
    }

    private func apply(_ effects: [SduiEventGate.Effect], _ chain: Chain) {
        let key = chain.key
        // 閉じた後に来たイベント（見えなくなるのを待っていた子の `onDisappear` など）。`debounceMs` の待ちは捨てる（仕様 1.1 節）。
        let effects = closed ? effects.filter { if case .start = $0 { Self.outlivesScreen(key) } else { false } } : effects
        for effect in effects {
            switch effect {
            case let .start(id):
                let writer = SduiChainActivity.Writer(activity: activity, chain: key)
                (Self.outlivesScreen(key) ? lastingTasks : tasks).set("\(key)#\(id)", Task { [weak self] in
                    // 入力欄が「ほかのアクションが書いた値か」を見分けるため、この列の書き込みをキーで残す（仕様 13.1 節）。
                    await SduiChainActivity.$writer.withValue(writer) {
                        _ = await chain.runner.run(chain.list, at: chain.location, locals: chain.locals)
                    }
                    self?.finished(id: id, chain)
                })
            case let .cancel(id):
                tasks.cancel("\(key)#\(id)")
                lastingTasks.cancel("\(key)#\(id)")
            case let .schedule(at):
                let delay = max(at - now(), 0)
                tasks.set("\(key)#timer", Task { [weak self] in
                    do {
                        try await Task.sleep(for: .milliseconds(delay))
                    } catch {
                        return  // 取り消された（次の予約で置き換わった・画面が破棄された）。
                    }
                    // 眠り終えた後に取り消されていたら、下で消すのは次の予約のタイマーになる。
                    guard let self, !Task.isCancelled else { return }
                    tasks.remove("\(key)#timer")
                    step(chain) { $0.tick(now: $1) }
                })
            }
        }
    }

    /// `chain` の列 `id` が終わった。
    private func finished(id: Int, _ chain: Chain) {
        let key = chain.key
        tasks.remove("\(key)#\(id)")
        lastingTasks.remove("\(key)#\(id)")
        chainTicker.advance()
        guard var gate = gates[key] else { return }
        let effects = gate.finished(id: id)
        // 覚えることの無いゲートは捨てる（行が入れ替わる一覧で増え続けないように）。`replace` は、取り消した列が後から終わって
        // 番号を取り違えるので残す。
        gates[key] = gate.isBusy || gate.concurrency != .drop ? gate : nil
        apply(effects, chain)
        // 端で捨てられた列があれば、まだ端が描かれているうちに実行し直す。
        guard endReached[key]?.gate.idle() == true, let locals = endReached[key]?.locals else { return }
        // 描かれているかを確かめている途中の分（`itemAppeared`）と、2 回走らせない。
        endReached[key]?.check = nil
        step(Chain(list: chain.list, location: chain.location, key: key, locals: locals(), runner: chain.runner)) { $0.trigger(now: $1) }
    }

    /// 画面を閉じても取り消さない列か（`onDisappear` のゲート。キーの終わりはイベントの名前）。
    /// 走り出した列だけで、`debounceMs` で待っている間に閉じたものは捨てる。
    private static func outlivesScreen(_ key: String) -> Bool { key.hasSuffix("#onDisappear") }

    /// ゲートに渡す、単調な時計のミリ秒。
    private func now() -> Int {
        let elapsed = clock.now - origin
        return Int(elapsed.components.seconds) * 1000 + Int(elapsed.components.attoseconds / 1_000_000_000_000_000)
    }
}

/// 実行中の Task を名前で持つ。同じ名前で入れると前のものを取り消す。どのスレッドからも触れる。
final class SduiTaskBox: @unchecked Sendable {
    // 不変条件: `tasks` は `lock` を持っている間だけ読み書きする。
    private let lock = NSLock()
    private var tasks: [String: Task<Void, Never>] = [:]

    func set(_ key: String, _ task: Task<Void, Never>) {
        lock.lock()
        let previous = tasks.updateValue(task, forKey: key)
        lock.unlock()
        previous?.cancel()
    }

    func cancel(_ key: String) {
        lock.lock()
        let task = tasks.removeValue(forKey: key)
        lock.unlock()
        task?.cancel()
    }

    func remove(_ key: String) {
        lock.lock()
        tasks.removeValue(forKey: key)
        lock.unlock()
    }

    func cancelAll() {
        lock.lock()
        let all = tasks.values
        tasks = [:]
        lock.unlock()
        all.forEach { $0.cancel() }
    }

    var count: Int {
        lock.lock()
        defer { lock.unlock() }
        return tasks.count
    }
}
#endif
