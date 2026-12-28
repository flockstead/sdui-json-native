/// どのコンポーネントにも書ける見た目の指定（`props` の `padding`・`width` など）。
///
/// 決まりは `docs/spec/schema-v1.md` の 12 節。どのプロパティも `nil` は「指定なし」。
/// 読めない値は `invalidProp` を報告して、指定が無いものとして扱う。`null` は「指定なし」で、報告しない
/// （`${state.x}` が未設定のとき）。`resolve` は報告を出すので、レンダラは `props` の評価結果が変わったときだけ呼んでください。
@_spi(Renderer) public struct SduiStyle: Sendable, Hashable {
    /// 内側の余白。`width` / `height` はこの余白を含む大きさ。
    public var padding: SduiEdgeInsets?
    /// 幅。`nil` なら中身の大きさ。
    public var width: SduiSize?
    /// 高さ。`nil` なら中身の大きさ。
    public var height: SduiSize?
    /// 幅の下限（余白を含む）。`width` が数のときは、読むときに幅へ当て終わっているので `nil`（上限・高さも同じ）。
    public var minWidth: Double?
    /// 幅の上限（余白を含む）。`minWidth` より小さくはならない（下限が勝つ）。
    public var maxWidth: Double?
    /// 高さの下限（余白を含む）。
    public var minHeight: Double?
    /// 高さの上限（余白を含む）。`minHeight` より小さくはならない（下限が勝つ）。
    public var maxHeight: Double?
    /// `column` / `row` の主軸の残りを、ほかの分け合う子と分ける比（0 より大きい）。`nil` なら 1。分け合わない子では効かない。
    public var weight: Double?
    /// `stack` のすぐ中の子が、`stack` の中で置かれる場所。`nil` なら `stack` の `alignment`。ほかの並べ方の子では効かない。
    public var stackAlignment: SduiStackAlignment?
    /// ``stackAlignment`` を割合（`{x, y}`）で書いたときの置き場所（そのとき ``stackAlignment`` は `nil`）。
    public var stackPoint: SduiStackPoint?
    /// 幅 ÷ 高さ。
    public var aspectRatio: Double?
    /// 背景の色。`backgroundGradient` と同時には値を持たない。
    public var background: SduiColor?
    /// 背景のグラデーション（`background` にオブジェクトを書いたとき）。
    public var backgroundGradient: SduiGradient?
    /// 角丸の半径（pt / dp）。背景と中身をこの角丸で切り抜く。JSON の `cornerRadius` に数を書いたときの値（角ごとの
    /// オブジェクトを書いたときは `nil` で、半径は `corners` にある）。
    public var cornerRadius: Double?
    /// 角ごとの角丸の半径。JSON の `cornerRadius` にオブジェクトを書いたときの値（書かない角は 0）。数を書いたときは `nil`。
    /// 両方に値があれば `corners` を使う。
    public var corners: SduiCornerRadii?

    /// 描く位置のずらし（`offset`）。
    public var offset: SduiOffset?
    /// 描いたものの傾き（度。時計回りが正。中心は枠の真ん中）。並びの大きさは変えない。
    public var rotation: Double?

    /// 描く角丸（`corners`、無ければ `cornerRadius` を 4 つの角に）。`nil` なら角丸なし（切り抜かない）。
    public var cornerRadii: SduiCornerRadii? {
        corners ?? cornerRadius.map { SduiCornerRadii(all: $0) }
    }
    /// 枠線。
    public var border: SduiBorder?
    /// 不透明度（0〜1）。
    public var opacity: Double?
    /// 枠の外側に落とす影。
    public var shadow: SduiShadow?
    /// スタイルの値が変わったときの動き（無ければすぐ切り替える）。
    public var animation: SduiAnimation?
    /// 背景と中身を枠の中でぼかす量（0〜100。ぼかしの標準偏差はこの半分）。
    public var blur: Double?
    /// 背景の下に敷くすりガラス（後ろを透かしてぼかす）。
    public var material: SduiMaterial?
    /// 安全領域を無視して、状態バー・バーの下まで広げる辺。
    public var ignoresSafeArea: SduiSafeAreaEdges?
    /// 塗り（`background`・`material`）だけを、安全領域を無視して状態バー・バーの下まで広げる辺。中身と枠は動かさない。
    public var backgroundIgnoresSafeArea: SduiSafeAreaEdges?
    /// 利用者の文字の大きさの設定に、どこまで従うか。このノードと子孫の文字に効く。`nil` なら外側のノードの指定のまま。
    public var textScaling: SduiTextScaling?
    /// `width` に `"hug"` を書いたか（`width` は `nil` のまま）。横に広がる `toggle`・`picker`・`datePicker` を中身の幅にする。ほかの部品では `width` を
    /// 書かないのと同じ（仕様 13.1 節の大きさ）。
    public var hugsWidth: Bool = false

