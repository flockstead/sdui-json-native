#if canImport(SwiftUI)
@_spi(Renderer) import SduiNativeCore
import SwiftUI
#if os(iOS)
import UIKit
#elseif os(macOS)
import AppKit
#endif

extension View {
    /// 文字の見た目を掛ける。指定なしのものはプラットフォームの既定のまま。
    /// [paintsGradient] が真なら、`color` のグラデーションで文字の枠全体を塗る（`text`・`button`・`markdown`。仕様 12 節）。
    /// 偽なら、グラデーションでも最初の色の 1 色で塗る（入力・選択の部品）。
    /// [shrinks] が真なら、`maxLines` に入りきらない文字を `minimumScaleFactor` まで縮め、`textOverflow: "clip"` なら … なしで切る（`text`・`button` だけ。仕様 12 節）。
    /// [largestSize] は、部分（`spans`）の中でいちばん大きい文字の大きさ（`lineHeightMode: "box"` の余白を決める）。
    func sduiTextStyle(_ style: SduiTextStyle, paintsGradient: Bool = false, shrinks: Bool = false, largestSize: Double? = nil) -> some View {
        modifier(SduiTextStyleModifier(style: style, paintsGradient: paintsGradient, shrinks: shrinks, largestSize: largestSize))
    }
}

/// ノードの文字。空なら、幅の無い文字（U+200B）で 1 行分の高さを取る（仕様 13 節。SwiftUI の空の `Text` は、文字の大きさに
/// よらず高さが 14 になる）。読み上げでは空の名前の要素になるので、ボタンなどの中でなければ `accessibilityHidden` で隠す。
func sduiText(_ text: String) -> SwiftUI.Text {
    text.isEmpty ? SwiftUI.Text(verbatim: "\u{200B}").accessibilityLabel(SwiftUI.Text(verbatim: "")) : SwiftUI.Text(verbatim: text)
}

/// 文字の見た目。大きさの指定が無ければ 17、色の指定が無ければ環境の `primary`。大きさ・行の高さ・文字の間隔は
/// Dynamic Type に従って拡大する（Compose の sp と同じ）。
private struct SduiTextStyleModifier: ViewModifier {
    let style: SduiTextStyle
    let paintsGradient: Bool
    let shrinks: Bool
    let largestSize: Double?
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize
    @Environment(\.layoutDirection) private var layoutDirection
    @Environment(\.sduiFonts) private var fonts

    func body(content: Content) -> some View {
        content
            .font(style.font(scale: scaled, fonts: fonts))
            .modifier(SduiTextFill(color: style.color, gradient: paintsGradient ? style.colorGradient : nil, skips: clips && clipGradient != nil))
            .multilineTextAlignment(style.textAlign?.swiftUI ?? .leading)
            // maxLines が無いときは掛けない（nil を掛けると、外側の picker などが掛けた 1 行の指定を内側から打ち消す）。
            .modifier(SduiLineLimit(
                maxLines: style.maxLines, minimumScaleFactor: shrinks ? style.minimumScaleFactor : nil, clips: clips, clipGradient: clipGradient
            ))
            .lineSpacing(lineSpacing)
            // 1 行の文字も lineHeight の高さにする（lineHeightMode: "box"。text・button だけ。仕様 12 節）。
            .modifier(SduiLineBox(lineHeight: boxes ? style.lineHeight.map { CGFloat(scaled($0)) } : nil, extra: spacing(for: largestSize ?? fontSize)))
            .tracking(style.letterSpacing.map { CGFloat(scaled($0)) } ?? 0)
            .underline(style.textDecoration == .underline)
            .strikethrough(style.textDecoration == .strikethrough)
    }

    /// 入りきらない文字を … なしで切るか（仕様 12 節の textOverflow）。
    private var clips: Bool { shrinks && style.clipsOverflow }

    /// … なしで切る文字のグラデーション（切った後の範囲に掛ける。``SduiTextClip``）。
    private var clipGradient: AnyShapeStyle? {
        guard clips, paintsGradient, let gradient = style.colorGradient, gradient.stops.count >= 2 else { return nil }
        return gradient.swiftUI(rightToLeft: layoutDirection == .rightToLeft)
    }

