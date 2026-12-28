#if canImport(SwiftUI)
import Foundation
@_spi(Renderer) import SduiNativeCore
import SwiftUI

/// 画面のドキュメントをサーバから取得して描くエントリポイント（`docs/spec/screen-loading.md`）。
///
/// ```swift
/// SduiScreenView(request: ["screen": "home"], cache: diskCache, maxAge: 300, fallback: bundledHome)
///     .sduiDataFetcher(MyFetcher(api: apiClient))
/// ```
///
/// `request` を環境の fetcher（`sduiDataFetcher`）に渡して取得し、キャッシュ・フォールバックと合わせて
/// `SduiScreenLoader` が出すものを決めます。出すドキュメントがあれば `SduiView` で描き、無ければ
/// `sduiAsyncPlaceholder` の `loading` / `error` を描きます（無ければ `loading` は `ProgressView`、`error` は何も描かない）。
/// `error` に渡る `retry` を呼ぶと取得し直します。
/// 画面が出たら読み、隠れたら取得を止め、また出たら途中で止まった取得・失敗した取得をやり直します。
///
/// ドキュメントが差し替わる（キャッシュの後に新しいものが届いた など）と、中の `SduiView` を作り直します（`state` も初めから）。
/// 利用者が触った後の画面は替えず、次に開いたときに新しいものを出します。
/// `restorationID` か `savedState` を渡したときに、プロセスの作り直しの後に `state` を戻すのは、最初に出したドキュメント（多くはキャッシュ）だけです。
/// `request`・`componentLibrary` が変わったら読み込み役を作り直します（束は中身で比べる）。`cache`・`maxAge`・`fallback` だけを変えても
/// 作り直さないので、効かせるには `.id(...)` を変えてください。
/// 引っ張って更新はまだ付けていません。
public struct SduiScreenView: View {
    @StateObject private var identity = SduiScreenIdentity()
    private let request: JsonValue
    private let cache: (any SduiScreenCache)?
    private let maxAge: Double?
    private let fallback: JsonValue?
    private let componentLibrary: SduiComponentLibrary
    private let env: JsonValue
    private let restoration: SduiRestoration?

    /// - Parameters:
    ///   - request: fetcher に渡すリクエストで、キャッシュの鍵。
    ///   - cache: キャッシュ。`nil` なら読まず・書かない。
    ///   - maxAge: キャッシュを新しいとみなす秒数。`nil` なら、キャッシュを出しても必ず取得し直す。
    ///   - fallback: 取得に失敗し、キャッシュも無いときに出すドキュメント（アプリに同梱したもの）。
    ///   - componentLibrary: 画面をパースするときに使う部品の束（``SduiComponentLibrary``。仕様 1.6 節）。取得・キャッシュ・
    ///     フォールバックのどれにも使う。束の ``SduiComponentLibrary/issues`` は流さない（束を読んだアプリが流す）。
    ///   - env: 式の `env`（`SduiView` と同じ）。
    ///   - restorationID: `SduiView` の `restorationID`（プロセスの作り直しの後に `state` を戻す）。
    public init(
        request: JsonValue,
        cache: (any SduiScreenCache)? = nil,
        maxAge: Double? = nil,
        fallback: JsonValue? = nil,
        componentLibrary: SduiComponentLibrary = .empty,
        env: JsonValue = .object([:]),
        restorationID: String? = nil
    ) {
        self.request = request
        self.cache = cache
        self.maxAge = maxAge
        self.fallback = fallback
        self.componentLibrary = componentLibrary
        self.env = env
        self.restoration = restorationID.map(SduiRestoration.scene)
    }

