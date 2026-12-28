@_spi(Renderer) import SduiNativeCore

/// 枠全体を押せるノード（`onTap`・`onLongPress` のある `column` など）の、読み上げでの形（仕様 13 節）。
///
/// SwiftUI は、まとめていない枠に付けた役割と押す操作を、中の要素の 1 つずつに配る。中に `button`・`toggle` があると、それを
/// 読み上げの操作で押しても、枠の `onTap` が代わりに走ってしまう。中に何があるかで形を分ける。
///
/// ノードの定義だけで決め、式の値には依らない（値で変わると、ビューの形が変わって子が作り直される）。SwiftUI の無い Linux でも
/// テストできるよう、ここは SwiftUI に触らない。
enum SduiPressReading: Equatable {
    /// 枠に役割と操作を付ける（子の無い部品・ラベルを書いた枠）。
    case frame
    /// 中が文字や絵だけの枠と、外側が 1 つの要素にまとめる枠（払える行など）。中の文字をつないだ 1 つのボタンにする（Compose の
    /// clickable と同じ）。
    /// 中の部品の操作は、SwiftUI が操作の一覧に載せる。
    case combined
    /// 中に自分で操作を持つ部品がある枠。文字と絵だけを、枠を押すボタンにする（中の部品の操作には触らない）。
    case pieces

    /// [labels] は `accessibilityLabel` を書いているか、[insideCombined] は外側が 1 つの要素にまとめるか。
    static func of(_ node: SduiNode, labels: Bool, insideCombined: Bool) -> SduiPressReading {
        guard containers.contains(node.type), !labels else { return .frame }
        // 選択中・見出しなどを書いた枠も、中の文字を先につなぐ（枠に役割を付けてからまとめると、文字が 1 つずつボタンになり、
        // まとめた要素が最初の文字しか読まない）。
        return insideCombined || inside(node).allSatisfy(isPlain) ? .combined : .pieces
    }

    /// 自分では操作を持たず、読む中身だけを持つ部品か（``pieces`` の枠の中で、枠を押すボタンになる）。
    /// 読み上げの指定を書いた枠（星の絵と文字に「評価 4.5」と付けた `row` など）は、中と合わせて 1 つの要素なので、枠のほうがなる。
    static func isPiece(_ node: SduiNode) -> Bool {
        if readable.contains(node.type) { return !ownsOperation(node) }
        return SduiAccessibilityContainer.definesAccessibility(props: node.propsBinding) && isPlain(node)
    }

    /// `column` などの、中にノードを並べる部品。
    private static let containers: Set<String> = ["column", "row", "stack"]
    private static let readable: Set<String> = ["text", "markdown", "html", "image", "icon", "progress", "qrCode", "barcode"]
    private static let quiet: Set<String> = ["firstFit", "spacer", "divider", "skeleton", "confetti", "marquee"]

    /// ノードと子孫のどれも操作を持たないか。知らない部品（アプリの部品）・入力・スクロールするものは、操作を持つとみなす。
    private static func isPlain(_ node: SduiNode) -> Bool {
        guard containers.contains(node.type) || readable.contains(node.type) || quiet.contains(node.type) else { return false }
        return !ownsOperation(node) && inside(node).allSatisfy(isPlain)
    }

    private static func ownsOperation(_ node: SduiNode) -> Bool {
        ["onTap", "onLongPress", "onLink"].contains { !(node.events[$0]?.isEmpty ?? true) }
            || !node.menu.isEmpty || node.swipeActions != nil
    }

    private static func inside(_ node: SduiNode) -> [SduiNode] { node.children + node.slots.values }
}

#if canImport(SwiftUI)
import SwiftUI

/// 外側の枠の `onTap`（``SduiPressReading/pieces`` の枠が、中の文字と絵に渡す）。
struct SduiPressPieceAction {
    let run: @MainActor () -> Void
}

private struct PressPieceKey: EnvironmentKey {
    static let defaultValue: SduiPressPieceAction? = nil
}

extension EnvironmentValues {
    var sduiPressPiece: SduiPressPieceAction? {
        get { self[PressPieceKey.self] }
        set { self[PressPieceKey.self] = newValue }
    }
}

/// 押せる枠の中の文字と絵を、枠を押すボタンとして読む（``SduiPressReading/pieces``）。`enabled` はノードの定義と祖先で決まり、
/// 画面を出している間に変わらない。
struct SduiPressPiece: ViewModifier {
    let enabled: Bool

    @ViewBuilder
    func body(content: Content) -> some View {
        if enabled {
            content.modifier(Pressed())
        } else {
            content
        }
    }

    private struct Pressed: ViewModifier {
        @Environment(\.sduiPressPiece) private var action

        @ViewBuilder
        func body(content: Content) -> some View {
            if let action {
                content.accessibilityAddTraits(.isButton).accessibilityAction { action.run() }
            } else {
                content
            }
        }
    }
}
#endif