    public init() {}

    /// 長さ（`padding`・`width`・`cornerRadius` など）の上限。
    static let maxLength = 10_000.0
    /// `aspectRatio` の上限。
    static let maxAspectRatio = 1_000.0
    /// `weight` の下限と上限。
    static let weightRange = 0.001 ... 1_000.0
    /// `rotation` の絶対値の上限（度）。
    static let maxRotation = 360.0

    /// 評価済みの `props` から読みます。`location` は `props` の場所（`body.children.0.props`）。
    /// `@color/…`・`@space/…`・`@radius/…` のトークンは `theme` で値に置き換える（無ければ `invalidProp`）。
    public static func resolve(
        _ props: [String: JsonValue], location: String, theme: SduiTheme? = nil, report: SduiIssueReporter?
    ) -> SduiStyle {
        let reader = PropReader(props: props, location: location, theme: theme, report: report)
        var style = SduiStyle()
        style.padding = reader.padding("padding")
        (style.width, style.minWidth, style.maxWidth) = limited(
            reader.hugs("width") ? nil : reader.size("width", hug: true), min: reader.length("minWidth"), max: reader.length("maxWidth")
        )
        style.hugsWidth = reader.hugs("width")
        (style.height, style.minHeight, style.maxHeight) = limited(
            reader.size("height"), min: reader.length("minHeight"), max: reader.length("maxHeight")
        )
        style.weight = reader.number("weight", "a number from 0.001 to 1000") { weightRange.contains($0) }
        style.stackPoint = reader.stackPoint("stackAlignment")
        if style.stackPoint == nil { style.stackAlignment = reader.choice("stackAlignment", SduiStackAlignment.allCases) }
        style.aspectRatio = reader.number("aspectRatio", "a number greater than 0 and up to 1000") { $0 > 0 && $0 <= maxAspectRatio }
        (style.background, style.backgroundGradient) = reader.background("background")
        // 数（トークン）は cornerRadius に、角ごとのオブジェクトは corners に入れる（どちらか一方だけ）。
        let corners = reader.corners("cornerRadius")
        if reader.isUniformLength("cornerRadius") {
            style.cornerRadius = corners?.topStart
        } else {
            style.corners = corners
        }
        style.border = reader.border("border")
        style.opacity = reader.number("opacity", "a number from 0 to 1") { $0 >= 0 && $0 <= 1 }
        style.shadow = reader.shadow("shadow")
        style.offset = reader.offset("offset")
        style.rotation = reader.number("rotation", "a number from -360 to 360") { abs($0) <= maxRotation }
        style.animation = reader.animation("animation")
        style.blur = reader.blur("blur")
        style.material = reader.material("material")
        style.ignoresSafeArea = reader.safeAreaEdges("ignoresSafeArea")
        style.backgroundIgnoresSafeArea = reader.safeAreaEdges("backgroundIgnoresSafeArea")
        style.textScaling = reader.read(SduiTextScaling.key, "system, fixed or a number from 1 to 10") { SduiTextScaling.parse($0) }
        return style
    }

    /// 1 つの向きの大きさと、その下限・上限。下限が上限より大きければ下限が勝つ。数の大きさには当て終えて、下限・上限を外す（仕様 12 節）。
    private static func limited(_ size: SduiSize?, min lower: Double?, max upper: Double?) -> (SduiSize?, Double?, Double?) {
        let upper = upper.map { Swift.max($0, lower ?? 0) }
        guard case let .fixed(value) = size else { return (size, lower, upper) }
        return (.fixed(Swift.max(Swift.min(value, upper ?? value), lower ?? 0)), nil, nil)
    }
}
