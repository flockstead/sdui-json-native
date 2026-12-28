@_spi(Renderer) import SduiNativeCore
import Foundation

/// 次のモーダル・シートを、並び（モーダル 1 枚分の画面）のどこから出すかを決める（SwiftUI に依存しない。Linux でもテストする）。
///
/// iOS では、1 つの並びから重ねられるものは 1 つだけなので、`panel` を開いたまま並びからモーダルを出そうとすると、パネルを閉じるまで
/// 出てこない。開いているパネルがあれば、その中から出す。決めた場所は、そのモーダルが閉じるまで変えない（途中で変えると、出ている画面を
/// 閉じて開き直すことになり、中の `state` が消える）。
struct SduiModalPlace {
    private struct Panel {
        let id: UUID
        let isOpen: @MainActor () -> Bool
        /// 出ている中身の数（閉じる途中で開き直した引き出しは、前の中身が消える前に次の中身が出る）。
        var contents: Int
    }

    /// 中身を出しているパネル（後から開いたものが後ろ）。
    private var panels: [Panel] = []
    /// 決めたモーダルの `id` と、出すパネル（`nil` は並びから）と、決めたときに開いていて、まだ中身が消えていないパネル。
    private var decided: (modal: Int, panel: UUID?, open: Set<UUID>)?

    /// パネルの中身が出た。`isOpen` は今の `bind` の値を読む（閉じる `setState` のすぐ後の `navigate` を、閉じていくパネルに載せない）。
    mutating func appeared(_ id: UUID, isOpen: @escaping @MainActor () -> Bool) {
        let before = panels.first { $0.id == id }?.contents ?? 0
        panels.removeAll { $0.id == id }
        panels.append(Panel(id: id, isOpen: isOpen, contents: before + 1))
    }

    /// パネルの中身が消えた。モーダルを載せていたパネルなら真（並びから出し直す）。
    mutating func disappeared(_ id: UUID) -> Bool {
        guard let index = panels.firstIndex(where: { $0.id == id }) else { return false }
        panels[index].contents -= 1
        guard panels[index].contents == 0 else { return false }
        panels.remove(at: index)
        decided?.open.remove(id)
        guard let decided, decided.panel == id else { return false }
        self.decided = nil
        return true
    }

    /// `id` のパネルを、`modal` を出している間も出したままにするか。モーダルを出す場所を決めたときに開いていたものだけで、後から開いた
    /// ものと、閉じる動きの途中で開き直したものは、モーダルが閉じてから出す（並びから重ねられるものは 1 つだけ）。
    @MainActor
    mutating func keeps(_ id: UUID, under modal: Int) -> Bool {
        _ = panel(for: modal)
        return decided?.open.contains(id) ?? false
    }

    /// `modal` の画面を出すパネル（`nil` は並びから）。同じモーダルには同じ答えを返す。
    @MainActor
    mutating func panel(for modal: Int) -> UUID? {
        if let decided, decided.modal == modal { return decided.panel }
        let open = panels.filter { $0.isOpen() }.map(\.id)
        decided = (modal, open.last, Set(open))
        return open.last
    }
}
