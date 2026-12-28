/// アクション列の 1 回の実行で数えるもの・今いる所・`state` に書いたもの。
///
/// ``SduiChainActivity/settled(_:)`` が、保存する `state` から「この列が後で書き直すつもりの、途中の値」（送信中の印など）を外すのに使う
/// （仕様 2.1 節）。
@MainActor
final class SduiRunningChain {
    /// 実行したアクションの数。
    var count = 0
    /// 上限に達した。以降は `finally` も含めて何も実行しない（報告は 1 回だけ）。
    var exhausted = false

    /// 実行している列と、その何番目にいるか。
    struct Frame {
        let list: SduiActionList
        var index = -1
        var inFinally = false
    }

    /// `setState` の 1 回。`path` は JSON に書いた書き先、`target` は実際に書いたパス。
    struct Write {
        let sequence: Int64
        let path: SduiStatePath
        let target: JsonPath
        /// 列が書く前の値（取り消された列の元の値を引き継ぐことがある）。
        var before: JsonValue
        let after: JsonValue
    }

    /// 外側から順の、実行している列（分岐・`onSuccess`・`call` の先に入るたびに積む）。
    var frames: [Frame] = []
    var writes: [Write] = []

    /// 名前付きアクション（`call` の先もこれから書く所に数える）。
    private let named: [String: SduiActionList]

    init(named: [String: SduiActionList]) {
        self.named = named
    }

    /// 失敗した：失敗は外側の列に伝わるので、どの列も今の並びの残りはもう実行しない（まだの `finally` は実行する）。
    func skipRest() {
        for i in frames.indices { frames[i].index = frames[i].inFinally ? frames[i].list.finally.count : frames[i].list.steps.count }
    }

    /// まだ書き直す所の残っている書き込み（これからの `setState` が、同じ所に書きうるもの）。
    func unsettled() -> [Write] {
        guard !writes.isEmpty else { return [] }
        let pending = self.pending()
        return writes.filter { write in pending.contains { Self.reaches($0, write) } }
    }

    private static func reaches(_ path: SduiStatePath, _ write: Write) -> Bool {
        switch (path, write.path) {
        case let (.fixed(path), _): return SduiChainActivity.overlaps(path.segments, write.target.segments.dropFirst())
        case let (.template(a), .template(b)): return sameText(a, b)
        case (.template, .fixed): return false
        }
    }

    /// これから実行しうる `setState` の書き先。
    private func pending() -> [SduiStatePath] {
        var found: [SduiStatePath] = []
        var called: Set<String> = []

        func collect(_ actions: [SduiAction]) {
            for action in actions {
                if case let .setState(path, _) = action { found.append(path) }
                for list in Self.branches(action) { collect(list.steps + list.finally) }
                if case let .call(name, _) = action, called.insert(name).inserted, let list = named.exactValue(forKey: name) {
                    collect(list.steps + list.finally)
                }
            }
        }
        for frame in frames {
            if frame.inFinally {
                collect(Array(frame.list.finally.dropFirst(frame.index + 1)))
            } else {
                collect(frame.list.steps.dropFirst(frame.index + 1) + frame.list.finally)
            }
        }
        // 返事を待っているアクションは、どちらの分岐にも進みうる（進んだら、その列が上に積まれる）。
        if let top = frames.last {
            let actions = top.inFinally ? top.list.finally : top.list.steps
            if actions.indices.contains(top.index) {
                for list in Self.branches(actions[top.index]) { collect(list.steps + list.finally) }
            }
        }
        return found
    }

    private static func branches(_ action: SduiAction) -> [SduiActionList] {
        switch action {
        case let .if(_, then, otherwise): return [then, otherwise]
        case let .request(_, onSuccess, onFailure): return [onSuccess, onFailure]
        case let .custom(_, _, onSuccess, onFailure): return [onSuccess, onFailure]
        case let .alert(_, _, buttons, _): return buttons.map(\.onTap)
        default: return []
        }
    }
}