    /// 行の高さを、SwiftUI の行の間隔（行と行の間に足す量）に直す。1 行目の上と最後の行の下には足さない（Compose も同じ形）。
    /// 書体の本来の行の高さより小さい値は詰めない（SwiftUI は行の間隔を負にできない。仕様 12 節）。
    private var lineSpacing: CGFloat { spacing(for: fontSize) }

    private var fontSize: Double { style.fontSize ?? SduiTextStyle.defaultFontSize }

    /// 1 行目の上と最後の行の下にも足して、どの行も `lineHeight` の高さにするか（`text`・`button` だけ。仕様 12 節の lineHeightMode）。
    private var boxes: Bool { shrinks && style.lineHeightMode == .box && style.lineHeight != nil }

    /// 大きさ `size` の文字の行を `lineHeight` の高さにするのに足す量。
    private func spacing(for size: Double) -> CGFloat {
        guard let lineHeight = style.lineHeight else { return 0 }
        return max(0, CGFloat(scaled(lineHeight)) - naturalLineHeight(size: CGFloat(scaled(size))))
    }

    /// 書体の本来の行の高さ。serif・rounded は系の書体の形（design）を変えたもので測る。
    private func naturalLineHeight(size: CGFloat) -> CGFloat {
        #if os(iOS)
        let system = UIFont.systemFont(ofSize: size)
        func designed(_ design: UIFontDescriptor.SystemDesign) -> UIFont {
            system.fontDescriptor.withDesign(design).map { UIFont(descriptor: $0, size: size) } ?? system
        }
        switch style.fontFamily {
        case .monospace: return UIFont.monospacedSystemFont(ofSize: size, weight: .regular).lineHeight
        case .serif: return designed(.serif).lineHeight
        case .rounded: return designed(.rounded).lineHeight
        case let .custom(name): return fonts[Array(name.unicodeScalars)].flatMap { UIFont(name: $0, size: size) }?.lineHeight ?? system.lineHeight
        case .system, nil: return system.lineHeight
        }
        #elseif os(macOS)
        let system = NSFont.systemFont(ofSize: size)
        func designed(_ design: NSFontDescriptor.SystemDesign) -> NSFont {
            system.fontDescriptor.withDesign(design).flatMap { NSFont(descriptor: $0, size: size) } ?? system
        }
        let font: NSFont = switch style.fontFamily {
        case .monospace: NSFont.monospacedSystemFont(ofSize: size, weight: .regular)
        case .serif: designed(.serif)
        case .rounded: designed(.rounded)
        case let .custom(name): fonts[Array(name.unicodeScalars)].flatMap { NSFont(name: $0, size: size) } ?? system
        case .system, nil: system
        }
        return font.ascender - font.descender + font.leading
        #else
        return size * 1.2
        #endif
    }

    private func scaled(_ size: Double) -> Double {
        sduiScaledTextSize(size, dynamicTypeSize: dynamicTypeSize)
    }
}

/// 文字の大きさ・行の高さ・文字の間隔を、利用者の文字の大きさの設定（Dynamic Type）に合わせる（Compose の sp と同じ）。
func sduiScaledTextSize(_ size: Double, dynamicTypeSize: DynamicTypeSize) -> Double {
    #if os(iOS)
    let traits = UITraitCollection(preferredContentSizeCategory: UIContentSizeCategory(dynamicTypeSize))
    return Double(UIFontMetrics(forTextStyle: .body).scaledValue(for: CGFloat(size), compatibleWith: traits))
    #else
    return size
    #endif
}

/// 文字の色（仕様 12 節）。グラデーションは文字の枠（`Text` の大きさ。広い枠の中で寄せた文字のかたまり）全体に 1 つ掛ける。
/// 色の指定が無ければ環境の色のまま。
private struct SduiTextFill: ViewModifier {
    let color: SduiColor?
    let gradient: SduiGradient?
    /// 色を掛けない（外側の ``SduiTextClip`` が塗る）。
    let skips: Bool
    @Environment(\.layoutDirection) private var layoutDirection

    func body(content: Content) -> some View {
        if skips { content } else { filled(content) }
    }

