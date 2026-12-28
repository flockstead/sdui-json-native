#if canImport(SwiftUI)
@_spi(Renderer) import SduiNativeCore
import SwiftUI

/// 描く間に値が付いたり消えたりしうる、スタイルと読み上げのキー。
///
/// 値の有無でビューの形（`if` の枝）を変えると、SwiftUI は中身を別のものとみなして作り直す（入力中の欄のフォーカス・スクロールの位置が
/// 消え、`onAppear` がもう一度走る）。`"border": "${state.error ? …}"` のようなキーは、値が無い間も、何も描かない指定で同じ形にする
/// （Compose は修飾子が替わるだけで作り直さない）。値がいつも同じノードには、余分なものを掛けない。
///
/// 読み上げの `accessibilityLabel`・`accessibilityHint` は対象外（名前の有無で、子孫を読むか 1 つの要素にするかが変わる）。
/// `accessibilityHidden` も対象外（値が無い間 `accessibilityHidden(false)` を掛けておくと、元から読まない絵などまで読み上げる）。
struct SduiStyleSwitches: OptionSet {
    let rawValue: Int

    static let border = SduiStyleSwitches(rawValue: 1 << 0)
    static let shadow = SduiStyleSwitches(rawValue: 1 << 1)
    static let corners = SduiStyleSwitches(rawValue: 1 << 2)
    static let blur = SduiStyleSwitches(rawValue: 1 << 3)
    static let material = SduiStyleSwitches(rawValue: 1 << 4)
    static let safeArea = SduiStyleSwitches(rawValue: 1 << 5)
    static let offset = SduiStyleSwitches(rawValue: 1 << 6)
    static let rotation = SduiStyleSwitches(rawValue: 1 << 7)
    static let limits = SduiStyleSwitches(rawValue: 1 << 8)
    static let aspectRatio = SduiStyleSwitches(rawValue: 1 << 9)
    /// `width`・`height`（交わる向きをほかの子に合わせるかが変わる。仕様 13 節）。
    static let width = SduiStyleSwitches(rawValue: 1 << 10)
    static let height = SduiStyleSwitches(rawValue: 1 << 12)
    static let lengths: SduiStyleSwitches = [.width, .height]
    /// `accessibilitySelected`・`accessibilityHeading`。
    static let traits = SduiStyleSwitches(rawValue: 1 << 11)

    private static let keys: [(String, SduiStyleSwitches)] = [
        ("border", .border), ("shadow", .shadow), ("cornerRadius", .corners), ("blur", .blur), ("material", .material),
        ("ignoresSafeArea", .safeArea), ("offset", .offset), ("rotation", .rotation),
        ("minWidth", .limits), ("maxWidth", .limits), ("minHeight", .limits), ("maxHeight", .limits),
        ("width", .width), ("height", .height),
        ("aspectRatio", .aspectRatio), ("accessibilitySelected", .traits), ("accessibilityHeading", .traits),
    ]

    init(rawValue: Int) {
        self.rawValue = rawValue
    }

    /// ノードの定義から決める（描く間は変わらない）。[props] は評価する前の `props`。名前付きのスタイル（`props.style`）を式で選ぶ
    /// ノードは、テーマのどれかのスタイルが持つキーをすべて数える。
    init(props: SduiBinding, theme: SduiTheme?) {
        guard case let .object(fields) = props else {
            self = []
            return
        }
        self = Self.keys.reduce(into: []) { found, key in
            if let value = fields[key.0], !value.isConstant { found.insert(key.1) }
        }
        if let theme, let style = fields["style"], !style.isConstant {
            for (key, option) in Self.keys where theme.styles.values.contains(where: { $0[key] != nil }) { insert(option) }
        }
    }
}

/// 角丸か `blur` で切り抜く形（``SduiStyleSwitches``）。[enabled] が偽なら、枠をはみ出す中身も切らない大きな四角にする。
/// `animation` で動く間は、角の丸みやぼかしが消えきるまで切る（先に外すと、背景の角が枠線の外へ・ぼかしが枠の外へ出る）。
struct SduiClipShape: Shape {
    var shape: SduiCornerShape
    /// 切る量（1 = 切る、0 = 切らない）。間の値は動いている途中で、枠で切る。
    var amount: CGFloat

    init(shape: SduiCornerShape, enabled: Bool) {
        self.shape = shape
        amount = enabled ? 1 : 0
    }

    var animatableData: AnimatablePair<SduiCornerShape.AnimatableData, CGFloat> {
        get { AnimatablePair(shape.animatableData, amount) }
        set {
            shape.animatableData = newValue.first
            amount = newValue.second
        }
    }

    func path(in rect: CGRect) -> Path {
        // ばねの動きの終わりは 0 の前後を行き来するので、わずかな値では切らない。
        amount > 0.001 ? shape.path(in: rect) : Path(rect.insetBy(dx: -10_000, dy: -10_000))
    }
}
#endif
