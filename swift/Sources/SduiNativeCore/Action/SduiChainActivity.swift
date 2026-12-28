/// 入力欄の値を書いたのが「その欄の入力の流れ」か「ほかのアクション」かを見分けるための、書き込みの記録（仕様 13.1 節）。
///
/// アクションの列が `setState` で `state` に書くたびに、その列のゲートのキー（`onChange` なら欄ごとのキー）と書いたパスを `record` する。
/// レンダラは列を `SduiChainActivity.$writer` の値を付けて実行し、ランナーが書いたときにその値の `chain` で記録する。
/// 欄は自分の入力を書く直前に `mark` を取っておき、`bind` の値が変わったときに `outside(since:own:)` で「その後に、自分の
/// `onChange` 以外の列が `bind` に書いたか」を聞く。真なら、その値はほかのアクション（送信のボタンの `setState` など）が書いたものとみなし、
/// 変換中でも表示を合わせる（`SduiComponent.TextField.syncsDisplay`）。
///
/// 実行中の列が書いた途中の値（送信中の印など）も覚え、保存する `state` から外す（`settled`。仕様 2.1 節。表は `schema/samples/events/unfinished.json`）。
///
/// 見分けに覚えるのは最近の `capacity` 個の書き込みだけ。表は `schema/samples/events/activity.json`。
@MainActor
@_spi(Renderer) public final class SduiChainActivity {
    /// 列を実行するときに付ける、書き込みの記録先と列のキー（`$writer.withValue` で付ける）。
    @TaskLocal public static var writer: Writer?

    /// 書き込みの記録先と、書いている列のキー。
    public struct Writer: Sendable {
        public let activity: SduiChainActivity
        /// 書いている列のキー（ゲートのキー）。
        public let chain: String

        public init(activity: SduiChainActivity, chain: String) {
            self.activity = activity
            self.chain = chain
        }
    }

    /// 覚えておく書き込みの数。これより古い書き込みは、聞かれたら「ほかの列が書いた」とみなす（合わせる側に倒す）。
    public static let capacity = 32

    /// 今までに記録した書き込みの数（`mark` が返す）。
    private var sequence: Int64 = 0
    /// 新しい順に並べた、最近の書き込み（番号・キー・パス）。
    private var recent: [(sequence: Int64, key: String, path: JsonPath)] = []

    /// 実行中の列。
    private var running: [SduiRunningChain] = []
    /// 取り消された列が書き残した、書き直すつもりだった値（古い順）。
    private var abandoned: [SduiRunningChain.Write] = []
    /// 直前の `record` が書き替えた、`abandoned` の値。
    private var replaced: [SduiRunningChain.Write] = []

    public init() {}

    /// キー `key` の列（またはその欄の入力）が `state` の `path` に書いた。
    public func record(_ key: String, path: JsonPath) {
        sequence += 1
        // 前の列が書き残した所に書いた。同じ所を続きの列が書いたなら、`wrote` が元の値を引き継ぐ。
        replaced = abandoned.filter { Self.overlaps($0.target.segments, path.segments[...]) }
        abandoned.removeAll { Self.overlaps($0.target.segments, path.segments[...]) }
        recent.insert((sequence, key, path), at: 0)
        if recent.count > Self.capacity { recent.removeLast() }
    }

    /// 今の位置。欄が入力を書く直前に取っておく。
    public var mark: Int64 { sequence }

    /// `mark` の後に、キーが `own` でない列が `path` に書いたか（`path` の中・`path` を含む所に書いたものも数える）。
    /// 覚えている数を超えて書かれていたら、真（確かめられないので、合わせる側に倒す）。
    public func outside(since mark: Int64, own: String, path: JsonPath) -> Bool {
        for write in recent where write.sequence > mark {
            if !sameText(write.key, own), Self.overlaps(write.path.segments, path.segments[...]) { return true }
        }
        let oldest = recent.last?.sequence ?? sequence + 1
        return sequence > mark && oldest > mark + 1
    }

    /// 片方がもう片方の前の部分（同じも含む）か。
    static func overlaps(_ a: [String], _ b: ArraySlice<String>) -> Bool {
        zip(a, b).allSatisfy { sameText($0, $1) }
    }

