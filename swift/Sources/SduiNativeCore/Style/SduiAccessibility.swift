import Foundation

/// 読み上げ（VoiceOver・TalkBack）の指定（`props` の `accessibilityLabel` など。仕様 12.1 節）。どのコンポーネントにも書ける。
///
/// どのプロパティも `nil` は「指定なし」（プラットフォームの既定の読み上げ）。読み方は `SduiStyle` と同じで、
/// 読めない値は `invalidProp` を報告して指定なしとする。
@_spi(Renderer) public struct SduiAccessibility: Sendable, Hashable {
    /// 読み上げる名前（空でない文字列）。付けたノードは子孫と合わせて 1 つの要素になり、子孫の文字の代わりにこの名前を読む。
    public var label: String?
    /// 操作したときに起きることの説明（空でない文字列。ラベルの後に読む）。
    public var hint: String?
    /// `true` なら、ノードと子孫を読み上げない（飾りの画像など）。ほかの指定より勝つ。
    public var hidden: Bool?
    /// `true` なら見出しとして読む（見出しだけを順にたどれる）。
    public var heading: Bool?
    /// `true` なら選択中として読む（チップ・タブ風のボタンなど。iOS の `isSelected`、Android の `selected`）。
    public var selected: Bool?

    /// 指定を直接作ります（どれも省略時は指定なし）。
    public init(label: String? = nil, hint: String? = nil, hidden: Bool? = nil, heading: Bool? = nil, selected: Bool? = nil) {
        self.label = label
        self.hint = hint
        self.hidden = hidden
        self.heading = heading
        self.selected = selected
    }

    /// 何も指定していない。
    public var isEmpty: Bool { label == nil && hint == nil && hidden == nil && heading == nil && selected == nil }

    /// ラベルを欄の名前として読む入力（値・操作は残すので、子孫と合わせて 1 つにはしない。仕様 12.1 節）。
    static let namedInputTypes: Set<String> = ["textField", "toggle", "picker", "datePicker", "slider"]

    /// 中の 1 つずつ（日・ピン）を読むので、ラベルも使わないコンポーネント（仕様 12.1 節）。
    static let unnamedTypes: Set<String> = ["calendar", "map"]

    /// `type` のノードに実際に掛ける指定（仕様 12.1 節）。レンダラはこれを写すだけにする。
    ///
    /// - `hidden: true` なら、ほかを使わない。
    /// - 入力（`textField`・`toggle`・`picker`・`datePicker`・`slider`）では、ラベルだけを欄の名前として使う（ヒント・見出し・選択中は使わない）。
    /// - `calendar`・`map` では、ラベル・ヒント・見出し・選択中を使わない。
    /// - ヒントは `button` だけ。
    /// - `false` は指定なしと同じなので `nil` にする（結果の `hidden`・`heading`・`selected` は `true` か `nil`）。
    public func applied(toType type: String) -> SduiAccessibility {
        if hidden == true { return SduiAccessibility(hidden: true) }
        if Self.namedInputTypes.contains(type) { return SduiAccessibility(label: label) }
        if Self.unnamedTypes.contains(type) { return SduiAccessibility() }
        return SduiAccessibility(
            label: label,
            hint: type == "button" ? hint : nil,
            heading: heading == true ? true : nil,
            selected: selected == true ? true : nil
        )
    }

    /// 評価済みの `props` から読みます。`location` は `props` の場所。
    public static func resolve(_ props: [String: JsonValue], location: String, report: SduiIssueReporter?) -> SduiAccessibility {
        let reader = PropReader(props: props, location: location, report: report)
        // 空の文字列は、読み上げを消すのか既定に戻すのかがプラットフォームで違うので、読めない値とする。
        return SduiAccessibility(
            label: reader.nonEmptyText("accessibilityLabel"),
            hint: reader.nonEmptyText("accessibilityHint"),
            hidden: reader.read("accessibilityHidden", "true or false", \.boolValue),
            heading: reader.read("accessibilityHeading", "true or false", \.boolValue),
            selected: reader.read("accessibilitySelected", "true or false", \.boolValue)
        )
    }
}