    @ViewBuilder
    private func filled(_ content: Content) -> some View {
        // 2 色未満はグラデーションにしない（Compose と同じ。JSON の読み方では 2 色以上）。
        if let gradient, gradient.stops.count >= 2 {
            content.foregroundStyle(gradient.swiftUI(rightToLeft: layoutDirection == .rightToLeft))
        } else {
            content.foregroundColor(color?.swiftUI)
        }
    }
}

/// どの行も `lineHeight` の高さにする（`lineHeightMode: "box"`。仕様 12 節）。行の間に足した量 `extra` の半分ずつを上下にも足す。
/// 縮めた文字（minimumScaleFactor）でも 1 行ぶんの高さは保つ（Compose は行の高さを縮めない）。`lineHeight` が `nil` なら何もしない。
private struct SduiLineBox: ViewModifier {
    let lineHeight: CGFloat?
    let extra: CGFloat

    func body(content: Content) -> some View {
        if let lineHeight {
            content.padding(.vertical, extra / 2).frame(minHeight: lineHeight)
        } else {
            content
        }
    }
}

/// `maxLines` があるときだけ `lineLimit` を掛ける。`minimumScaleFactor` は `maxLines` があるときだけ（仕様 12 節）。
private struct SduiLineLimit: ViewModifier {
    let maxLines: Int?
    let minimumScaleFactor: Double?
    /// 入りきらない文字を … なしで切るか（`textOverflow`）。
    let clips: Bool
    let clipGradient: AnyShapeStyle?

    func body(content: Content) -> some View {
        if clips {
            content.modifier(SduiTextClip(maxLines: maxLines, gradient: clipGradient))
        } else if let maxLines {
            // 縮める割合は常に掛ける（nil は 1 = 縮めない。外側の指定を受け継がず、値の有無でビューの形を変えない）。
            content.lineLimit(maxLines).minimumScaleFactor(CGFloat(minimumScaleFactor ?? 1))
        } else {
            content
        }
    }
}

extension SduiTextAlign {
    /// 広い枠の中の、文字のかたまりの横の置き場所（仕様 12 節。行どうしの揃えと同じ向きに寄せる）。
    var horizontal: HorizontalAlignment {
        switch self {
        case .start: .leading
        case .center: .center
        case .end: .trailing
        }
    }

    var swiftUI: TextAlignment {
        switch self {
        case .start: .leading
        case .center: .center
        case .end: .trailing
        }
    }
}

extension SduiTextStyle {
    /// 指定なしの文字の大きさ（仕様 13 節。iOS の本文と同じ 17。Compose と同じ値を渡す）。
    static let defaultFontSize: Double = 17

    /// 拡大しないときのフォント（テスト用）。
    var font: Font { font(scale: { $0 }, fonts: [:]) }

    /// 大きさ（指定が無ければ 17）を [scale] で利用者の文字の大きさの設定に合わせる（仕様 13 節）。
    /// 環境のフォント（macOS の本文は 13、アプリが外で掛けた `.font`）には頼らない。`@font/<名前>` は [fonts] から引き、
    /// 登録が無ければ標準の書体で描く（仕様 12 節）。
    func font(scale: (Double) -> Double, fonts: [[Unicode.Scalar]: String] = [:]) -> Font {
        let size = scale(fontSize ?? Self.defaultFontSize)
        var base: Font
        switch fontFamily {
        case .serif: base = .system(size: size, weight: .regular, design: .serif)
        case .monospace: base = .system(size: size, weight: .regular, design: .monospaced)
        case .rounded: base = .system(size: size, weight: .regular, design: .rounded)
        case let .custom(name):
            if let face = fonts[Array(name.unicodeScalars)] {
                // 大きさは scale で拡大済みなので、SwiftUI に重ねて拡大させない。
                base = .custom(face, fixedSize: size)
            } else {
                base = .system(size: size)
            }
        case .system, nil: base = .system(size: size)
        }
        if let fontWeight { base = base.weight(Self.weight(fontWeight)) }
        if italic == true { base = base.italic() }
        return base
    }

    static func weight(_ value: Int) -> Font.Weight {
        switch value {
        case ..<150: .ultraLight
        case ..<250: .thin
        case ..<350: .light
        case ..<450: .regular
        case ..<550: .medium
        case ..<650: .semibold
        case ..<750: .bold
        case ..<850: .heavy
        default: .black
        }
    }
}
#endif
