#if canImport(SwiftUI)
import Foundation
import SwiftUI
import XCTest
@_spi(Renderer) @testable import SduiNative
@_spi(Renderer) import SduiNativeCore

/// `SduiScreenView` の箱が、環境の fetcher で取得し、読み込み役の状態を出すこと。
/// 状態の移り変わりはコアのテスト（`ScreenLoaderTests`）で確かめるので、ここではつなぎ方を見る。
/// ImageRenderer では onAppear が走らないので、箱の `loader` を直に動かす。
@MainActor
final class SduiScreenViewTests: XCTestCase {
    private struct DocumentFetcher: SduiDataFetcher {
        func fetch(_ request: JsonValue) async throws -> JsonValue {
            ["body": ["type": "text", "props": ["text": "取得 か\u{3099} ❤️"]]]
        }
    }

    func testModelFetchesWithTheCurrentFetcher() async {
        let model = SduiScreenViewModel(request: ["screen": "ホーム"], cache: nil, maxAge: nil, fallback: nil)
        model.services.update(fetcher: DocumentFetcher(), strings: SduiStrings(), report: nil)
        XCTAssertEqual(model.snapshot.phase, .idle)
        model.loader.start()
        await waitUntil("ready") { model.snapshot.phase == .ready }
        XCTAssertEqual(model.snapshot.source, .network)
        XCTAssertEqual(model.snapshot.document?.body.props["text"]?.stringValue, "取得 か\u{3099} ❤️")
        XCTAssertEqual(model.snapshot.documentRevision, 1)
        model.loader.stop()
    }

    /// 失敗の後に `retry` を呼ぶと取得し直し、成功したら画面を出す。
    func testRetryFetchesAgain() async {
        final class Calls: @unchecked Sendable {
            private let lock = NSLock()
            private var count = 0
            func next() -> Int { lock.withLock { count += 1; return count } }
        }
        struct Fetcher: SduiDataFetcher {
            let calls: Calls
            func fetch(_ request: JsonValue) async throws -> JsonValue {
                if calls.next() == 1 { throw SduiError("offline") }
                return ["body": ["type": "text", "props": ["text": "❤️"]]]
            }
        }
        let model = SduiScreenViewModel(request: "home", cache: nil, maxAge: nil, fallback: nil)
        model.services.update(fetcher: Fetcher(calls: Calls()), strings: SduiStrings(), report: nil)
        model.loader.start()
        await waitUntil("failed") { model.snapshot.phase == .failed }
        model.retry()
        await waitUntil("ready") { model.snapshot.phase == .ready }
        model.loader.stop()
    }

    /// キャッシュの画面を触った（押した・入力した）後に、取得し直した違う画面が届いても替えない（仕様 3 節の `touched`）。
    /// 触っていなければ替える（画面が出たときの `onAppear` は、触ったことにしない）。
    func testATouchedScreenIsNotReplacedByTheRevalidation() async throws {
        let old: JsonValue = [
            "state": ["name": ""],
            "body": ["type": "button", "onTap": ["type": "setState", "path": "name", "value": "押した"], "onAppear": ["type": "setState", "path": "name", "value": "出た"]],
        ]
        struct Fetcher: SduiDataFetcher {
            let release: AsyncStream<Void>
            func fetch(_ request: JsonValue) async throws -> JsonValue {
                for await _ in release { break }
                return try await DocumentFetcher().fetch(request)
            }
        }
        for touch in ["onAppear", "onTap", "input"] {
            let cache = SduiMemoryScreenCache()
            await cache.write("home", document: old)
            let (release, reply) = AsyncStream<Void>.makeStream()
            let view = SduiScreenViewModel(request: "home", cache: cache, maxAge: nil, fallback: nil)
            view.services.update(fetcher: Fetcher(release: release), strings: SduiStrings(), report: nil)
            view.loader.start()
            await waitUntil("cache") { view.snapshot.source == .cache }
            let document = try XCTUnwrap(view.snapshot.document)
            let screen = SduiScreenModel(document: document, env: .object([:]))
            screen.screenTouch = SduiScreenTouch(loaders: [view.loader])
            let runner = SduiActionRunner(store: screen.store)
            if touch == "input" {
                XCTAssertTrue(screen.commitInput(
                    "山田か\u{3099}", to: JsonPath(["state", "name"]), onChange: nil, at: "body", gateKey: "body#onChange",
                    propsLocation: "body.props", locals: [:], runner: runner, report: nil
                ))
            } else {
                screen.events.trigger(try XCTUnwrap(document.body.events[touch]), at: "body.\(touch)", gateKey: "body#\(touch)", locals: [:], runner: runner)
            }
            reply.yield()
            await waitUntil("the fetch") { !view.snapshot.refreshing }
            XCTAssertEqual(view.snapshot.source, touch == "onAppear" ? .network : .cache, touch)
            XCTAssertEqual(view.snapshot.documentRevision, touch == "onAppear" ? 2 : 1, touch)
            view.loader.stop()
        }
    }

