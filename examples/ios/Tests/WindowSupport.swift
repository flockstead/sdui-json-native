import SduiNative
import SwiftUI
import UIKit
import XCTest

/// 窓に描いて待つ・探すテストが一緒に使うもの。Objective-C には出さない（同じ名前の引数違いを持つテストのクラスと、セレクタが重なるため）。
@MainActor @nonobjc
extension XCTestCase {
    /// [value] が `nil` でなくなるまで（[seconds] 秒まで）待つ。
    static func waitFor<T>(seconds: TimeInterval, _ value: () -> T?) -> T? {
        let deadline = Date().addingTimeInterval(seconds)
        while Date() < deadline {
            if let found = value() { return found }
            wait(seconds: 0.05)
        }
        return value()
    }

    /// [condition] が真になるまで（[seconds] 秒まで）待つ。真になったか。
    @discardableResult
    static func waitUntil(seconds: TimeInterval, _ condition: () -> Bool) -> Bool {
        waitFor(seconds: seconds) { condition() ? true : nil } ?? false
    }

    static func wait(seconds: TimeInterval) {
        RunLoop.main.run(until: Date().addingTimeInterval(seconds))
    }

    /// 窓を出す場面。無ければテストを落とす。
    static func windowScene() throws -> UIWindowScene {
        guard let scene = UIApplication.shared.connectedScenes.compactMap({ $0 as? UIWindowScene }).first else {
            throw TestSetupError("窓の場面が無い（テストはアプリの中で回す）")
        }
        return scene
    }

    /// 支援の機能が動いていることにして、読み上げの木を作らせる。テストが終わったら元に戻す（あとで回るテストに残さない）。
    func turnOnAccessibility() throws {
        let original = try AccessibilitySwitch.isEnabled()
        try AccessibilitySwitch.setEnabled(true)
        addTeardownBlock { @MainActor in try AccessibilitySwitch.setEnabled(original) }
    }

    /// [view] を新しい窓に描いて [read] で読む。
    func render(view: some View, read: (UIWindow) throws -> Void) throws {
        let scene = try Self.windowScene()
        let window = UIWindow(windowScene: scene)
        window.rootViewController = UIHostingController(rootView: view)
        window.makeKeyAndVisible()
        defer {
            window.endEditing(true)
            window.isHidden = true
            window.rootViewController = nil
        }
        try read(window)
    }

    /// 読み上げのラベルが [label] の要素が出るまで待つ。
    @discardableResult
    func waitForElement(_ label: String, in window: UIWindow) throws -> NSObject {
        try XCTUnwrap(Self.waitFor(seconds: 20) { Self.labeledElement(in: window) { $0 == label } }, "「\(label)」が出ない")
    }

    /// 窓の中（モーダルで出した画面も含む）で、読み上げのラベルが [matches] に合う最初の要素。
    static func labeledElement(in window: UIWindow, where matches: (String) -> Bool) -> NSObject? {
        AccessibilityTree.first(in: window) { element in
            // 画面から外れた View は、木に残っていても押せない。
            guard let label = element.accessibilityLabel, matches(label) else { return false }
            return (element as? UIView).map { $0.window != nil } ?? true
        }
    }

    /// [view] とその中で、[match] に合う最初のもの。
    static func first(in view: UIView, where match: (UIView) -> Bool) -> UIView? {
        if match(view) { return view }
        for child in view.subviews {
            if let hit = first(in: child, where: match) { return hit }
        }
        return nil
    }

    /// 重ねた画面（シート・全画面の重ね）のうち、最初に見つかったもの。
    static func presented(_ controller: UIViewController?) -> UIViewController? {
        guard let controller else { return nil }
        return controller.presentedViewController ?? controller.children.lazy.compactMap { presented($0) }.first
    }

    /// いちばん上に重ねた画面。
    static func top(_ controller: UIViewController) -> UIViewController {
        if let presented = controller.presentedViewController { return top(presented) }
        for child in controller.children {
            let found = top(child)
            if found !== child, found.presentingViewController != nil { return found }
        }
        return controller
    }
}

/// `track` の名前を届いた順に残す。
@MainActor
final class TrackRecorder: SduiActionHandler {
    private(set) var names: [String] = []

    func handle(_ action: SduiAction) async -> SduiActionResult {
        guard case let .track(name, _) = action, let text = name.stringValue else { return .notHandled }
        names.append(text)
        return .handled()
    }
}
