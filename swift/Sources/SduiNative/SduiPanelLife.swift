import Foundation

/// パネルが出ているかを、中身の描画の出入りから決める（SwiftUI に依存しない。Linux でもテストする）。`onAppear`・`onDisappear` は、
/// パネルが開く・閉じるたびに 1 回ずつ走らせる（仕様 13 節）。
///
/// 引き出しは全画面の重ねで出すので、SwiftUI は、画面を移っている間に開くと中身を作り直すことがある（出て、消えて、また出る。出ていない
/// 中身が消えたとだけ知らせることもある）。中身の出入りをそのままイベントにすると、短い間に重なった分がゲートで捨てられて、
/// `onDisappear` だけが余る。
struct SduiPanelLife {
    /// 走らせるイベント。
    struct Events: Equatable {
        var hides = false
        var shows = false
    }

    /// 今出ている中身（作り直すたびに別の印。閉じる途中で開き直した引き出しは、前の中身が消える前に次の中身が出る）。
    private var contents: Set<UUID> = []
    /// `onAppear` を走らせた回（まだ閉じていなければ）。
    private var shown: Int?
    /// 今が何回目に開いたものか。引き出しを閉じ終えた・閉じる途中で開き直したら進む。SwiftUI が中身を作り直しただけでは進まない。
    private var opening = 0

    /// 引き出しを閉じ終えた・閉じる途中で開き直した。この後に出る中身は、次に開いたもの。
    mutating func nextOpening() { opening += 1 }

    /// 中身が出た。
    mutating func appeared(_ id: UUID) -> Events {
        contents.insert(id)
        guard shown != opening else { return Events() }
        defer { shown = opening }
        return Events(hides: shown != nil, shows: true)
    }

    /// 中身が消えた。真なら、少し待っても出直さないかを ``settled()`` で確かめる。出ていない中身なら何もしない。
    mutating func disappeared(_ id: UUID) -> Bool {
        contents.remove(id) != nil && contents.isEmpty
    }

    /// 消えてから少し待った。出直していなければ、閉じた。
    mutating func settled() -> Events {
        guard shown != nil, contents.isEmpty else { return Events() }
        shown = nil
        return Events(hides: true)
    }
}

#if canImport(SwiftUI)
import SwiftUI

/// ``SduiPanelLife`` を、パネルを置いた所で持つ入れ物（重ねの中身は作り直されるので、中には持てない）。
@MainActor
final class SduiPanelLifeModel: ObservableObject {
    private var life = SduiPanelLife()
    /// 消えた中身が出直すのを待つ長さ（ミリ秒）。
    private static let settling = 50

    func nextOpening() { life.nextOpening() }

    func appeared(_ id: UUID, shows: @MainActor () -> Void, hides: @MainActor () -> Void) {
        let events = life.appeared(id)
        if events.hides { hides() }
        if events.shows { shows() }
    }

    func disappeared(_ id: UUID, hides: @escaping @MainActor () -> Void) {
        guard life.disappeared(id) else { return }
        // 画面ごと閉じても走らせるので、自分を持ち続ける。
        Task { @MainActor in
            try? await Task.sleep(for: .milliseconds(Self.settling))
            if self.life.settled().hides { hides() }
        }
    }
}

/// パネルの中身に掛け、開いた・閉じたときに 1 回ずつ [shows]・[hides] を呼ぶ。
///
/// [resumes] は中身が出るたびに呼ぶ（画面が隠れて止まったノードの `data` を、作り直しただけの中身でも続ける）。
struct SduiPanelEvents: ViewModifier {
    let resumes: @MainActor () -> Void
    let shows: @MainActor () -> Void
    let hides: @MainActor () -> Void
    @Environment(\.sduiPanelLife) private var life
    @State private var id = UUID()

    func body(content: Content) -> some View {
        content
            .onAppear {
                life?.appeared(id, shows: shows, hides: hides)
                resumes()
            }
            .onDisappear { life?.disappeared(id, hides: hides) }
    }
}

private struct PanelLifeKey: EnvironmentKey {
    static let defaultValue: SduiPanelLifeModel? = nil
}

extension EnvironmentValues {
    /// 中にいるパネルの出入り（`SduiPanelHost` が渡す）。
    var sduiPanelLife: SduiPanelLifeModel? {
        get { self[PanelLifeKey.self] }
        set { self[PanelLifeKey.self] = newValue }
    }
}
#endif
