#if canImport(SwiftUI)
import Foundation
@_spi(Renderer) import SduiNativeCore
import SwiftUI

/// 画面の `state` の保存と復元を、アプリが受け持つときの入れ物（仕様 2.1 節）。
///
/// UIKit のアプリに `UIHostingController` で載せた画面で使う。SwiftUI のアプリでは `restorationID` を渡すだけでよい。
///
/// ```swift
/// // 画面を作るとき：前のシーンが保存した文字列（無ければ nil）を渡す。
/// let savedState = SduiSavedState(scene.session.stateRestorationActivity?.userInfo?["campaign"] as? String)
/// let controller = UIHostingController(rootView: SduiView(document: document, savedState: savedState))
///
/// // UIWindowSceneDelegate の stateRestorationActivity(for:)：今の文字列を入れて返す。
/// activity.addUserInfoEntries(from: ["campaign": savedState.text ?? ""])
/// ```
///
/// - 画面の履歴の項目ごとに 1 つ作り、同じ画面を出している間は同じものを渡す。別のものに替えるとき・`SduiScreenView` の `request` を変えるときは、新しい入れ物を渡して `.id(...)` も変える。
/// - 渡した文字列は、最初に出した画面が 1 回だけ使う。同じ入れ物でドキュメントを差し替えた画面・開き直した画面は、初めの値から始まる。
/// - サーバが画面を変えた（文書の初めの `state` が違う）とき・読めないときは、初めの値から始まる（読めないときは `invalidState` を報告する）。
@MainActor
public final class SduiSavedState {
    /// 渡された文字列か、隠れたときに残した文字列。
    private var kept: String?
    /// まだ戻していない文字列。
    private var pending: String?
    /// 今この入れ物を使っている画面。
    private weak var model: SduiScreenModel?
    private var report: SduiIssueReporter?

    /// - Parameter text: 前に保存した ``text``。`nil` か空の文字列なら戻さない。
    public init(_ text: String? = nil) {
        kept = text.flatMap { $0.isEmpty ? nil : $0 }
        pending = kept
    }

    /// 保存する文字列。読んだときの `state` から作る（上に画面を積んで隠れている間の変化も入る）。画面を出す前は、渡した文字列のまま。
    /// 空の文字列を渡したとき・大きすぎて保存できないとき（`invalidState` を報告する）は `nil`。中身の形は決めごとにしない。
    public var text: String? {
        guard let model else { return kept }
        let state = model.settledState
        return SduiStateSnapshot.encode(initial: model.document.state, state: state, report: report)
    }

    /// 出た画面のモデルに、保存した `state` を戻し（1 回だけ）、これからの保存をこの画面のものにする。
    func attach(_ model: SduiScreenModel, report: SduiIssueReporter?) {
        if !model.restoreChecked {
            model.restore(from: pending, report: report)
            pending = nil
        }
        self.model = model
        self.report = report
    }

    /// 隠れた画面の今の文字列を残す（モデルが捨てられた後も読めるように）。別の画面が使い始めていれば何もしない。
    func keep(_ model: SduiScreenModel) {
        guard self.model === model else { return }
        kept = text
    }
}

/// `state` の保存先。
enum SduiRestoration: Equatable {
    /// SwiftUI のシーンの保存先（`SceneStorage`）。値はシーンの中で一意な ID。
    case scene(String)
    /// アプリが保存する。
    case app(SduiSavedState)

    static func == (a: SduiRestoration, b: SduiRestoration) -> Bool {
        switch (a, b) {
        case let (.scene(a), .scene(b)): return a == b
        case let (.app(a), .app(b)): return a === b
        default: return false
        }
    }
}

/// `savedState` のある画面の `state` を、アプリの入れ物（``SduiSavedState``）から戻してつなぐ。戻すまでは中身を出さない。
struct SduiAppRestorationHost<Content: View>: View {
    @ObservedObject var model: SduiScreenModel
    let saved: SduiSavedState
    let report: SduiIssueReporter?
    @ViewBuilder let content: () -> Content