    func begin(_ chain: SduiRunningChain) {
        running.append(chain)
    }

    /// 列が終わった。取り消されたなら、書き直すつもりだった値を覚えておく（`capacity` 個まで）。
    func end(_ chain: SduiRunningChain, cancelled: Bool) {
        running.removeAll { $0 === chain }
        guard cancelled else { return }
        // 取り消した列は、次の列が書いた後に終わることがある（返事を待つ処理が取り消しにすぐ応えない）。
        // 続きの列に元の値を引き継がせるので、新しい順に見る（同じ所に何度か書いていても、最初に書く前まで戻れる）。
        let left = chain.unsettled().reversed().filter { !passed($0, by: chain) }
        abandoned = (abandoned + left).sorted { $0.sequence < $1.sequence }
        abandoned.removeFirst(max(abandoned.count - Self.capacity, 0))
    }

    /// 列 `chain` の書いた `write` の上に、ほかの列・入力がもう書いたか。書いた列がまだ途中なら、元の値を引き継がせる。
    /// 覚えている数より前の書き込みは確かめられないので、書いたとみなす（今の値のまま保存する）。
    private func passed(_ write: SduiRunningChain.Write, by chain: SduiRunningChain) -> Bool {
        func inherits(_ later: SduiRunningChain.Write) -> Bool {
            later.sequence > write.sequence && later.target.segments.count == write.target.segments.count
                && Self.overlaps(later.target.segments, write.target.segments[...])
        }
        // すぐ後の書き込みだけが引き継ぐ。
        let next = (running.flatMap(\.writes) + abandoned).filter { inherits($0) }.map(\.sequence).min()
        func inherit(_ writes: inout [SduiRunningChain.Write]) {
            for i in writes.indices where writes[i].sequence == next && writes[i].before.strictlyEquals(write.after) {
                writes[i].before = write.before
            }
        }
        for other in running { inherit(&other.writes) }
        inherit(&abandoned)
        guard let oldest = recent.last?.sequence else { return false }
        let own = Set(chain.writes.map(\.sequence))
        return oldest > write.sequence || recent.contains {
            $0.sequence > write.sequence && !own.contains($0.sequence) && Self.overlaps($0.path.segments, write.target.segments[...])
        }
    }

    /// 列 `chain` の `setState` が `target` に書いた（`record` のすぐ後に呼ぶ）。
    func wrote(_ chain: SduiRunningChain, path: SduiStatePath, target: JsonPath, before: JsonValue, after: JsonValue) {
        // 取り消された列（連打で始め直したなど）が残した値の上に書いたなら、その列が書く前の値を元の値にする。
        // 同じ所に何度か書いた列なら、新しい順にたどって、最初に書く前まで戻る。
        let origin = replaced.reversed().reduce(before) { value, left in
            left.target.segments.count == target.segments.count && left.after.strictlyEquals(value) ? left.before : value
        }
        chain.writes.append(.init(sequence: sequence, path: path, target: target, before: origin, after: after))
    }

    /// 保存する `state`。実行中（か、途中で取り消された）列が書いた値のうち、その列がこれから書き直しうるもの（`busy: true` を書いて
    /// 返事を待っているなど）を、書く前の値に戻す。プロセスが作り直されると列は続かないので、そのまま保存すると戻す人がいなくなるため。
    /// その後にほかの列・入力が別の値を書いていれば、触らない（仕様 2.1 節）。
    public func settled(_ state: JsonValue) -> JsonValue {
        var settled = state
        let writes = running.flatMap { $0.unsettled() } + abandoned
        for write in writes.sorted(by: { $0.sequence > $1.sequence }) {
            let path = JsonPath(Array(write.target.segments.dropFirst()))
            guard let value = settled.value(at: path), value.strictlyEquals(write.after) else { continue }
            // 値が同じなら書ける所なので、失敗しない想定。失敗したら今の値のまま保存する。
            if let next = try? settled.setting(write.before, at: path) { settled = next }
        }
        return settled
    }
}
