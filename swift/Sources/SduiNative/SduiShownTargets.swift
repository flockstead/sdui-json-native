#if canImport(SwiftUI)
@_spi(Renderer) import SduiNativeCore
import Foundation

/// アクションが `id` で指す、今出ている部品の表（``SduiScrollTargets``・``SduiSwipeTargets``）。Kotlin の `SduiShownTargets` と同じ。
///
/// - 同じ `id` のものが 2 つ以上出ていれば、後に出たものを指す。それが消えたら、まだ出ている中で後に出たものに戻る。
/// - `id` は Unicode スカラーの並びで比べる（NFC と NFD は別の `id`。Kotlin の `String` と同じ）。
@MainActor
class SduiShownTargets<Handler> {
    /// `id` ごとの、出た順の並び（最後のものを指す）。
    private var entries: [[Unicode.Scalar]: [(token: UUID, handler: Handler)]] = [:]

    /// [id] の部品が出た。いちばん後に出たものにする。
    func register(_ id: String, token: UUID, _ handler: Handler) {
        let key = Array(id.unicodeScalars)
        entries[key] = entries[key, default: []].filter { $0.token != token } + [(token, handler)]
    }

    /// 出ている部品の動かし方を、今の描画のものに差し替える（出た順は変えない。出ていなければ何もしない）。
    func update(_ id: String, token: UUID, _ handler: Handler) {
        let key = Array(id.unicodeScalars)
        guard let i = entries[key]?.firstIndex(where: { $0.token == token }) else { return }
        entries[key]?[i] = (token, handler)
    }

    /// [id] の部品が消えた。ほかのもの（[token] が違う）は残す。
    func unregister(_ id: String, token: UUID) {
        let key = Array(id.unicodeScalars)
        let list = (entries[key] ?? []).filter { $0.token != token }
        entries[key] = list.isEmpty ? nil : list
    }

    /// [id] で指すもの。出ていなければ `nil`。
    func shown(_ id: String) -> Handler? { entries[Array(id.unicodeScalars)]?.last?.handler }

    /// 書いた state が描かれるまで待ってから、[act] を走らせる。SwiftUI には描画の時計が無いので、モデルの購読が回るのを譲ってから、
    /// 1 フレーム分（描画は実行ループの終わりにまとめて行う）待つ。
    func afterFrame(_ act: @MainActor () -> SduiActionResult) async -> SduiActionResult {
        await Task.yield()
        try? await Task.sleep(nanoseconds: 17_000_000)
        // 待つ間に列が取り消されたら動かさない（ランナーは取り消しとして抜ける。Kotlin と同じ）。
        if Task.isCancelled { return .notHandled }
        return act()
    }
}
#endif
