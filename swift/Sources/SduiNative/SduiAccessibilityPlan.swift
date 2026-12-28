@_spi(Renderer) import SduiNativeCore

/// 読み上げの指定を SwiftUI のどのモディファイアに置き換えるか。
///
/// `SduiAccessibilityModifier` の分岐をここに出し、SwiftUI の無い Linux でもテストできるようにする。
/// 受け取るのは `SduiAccessibility.applied(toType:)` の結果（どれを使うかはコアが決める）。
struct SduiAccessibilityPlan: Equatable {
    /// 要素のまとめ方。
    enum Element: Equatable {
        /// 何も掛けない。
        case unchanged
        /// 読み上げから外す（ほかは掛けない）。
        case hidden
        /// 要素をまとめ直さない。ラベルがあれば差し替える（`button` の押す操作を残す）。
        case keep(label: String?)
        /// 子孫を読まず、このラベルの 1 つの要素にする。
        case replace(label: String)
        /// 子孫の読み上げを合わせて 1 つの要素にする（見出し・選択中だけのとき）。
        case combine
    }

    var element: Element
    /// 読み上げのヒント（`hidden`・`unchanged` では `nil`）。
    var hint: String?
    /// 見出しの役割を足す。
    var isHeader: Bool
    /// 選択中の印を足す。
    var isSelected: Bool
    /// 画像の役割を足す（ラベルでまとめ直すと消えるので、`image` に付け直す）。
    var isImage: Bool

    init(element: Element, hint: String? = nil, isHeader: Bool = false, isSelected: Bool = false, isImage: Bool = false) {
        self.element = element
        self.hint = hint
        self.isHeader = isHeader
        self.isSelected = isSelected
        self.isImage = isImage
    }

    /// - Parameters:
    ///   - isButton: `button`・`progress` のノード（元から 1 つの要素なので、まとめ直さない）。
    ///   - isImage: `image` のノード。
    ///   - isInput: ラベルを欄の名前として読む入力のノード（まとめ直さず、ここではラベルを掛けない）。
    ///   - keepsElement: 選択中・見出しの値が変わりうる、押せるノード。値が無い間も同じまとめ方にする（まとめ方が変わると中身が
    ///     作り直され、選んだときの色や枠の動きが切れる。押せる枠は元から全体を 1 つのボタンとして読むので、読み方は変わらない。
    ///     中に押せるもの・入力のある枠は、まとめると中の要素が読めなくなるので渡さない。``hasOperableDescendant(_:)``）。
    init(_ accessibility: SduiAccessibility, isButton: Bool, isImage: Bool, isInput: Bool = false, keepsElement: Bool = false) {
        if accessibility.hidden == true {
            self.init(element: .hidden)
            return
        }
        // 入力のラベルは欄の名前。値・操作を残すよう、欄の側が読み上げに足す（`SduiNodeView.inputName`）。
        if isInput || (accessibility.isEmpty && !keepsElement) {
            self.init(element: .unchanged)
            return
        }
        let element: Element
        if isButton {
            element = .keep(label: accessibility.label)
        } else if let label = accessibility.label {
            element = .replace(label: label)
        } else {
            element = .combine
        }
        self.init(
            element: element,
            hint: accessibility.hint,
            isHeader: accessibility.heading == true,
            isSelected: accessibility.selected == true,
            isImage: isImage && accessibility.label != nil
        )
    }
}

extension SduiAccessibilityPlan {
    /// [node] の子孫に、読み上げで別の要素として操作するもの（押せるノード・メニュー・入力・アプリの部品・リンクのある文字）がありうるか。
    /// ノードの定義だけで決める。
    static func hasOperableDescendant(_ node: SduiNode) -> Bool {
        (node.children + Array(node.slots.values)).contains { child in
            !Self.passiveTypes.contains(child.type) || !child.events.keys.allSatisfy(Self.passiveEvents.contains)
                || !child.menu.isEmpty || child.swipeActions != nil || child.fields["spans"] != nil || child.props["spans"] != nil
                || hasOperableDescendant(child)
        }
    }

    /// 自分では操作を持たない部品。
    private static let passiveTypes: Set<String> = [
        "column", "row", "stack", "text", "image", "icon", "spacer", "divider", "progress", "skeleton", "marquee", "async", "firstFit",
    ]
    /// 押す操作でないイベント。
    private static let passiveEvents: Set<String> = ["onAppear", "onDisappear", "onExpire"]
}

extension SduiComponent {
    /// ラベルを欄の名前として読む入力か（コアの `applied(toType:)` がラベルだけを残す型）。
    var isNamedInput: Bool {
        switch self {
        case .textField, .toggle, .picker, .datePicker, .slider: true
        default: false
        }
    }
}