    /// 保存と復元をアプリが受け持つ形（``SduiSavedState``）。ほかの引数は上と同じ。
    ///
    /// - Parameter savedState: 前に保存した `state` を渡し、今の `state` を受け取る入れ物。
    public init(
        request: JsonValue,
        cache: (any SduiScreenCache)? = nil,
        maxAge: Double? = nil,
        fallback: JsonValue? = nil,
        componentLibrary: SduiComponentLibrary = .empty,
        env: JsonValue = .object([:]),
        savedState: SduiSavedState
    ) {
        self.request = request
        self.cache = cache
        self.maxAge = maxAge
        self.fallback = fallback
        self.componentLibrary = componentLibrary
        self.env = env
        restoration = .app(savedState)
    }

    public var body: some View {
        // リクエストか束が変わったら、読み込み役ごと作り直す（Compose と同じ。前の取得は onDisappear で止まる）。
        SduiLoadedScreen(
            request: request, cache: cache, maxAge: maxAge, fallback: fallback, componentLibrary: componentLibrary,
            env: env, restoration: restoration
        )
        .id(identity.revision(request: request, componentLibrary: componentLibrary))
    }
}

/// リクエストと部品の束が前と同じかを見て、変わるたびに進む番号を出す。
///
/// 番号は渡された値だけで決まるので、描画の中で呼んでよい（`@Published` を持たず、描き直しを起こさない）。
/// 文字列は合成の違い（NFC と NFD）も区別する（`JsonValue` の `==` は区別しない）。
@MainActor
final class SduiScreenIdentity: ObservableObject {
    private var last: (request: JsonValue, library: SduiComponentLibrary)?
    private var current = 0

    func revision(request: JsonValue, componentLibrary: SduiComponentLibrary) -> Int {
        if let last, last.request.strictlyEquals(request), last.library.strictlyEquals(componentLibrary) { return current }
        if last != nil { current += 1 }
        last = (request, componentLibrary)
        return current
    }
}

/// 1 つのリクエストの画面。
private struct SduiLoadedScreen: View {
    @StateObject private var model: SduiScreenViewModel
    private let env: JsonValue
    private let restoration: SduiRestoration?

    @Environment(\.sduiDataFetcher) private var fetcher
    @Environment(\.sduiIssueReporter) private var report
    @Environment(\.sduiAsyncPlaceholder) private var asyncPlaceholder
    @Environment(\.sduiScreenTouch) private var outerTouch

    init(
        request: JsonValue, cache: (any SduiScreenCache)?, maxAge: Double?, fallback: JsonValue?,
        componentLibrary: SduiComponentLibrary, env: JsonValue, restoration: SduiRestoration?
    ) {
        _model = StateObject(wrappedValue: SduiScreenViewModel(
            request: request, cache: cache, maxAge: maxAge, fallback: fallback, componentLibrary: componentLibrary
        ))
        self.env = env
        self.restoration = restoration
    }

    var body: some View {
        // 次の取得・報告が、今の環境のものを使うようにする（描き直しの合図ではないので、描画中に書いてよい）。
        let _ = model.services.update(fetcher: fetcher, strings: SduiStrings(), report: report)
        let snapshot = model.snapshot
        // 1 つの入れ物に onAppear / onDisappear を付ける（Group だと中身が替わるたびに子ごとに呼ばれ、stop() が後から来うる）。
        ZStack {
            switch snapshot.asyncPhase {
            case .content:
                if let document = snapshot.document {
                    SduiView(document: document, env: env, restoration: restoration)
                        .id(snapshot.documentRevision)
                        .environment(\.sduiScreenTouch, SduiScreenTouch(loaders: (outerTouch?.loaders ?? []) + [model.loader]))
                        #if canImport(UIKit)
                        .background(SduiFingerProbe(down: model.loader.fingerDown).ignoresSafeArea())
                        #endif
                }
            case .loading:
                if let asyncPlaceholder {
                    asyncPlaceholder(.loading, model.retry)
                } else {
                    ProgressView()
                }
            case .error:
                if let asyncPlaceholder {
                    asyncPlaceholder(.error, model.retry)
                }
            }
        }
        .modifier(SduiShownLifecycle(waitsForRow: false, appear: { model.loader.start() }, disappear: { model.loader.stop() }))
    }
}