    /// 描いた画面で、部品の中から触ったこと（列の無いイベント・入れ子の `SduiScreenView` の中・保存した `state` を戻した）が、
    /// 外側の画面の読み込み役まで伝わること。触らなければ、取得し直した画面に替わる。
    func testTouchesReachTheLoaderOfTheHostedScreen() async throws {
        #if os(macOS)
        @MainActor final class Seen {
            var nodes: [String: SduiCustomNode] = [:]
        }
        struct Fetcher: SduiDataFetcher {
            let release: AsyncStream<Void>
            func fetch(_ request: JsonValue) async throws -> JsonValue {
                if request == "inner" { return ["body": ["type": "innerOwn"]] }
                for await _ in release { break }
                return ["body": ["type": "fresh"]]
            }
        }
        let old: JsonValue = ["state": ["name": ""], "body": ["type": "column", "children": [["type": "own"], ["type": "inner"]]]]
        let restored = SduiStateSnapshot.encode(initial: ["name": ""], state: ["name": "山田か\u{3099}"], report: nil)
        for way in ["", "own", "innerOwn", "restored"] {
            let cache = SduiMemoryScreenCache()
            await cache.write("home", document: old)
            let (release, reply) = AsyncStream<Void>.makeStream()
            let seen = Seen()
            var components = SduiComponents()
            for name in ["own", "innerOwn", "fresh"] {
                components.register(name) { node in
                    seen.nodes[name] = node
                    return AnyView(Color.clear.frame(width: 1, height: 1))
                }
            }
            components.register("inner") { _ in AnyView(SduiScreenView(request: "inner")) }
            let view = SduiScreenView(
                request: "home", cache: cache, savedState: SduiSavedState(way == "restored" ? restored : nil)
            )
            .sduiComponents(components).sduiDataFetcher(Fetcher(release: release))
            let window = openWindow(NSHostingView(rootView: AnyView(view)))
            defer { window.close() }
            await waitUntil("\(way): the cached screen") { seen.nodes["own"] != nil && seen.nodes["innerOwn"] != nil }
            seen.nodes[way]?.fire("onChange")
            reply.yield()
            if way.isEmpty {
                await waitUntil("the fetched screen") { seen.nodes["fresh"] != nil }
            } else {
                var written = false
                for _ in 0..<500 where !written {
                    written = await cache.read("home")?.document != old
                    if !written { try await Task.sleep(for: .milliseconds(10)) }
                }
                XCTAssertTrue(written, "\(way): the fetched screen was not cached")
                try await Task.sleep(for: .milliseconds(100))
                XCTAssertNil(seen.nodes["fresh"], way)
            }
        }
        #endif
    }