    var body: some View {
        if model.restoreChecked {
            content()
                .onAppear { saved.attach(model, report: report) }
                .onDisappear { saved.keep(model) }
        } else {
            Color.clear.onAppear { saved.attach(model, report: report) }
        }
    }
}

/// `restorationID` のある画面の `state` を `SceneStorage` に保存して戻す（仕様 2.1 節）。保存先をここに閉じ込め、
/// 書いても `SduiView` の本体を描き直さない。戻すまでは中身を出さない。
struct SduiRestorationHost<Content: View>: View {
    @ObservedObject var model: SduiScreenModel
    let report: SduiIssueReporter?
    let content: () -> Content
    /// 保存した state（`<プロセスの印>\n<SduiStateSnapshot.encode の文字列>`）。
    @SceneStorage private var saved: String

    init(model: SduiScreenModel, id: String, report: SduiIssueReporter?, @ViewBuilder content: @escaping () -> Content) {
        self.model = model
        self.report = report
        self.content = content
        _saved = SceneStorage(wrappedValue: "", Self.storagePrefix + id)
    }

    /// 保存先の鍵の頭（アプリの SceneStorage の鍵とぶつけない）。
    static var storagePrefix: String { "io.github.flockstead.sdui.state." }
    /// このプロセスの印。保存したときと違えば、プロセスが作り直されたとみなして戻す。
    static var processToken: String { SduiProcessToken.value }

    var body: some View {
        if model.restoreChecked {
            content()
                .onAppear(perform: save)
                .onDisappear(perform: save)
                .onChange(of: model.revision) { _ in save() }
                // state だけが変わったときは revision が進まない（仕様 2.2 節）。合図の購読は包みに分ける（この body を描き直さない）。
                .modifier(SduiStateSaver(ticker: model.anyStateTicker, save: save))
                // 途中の値を外して保存していた列が終わったら、最後の値を保存する。
                .modifier(SduiStateSaver(ticker: model.events.chainTicker, save: save))
                .modifier(SduiSceneSaver(save: save))
        } else {
            Color.clear.onAppear {
                model.restore(from: Self.restorable(saved, token: Self.processToken), report: report)
            }
        }
    }

    /// 今の state を保存する。同じ文字列なら書かない。大きすぎて保存できなければ、保存した値も消す。
    private func save() {
        let state = model.settledState
        let text = SduiStateSnapshot.encode(initial: model.document.state, state: state, report: report)
        let next = text.map { Self.processToken + "\n" + $0 } ?? ""
        if next != saved { saved = next }
    }

    /// 保存した値のうち、戻してよいもの（`token` と違うプロセスで保存したもの）の JSON。同じプロセスで保存したもの・
    /// 形の違うものは戻さない。
    static func restorable(_ saved: String, token: String) -> String? {
        guard let newline = saved.firstIndex(of: "\n") else { return nil }
        guard saved[..<newline] != token[...] else { return nil }
        return String(saved[saved.index(after: newline)...])
    }
}

/// `state` のどこかが変わったら保存する（`SduiRestorationHost`）。`ViewModifier` の `content` は描き直さないので、
/// 合図が進んでも中の画面は描き直さない。
struct SduiStateSaver: ViewModifier {
    @ObservedObject var ticker: SduiRedrawTicker
    let save: () -> Void

    func body(content: Content) -> some View {
        content.onChange(of: ticker.tick) { _ in save() }
    }
}

/// アプリが裏に回るときに保存する（`SduiRestorationHost`）。実行中の列が次のアクションへ進むと、`state` が変わらなくても
/// 保存する値（途中の値を外したもの）が変わるため。
struct SduiSceneSaver: ViewModifier {
    @Environment(\.scenePhase) private var phase
    let save: () -> Void

    func body(content: Content) -> some View {
        content.onChange(of: phase) { next in
            if next != .active { save() }
        }
    }
}

/// プロセスごとの印（起動のたびに変わる）。
private enum SduiProcessToken {
    static let value = UUID().uuidString
}
#endif
