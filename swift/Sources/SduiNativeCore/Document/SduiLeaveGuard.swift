/// 離れる前の確認（`navigation.confirmLeave`。仕様 1.4 節）の判定。利用者の操作で画面を閉じる所は、どれもここで決める
/// （どの操作で確かめるかの表は `schema/samples/leave/walks.json`）。
///
/// 覆われて描いていない画面の分も覚えておく（シートを払うと、下の画面ごと閉じるため）。
@_spi(Renderer) public struct SduiLeaveGuard: Sendable, Hashable {
    /// 確かめている途中のもの。`id` は、離れるなら閉じる画面（とその上）。`top` は、確かめ始めたときのいちばん上の画面。
    public struct Asking: Sendable, Hashable {
        public let id: Int
        public let top: Int
        public let confirm: SduiNavigationBar.ConfirmLeave

        public init(id: Int, top: Int, confirm: SduiNavigationBar.ConfirmLeave) {
            self.id = id
            self.top = top
            self.confirm = confirm
        }
    }

    /// 画面の `id` から、今出す確認（確かめる間だけ）。
    private var confirms: [Int: SduiNavigationBar.ConfirmLeave] = [:]
    /// 確かめている途中のもの。
    public private(set) var asking: Asking?

    public init() {}

    /// `id` の画面が伝えた確認。無ければ `nil`。
    public func confirm(_ id: Int) -> SduiNavigationBar.ConfirmLeave? { confirms[id] }

    /// `id` の画面の確認を `confirm` に替える（`nil` なら確かめない）。
    public mutating func set(_ id: Int, _ confirm: SduiNavigationBar.ConfirmLeave?) { confirms[id] = confirm }

    /// 履歴に残っている画面（`ids`）の分だけにする。確かめている間にいちばん上の画面が替わったら
    /// （閉じた・届いた URL が別の画面を開いた）、確認も消す（離れるを押して、後から開いた画面まで閉じないように）。
    public mutating func keep(_ ids: Set<Int>) {
        confirms = confirms.filter { ids.contains($0.key) }
        if let asking, asking.top != ids.max() { self.asking = nil }
    }

    /// `id` の画面とその上を閉じる前に出す確認（閉じる画面のうち、いちばん上のもの）。無ければ `nil`。
    /// 最初の画面は閉じられないので、確かめない。
    public func confirmClosing(_ id: Int, _ stack: SduiNavigationStack) -> SduiNavigationBar.ConfirmLeave? {
        guard let at = stack.entries.firstIndex(where: { $0.id == id }), at > 0 else { return nil }
        return stack.entries[at...].reversed().lazy.compactMap { confirms[$0.id] }.first
    }

    /// `id` の画面とその上を閉じる前に確かめるなら、確認を出して `true`。要らなければ `false`（呼んだ側がすぐ閉じてよい）。
    public mutating func askToClose(_ id: Int, _ stack: SduiNavigationStack) -> Bool {
        guard let confirm = confirmClosing(id, stack), let top = stack.entries.last?.id else { return false }
        asking = Asking(id: id, top: top, confirm: confirm)
        return true
    }

    /// 選んでいるタブをもう一度押した（最初の画面の上を全部閉じる）ときの ``askToClose(_:_:)``。
    public mutating func askToReturn(_ stack: SduiNavigationStack) -> Bool {
        stack.entries.dropFirst().first.map { askToClose($0.id, stack) } ?? false
    }

    /// 答えた（離れるなら、呼んだ側が ``Asking/id`` の画面を閉じる）。
    public mutating func answer() { asking = nil }
}