/// 利用者が画面を触ったことを、その画面の読み込み役に伝える。``SduiScreenView`` を入れ子にした画面では外側の読み込み役にも伝える
/// （外側を作り直すと、内側の入力も消えるため）。
struct SduiScreenTouch: Equatable, Sendable {
    let loaders: [SduiScreenLoader]

    @MainActor
    func touched() {
        for loader in loaders { loader.touched() }
    }

    static func == (a: SduiScreenTouch, b: SduiScreenTouch) -> Bool {
        a.loaders.elementsEqual(b.loaders) { $0 === $1 }
    }
}

private struct ScreenTouchKey: EnvironmentKey {
    static let defaultValue: SduiScreenTouch? = nil
}

extension EnvironmentValues {
    /// 画面の中の ``SduiView`` が、利用者が触ったことを伝える先（``SduiScreenView`` の外なら `nil`）。
    var sduiScreenTouch: SduiScreenTouch? {
        get { self[ScreenTouchKey.self] }
        set { self[ScreenTouchKey.self] = newValue }
    }
}

#if canImport(UIKit)
/// 自分の枠の中に指が触れたら知らせる、見えないビュー。窓に付けた認識で見るだけで、何も受け取らない（押す・流すはそのまま届く）。
private struct SduiFingerProbe: UIViewRepresentable {
    let down: @MainActor () -> Void

    func makeUIView(context: Context) -> Probe { Probe() }

    func updateUIView(_ view: Probe, context: Context) { view.down = down }

    final class Probe: UIView, UIGestureRecognizerDelegate {
        var down: (@MainActor () -> Void)?
        private lazy var watcher: UIGestureRecognizer = {
            let watcher = UITapGestureRecognizer()
            watcher.delegate = self
            return watcher
        }()

        override func willMove(toWindow newWindow: UIWindow?) {
            super.willMove(toWindow: newWindow)
            watcher.view?.removeGestureRecognizer(watcher)
            newWindow?.addGestureRecognizer(watcher)
        }

        func gestureRecognizer(_ gesture: UIGestureRecognizer, shouldReceive touch: UITouch) -> Bool {
            // 上に出たシートなど、ほかの画面への指は数えない。
            let mine = touch.view.map { view in owner.map(view.isDescendant(of:)) ?? true } ?? true
            if mine, bounds.contains(touch.location(in: self)) { down?() }
            return false
        }

        /// この画面を描いている view controller のビュー。
        private var owner: UIView? {
            var responder: UIResponder? = next
            while let current = responder {
                if let controller = current as? UIViewController { return controller.viewIfLoaded }
                responder = current.next
            }
            return nil
        }
    }
}
#endif

/// `SduiScreenView` の読み込み役と、その状態を SwiftUI に渡す箱。
@MainActor
final class SduiScreenViewModel: ObservableObject {
    let services: SduiCurrentServices
    let loader: SduiScreenLoader
    @Published private(set) var snapshot: SduiScreenLoader.Snapshot
    private var observation: Task<Void, Never>?

    init(
        request: JsonValue,
        cache: (any SduiScreenCache)?,
        maxAge: Double?,
        fallback: JsonValue?,
        componentLibrary: SduiComponentLibrary = .empty
    ) {
        let services = SduiCurrentServices()
        self.services = services
        loader = SduiScreenLoader(
            request: request,
            currentFetcher: { services.fetcher },
            cache: cache,
            maxAge: maxAge,
            fallback: fallback,
            // フォールバックの問題は作るとき（描画の中）に見つかるので、描画の外で流す。
            report: services.forwardingReport,
            componentLibrary: componentLibrary
        )
        snapshot = loader.snapshot
        let stream = loader.snapshots()
        observation = Task { [weak self] in
            for await next in stream {
                guard let self else { return }
                self.snapshot = next
            }
        }
    }

    /// プレースホルダの「もう一度」。取得し直す。
    func retry() {
        loader.refresh()
    }

    deinit {
        observation?.cancel()
    }
}
#endif
