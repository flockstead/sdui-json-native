import Foundation

/// ルートからノードまで辿ったときの `args`・`let`。入力の値を `bind` に書いた後のイベントで、今の `state` で評価し直すために覚える
/// （仕様 1.1 節。レンダラの文脈の `currentLocals` と同じ）。`item` は辿ったときの値のまま。Kotlin の `ScreenTestLet` と同じ。
struct ScreenTestLet {
    /// 一時スコープを変えるノード（部品・`let`）と、その外側の一時スコープ（外側から。ノードの `data` が隠した `data` があれば、それも入る）。
    private var path: [(node: SduiNode, outside: [String: JsonValue])] = []

    /// `node` に入った。`outside` は `node` の外側の一時スコープ。
    mutating func enter(_ node: SduiNode, outside: [String: JsonValue]) {
        if node.changesLocals { path.append((node, outside)) }
    }

    /// `locals` の `args`・`let` を、`base`（一時スコープを含まない今のスコープ）で評価し直した値に替える。
    func refreshed(_ locals: [String: JsonValue], in base: SduiScope) -> [String: JsonValue] {
        refreshed(locals, upTo: path.count, in: base)
    }

    private func refreshed(_ given: [String: JsonValue], upTo count: Int, in base: SduiScope) -> [String: JsonValue] {
        guard count > 0 else { return given }
        let (node, outside) = path[count - 1]
        // そのノードから見える data で評価する（内側のノードの data は見えない）。
        let visible = outside[SduiStore.dataScope].map { base.adding([SduiStore.dataScope: $0]) } ?? base
        return node.currentLocals(given, base: visible, outside: refreshed(outside, upTo: count - 1, in: base))
    }
}

extension ExploreNode {
    /// `let` を覚えずに引く。
    func locals(in scope: SduiScope, report: SduiIssueReporter?, ownArgs: Bool = true, upTo: Int? = nil) -> [String: JsonValue]? {
        var lets = ScreenTestLet()
        return locals(in: scope, report: report, ownArgs: ownArgs, upTo: upTo, lets: &lets)
    }
}

/// 実行の途中で入れ替える ``ScreenTestLet``。
final class ScreenTestLetBox {
    var value = ScreenTestLet()
}