    /// リクエストか束が変わったときだけ番号が進む（進むと読み込み役を作り直す）。
    func testIdentityAdvancesOnlyWhenTheRequestOrLibraryChanges() throws {
        let library = try SduiComponentLibrary.parse(#"{ "version": 1, "components": { "a": { "body": { "type": "divider" } } } }"#)
        let identity = SduiScreenIdentity()
        XCTAssertEqual(identity.revision(request: ["q": "が"], componentLibrary: .empty), 0)
        XCTAssertEqual(identity.revision(request: ["q": "が"], componentLibrary: .empty), 0)
        XCTAssertEqual(identity.revision(request: ["q": "か\u{3099}"], componentLibrary: .empty), 1)
        XCTAssertEqual(identity.revision(request: ["q": "か\u{3099}"], componentLibrary: library), 2)
        XCTAssertEqual(identity.revision(request: ["q": "か\u{3099}"], componentLibrary: library), 2)
        // 束の中の合成の違い（NFC と NFD）だけでも作り直す。
        let nfc = try SduiComponentLibrary.parse(#"{ "version": 1, "components": { "a": { "args": { "t": "が" }, "body": { "type": "divider" } } } }"#)
        let nfd = try SduiComponentLibrary.parse(#"{ "version": 1, "components": { "a": { "args": { "t": "か\u3099" }, "body": { "type": "divider" } } } }"#)
        XCTAssertEqual(identity.revision(request: ["q": "か\u{3099}"], componentLibrary: nfc), 3)
        XCTAssertEqual(identity.revision(request: ["q": "か\u{3099}"], componentLibrary: nfd), 4)
    }

    func testModelWithoutFetcherShowsFallback() async {
        let issues = IssueKeys()
        let model = SduiScreenViewModel(
            request: "home", cache: nil, maxAge: nil, fallback: ["body": ["type": "text", "props": ["text": "同梱"]]]
        )
        model.services.update(fetcher: nil, strings: SduiStrings(), report: { issues.append($0.key) })
        model.loader.start()
        await waitUntil("fallback") { model.snapshot.source == .fallback }
        XCTAssertEqual(model.snapshot.error, SduiError("no fetcher"))
        await waitUntil("reported") { issues.values == ["screenLoadFailed@screen"] }
        model.loader.stop()
    }

    /// 渡した部品の束を、取得した画面のパースに使う（束の部品が展開される）。
    func testModelParsesWithTheComponentLibrary() async throws {
        let library = try SduiComponentLibrary.parse(#"""
        { "version": 1, "components": { "greeting": {
          "args": { "name": "名無し" },
          "body": { "type": "text", "props": { "text": "${args.name} か\u3099 ❤️" } } } } }
        """#)
        XCTAssertEqual(library.issues, [])
        struct Fetcher: SduiDataFetcher {
            func fetch(_ request: JsonValue) async throws -> JsonValue {
                ["body": ["type": "@component/greeting", "args": ["name": "ゆき"]]]
            }
        }
        let model = SduiScreenViewModel(request: "home", cache: nil, maxAge: nil, fallback: nil, componentLibrary: library)
        model.services.update(fetcher: Fetcher(), strings: SduiStrings(), report: nil)
        model.loader.start()
        await waitUntil("ready") { model.snapshot.phase == .ready }
        let document = try XCTUnwrap(model.snapshot.document)
        XCTAssertEqual(document.issues, [])
        XCTAssertEqual(document.body.type, "text")
        model.loader.stop()
    }

    /// 言語を切り替えたら（アプリは `.id(locale)` で箱を作り直す）、その言語のリクエストで取り直す。
    /// キャッシュの鍵もリクエストなので、前の言語の版を出さない。戻したときは前の言語の版を出す。
    func testSwitchingTheLocaleFetchesThatLanguage() async throws {
        final class Seen: @unchecked Sendable {
            private let lock = NSLock()
            private var tags: [String?] = []
            var values: [String?] { lock.withLock { tags } }
            func append(_ tag: String?) { lock.withLock { tags.append(tag) } }
        }
        struct Fetcher: SduiDataFetcher {
            let seen: Seen
            func fetch(_ request: JsonValue) async throws -> JsonValue {
                let locale = request["locale"]?.stringValue
                seen.append(locale)
                let text: JsonValue = locale == "en" ? "Cart ❤️" : "カート か\u{3099} ❤️"
                return ["body": ["type": "text", "props": ["text": text]]]
            }
        }
        let seen = Seen()
        let cache = SduiMemoryScreenCache()
        func load(_ tag: String) async throws -> String? {
            let locale = try XCTUnwrap(SduiLocale(tag: tag))
            let model = SduiScreenViewModel(
                request: ["screen": "cart", "locale": .string(locale.language)], cache: cache, maxAge: nil, fallback: nil
            )
            model.services.update(fetcher: Fetcher(seen: seen), strings: SduiStrings(), report: nil)
            model.loader.start()
            await waitUntil("ready \(tag)") { model.snapshot.phase == .ready }
            defer { model.loader.stop() }
            return model.snapshot.document?.body.props["text"]?.stringValue
        }
        let japanese = try await load("ja_JP")
        XCTAssertEqual(japanese, "カート か\u{3099} ❤️")
        let english = try await load("en-us")
        XCTAssertEqual(english, "Cart ❤️")
        XCTAssertEqual(Array(seen.values.prefix(2)), ["ja", "en"])
        let back = try await load("ja-JP")
        XCTAssertEqual(back, "カート か\u{3099} ❤️")
    }

    /// 出すものがあれば中身を描き、無ければプレースホルダを描く（どちらも落ちずに絵ができる）。
    func testRendersWithoutDocument() {
        let renderer = ImageRenderer(content: SduiScreenView(request: "home").frame(width: 10, height: 10))
        XCTAssertNotNil(renderer.cgImage)
    }

    /// 報告の `code@location` を集める（報告先はどのスレッドからも呼ばれうる）。
    private final class IssueKeys: @unchecked Sendable {
        private let lock = NSLock()
        private var keys: [String] = []
        var values: [String] { lock.withLock { keys } }
        func append(_ key: String) { lock.withLock { keys.append(key) } }
    }

    private func waitUntil(_ label: String, _ condition: @MainActor () -> Bool) async {
        let deadline = Date().addingTimeInterval(5)
        while !condition() {
            if Date() > deadline {
                XCTFail("timed out waiting for \(label)")
                return
            }
            try? await Task.sleep(nanoseconds: 1_000_000)
        }
    }
}
#endif
