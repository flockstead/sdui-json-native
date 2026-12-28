#if canImport(SwiftUI)
import Foundation
@_spi(Renderer) import SduiNativeCore
import SwiftUI

/// 一覧の末尾に近づいたとき（`onEndReached`）・先頭に近づいたとき（`onStartReached`。仕様 14.1 節）の処理。
/// 項目が描かれた・消えたことをモデルに伝え、実行するかはコアの `SduiEndReachedGate` が決める。
@MainActor
struct SduiEndReached {
    let model: SduiScreenModel
    let threshold: Int
    let edge: SduiEndReachedGate.Edge
    let list: SduiActionList
    let location: String
    let gateKey: String
    /// 列が読む一時スコープ。列を始めるたびに呼ぶ（モデルが持つので、モデルを強く持たせない）。
    let locals: @MainActor () -> [String: JsonValue]
    let runner: SduiActionRunner
    /// 真を返す間は、描かれたことを伝えない（前に足した項目の位置を戻している間。``SduiKeepPositionBox/holds(_:)``。
    /// 下から並べる `list` を開いて下端へ合わせ終えるまで。``SduiBottomAnchorBox/holdsStart``）。
    var paused: (@MainActor () -> Bool)?

    func appeared(index: Int, count: Int, owner: UUID) {
        if paused?() == true { return }
        model.events.itemAppeared(
            index: index, count: count, owner: owner, threshold: threshold, edge: edge,
            list: list, at: location, gateKey: gateKey, locals: locals, runner: runner
        )
    }

    /// 見る端の範囲（末尾・先頭の `threshold` 個）の項目か。
    func watches(index: Int, count: Int) -> Bool {
        edge == .end ? index >= count - threshold : index < threshold
    }

    func disappeared(index: Int, count: Int, owner: UUID) {
        model.events.itemDisappeared(index: index, count: count, owner: owner, gateKey: gateKey)
    }
}

extension View {
    /// 遅延描画の項目が描かれた・消えたことを `endReached` に伝える。`nil` なら何もしない。
    /// 添字か項目の数が変わったら、描かれたものとして伝え直す（続きを足したあとに、見えている端の項目でまた判定する。
    /// 前に項目を足したときは添字も変わる。Compose と同じ）。`epoch` が変わったときも伝え直す（止めていた判定を、
    /// 見えている行で始め直す）。
    @ViewBuilder
    ///
    /// `checksPlace` なら、見る端の範囲の項目は、描かれただけでなくスクロールの見せている範囲に入ってから伝える（``SduiRowPlaceProbe``）。
    func sduiEndReached(
        _ endReached: SduiEndReached?, index: Int, count: Int, epoch: Int = 0, checksPlace: Bool = false
    ) -> some View {
        if let endReached {
            modifier(SduiEndReachedRow(
                endReached: endReached, told: SduiEndReachedRow.Told(index: index, count: count, epoch: epoch),
                measures: checksPlace && endReached.watches(index: index, count: count)
            ))
        } else {
            self
        }
    }
}

/// 1 つの行が描かれた・消えたことを伝える。伝えた添字と数は自分で持ち、消すときはそれを使う
/// （`onChange` のクロージャが捕まえる値が前の描画か今の描画かに頼らない。先頭の判定は添字と数の両方で覚える）。
struct SduiEndReachedRow: ViewModifier {
    struct Told: Equatable {
        var index: Int
        var count: Int
        /// 伝え直しの合図（添字と数が同じでも、変わったら伝え直す）。
        var epoch = 0
    }

    let endReached: SduiEndReached
    let told: Told
    /// 位置を測って、見せている範囲に入ってから伝えるか。
    let measures: Bool
    /// 見せている範囲に入っているか（`measures` のときだけ測る）。
    @State private var inPlace = false
    @State private var last: Told?
    /// この行の印（同じ添字の古い行が後から消えても、この行まで消えたと数えない）。
    @State private var owner = UUID()
    /// 今の描画の ``endReached``（`onChange` の閉包は前の描画の `self` を持ち、前の `item` で読み足してしまう）。
    @State private var latest = SduiLastMeasured<SduiEndReached>()

    func body(content: Content) -> some View {
        let _ = (latest.value = endReached)
        content
            // 前もって組んだだけで見えていない間は伝えない（``SduiShownLifecycle``）。
            .modifier(SduiShownLifecycle(
                inPlace: !measures || inPlace,
                leavesAtOnce: true,
                appear: {
                    endReached.appeared(index: told.index, count: told.count, owner: owner)
                    last = told
                },
                disappear: {
                    if let last { endReached.disappeared(index: last.index, count: last.count, owner: owner) }
                    last = nil
                }
            ))
            .onChange(of: told) { new in
                guard let previous = last else { return }  // 描かれていない間は伝えない（出たときに伝える）。
                latest.value?.disappeared(index: previous.index, count: previous.count, owner: owner)
                latest.value?.appeared(index: new.index, count: new.count, owner: owner)
                last = new
            }
            .background { if measures { SduiRowPlaceProbe { inPlace = $0 } } }
    }
}

/// 項目が、スクロールの見せている範囲（バーの裏を除く）に入っているかを測る。
///
/// SwiftUI の `LazyVGrid` は、幅が変わる（端末の回転）と遠い項目まで描き、しばらく消さない。描かれたことだけを見ると、末尾から遠いのに
/// `onEndReached` が走る。測るのは `grid` の端の範囲の数個だけ。
private struct SduiRowPlaceProbe: View {
    let tell: (Bool) -> Void
    @Environment(\.sduiAppearViewport) private var viewport
    @State private var last = SduiLastMeasured<CGRect>()

    var body: some View {
        Color.clear
            .onGeometryChange(for: CGRect.self, of: { $0.frame(in: .global) }) { frame in
                last.value = frame
                check(frame, in: viewport)
            }
            // 新しい範囲は引数から取る（`onChange` の閉包は前の描画の `self` を持つ）。
            .onChange(of: viewport) { viewport in
                if let frame = last.value { check(frame, in: viewport) }
            }
    }

    private func check(_ frame: CGRect, in viewport: SduiAppearViewport) {
        switch viewport {
        case .none: tell(true)
        // 測ったら onChange(of: viewport) でもう一度見る。
        case .pending: break
        // 大きさ 0 の項目も、範囲の中（端を含む）にあれば入っているとみなす（`intersects` は空の枠を偽にする）。
        case let .rect(shown):
            tell(frame.maxY >= shown.minY && frame.minY <= shown.maxY && frame.maxX >= shown.minX && frame.minX <= shown.maxX)
        }
    }
}
#endif
