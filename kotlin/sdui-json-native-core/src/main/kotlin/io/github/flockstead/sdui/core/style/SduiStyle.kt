package io.github.flockstead.sdui.core.style

import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.SduiIssueReporter
import io.github.flockstead.sdui.core.SduiRendererApi
import io.github.flockstead.sdui.core.component.SduiStackAlignment
import io.github.flockstead.sdui.core.component.choice

/**
 * どのコンポーネントにも書ける見た目の指定（`props` の `padding`・`width` など）。
 *
 * 決まりは `docs/spec/schema-v1.md` の 12 節。どのプロパティも `null` は「指定なし」。
 * 読めない値は `invalidProp` を報告して、指定が無いものとして扱う。JSON の `null` は「指定なし」で、報告しない
 * （`${state.x}` が未設定のとき）。[resolve] は報告を出すので、レンダラは `props` の評価結果が変わったときだけ呼んでください。
 */
@SduiRendererApi
public data class SduiStyle(
    /** 内側の余白。[width] / [height] はこの余白を含む大きさ。 */
    val padding: SduiEdgeInsets? = null,
    /** 幅。`null` なら中身の大きさ。 */
    val width: SduiSize? = null,
    /** 高さ。`null` なら中身の大きさ。 */
    val height: SduiSize? = null,
    /** 幅 ÷ 高さ。 */
    val aspectRatio: Double? = null,
    /** 背景の色。[backgroundGradient] と同時には値を持たない。 */
    val background: SduiColor? = null,
    /** 角丸の半径（pt / dp）。背景と中身をこの角丸で切り抜く。JSON の `cornerRadius` に数を書いたときの値（角ごとのオブジェクトを書いたときは `null` で、半径は [corners] にある）。 */
    val cornerRadius: Double? = null,
    /** 枠線。 */
    val border: SduiBorder? = null,
    /** 不透明度（0〜1）。 */
    val opacity: Double? = null,
    /** 枠の外側に落とす影。 */
    val shadow: SduiShadow? = null,
    /** 背景のグラデーション（`background` にオブジェクトを書いたとき）。 */
    val backgroundGradient: SduiGradient? = null,
    /** 背景と中身を枠の中でぼかす量（0〜100。ぼかしの標準偏差はこの半分）。 */
    val blur: Double? = null,
    /** 背景の下に敷くすりガラス（後ろを透かしてぼかす）。 */
    val material: SduiMaterial? = null,
    /** スタイルの値が変わったときの動き（無ければすぐ切り替える）。 */
    val animation: SduiAnimation? = null,
    /** 安全領域を無視して、状態バー・バーの下まで広げる辺。 */
    val ignoresSafeArea: SduiSafeAreaEdges? = null,
    /** 塗り（`background`・`material`）だけを、安全領域を無視して状態バー・バーの下まで広げる辺。中身と枠は動かさない。 */
    val backgroundIgnoresSafeArea: SduiSafeAreaEdges? = null,
    /** 角ごとの角丸の半径。JSON の `cornerRadius` にオブジェクトを書いたときの値（書かない角は 0）。数を書いたときは `null`。両方に値があればこちらを使う。 */
    val corners: SduiCornerRadii? = null,
    /** 描く位置のずらし（`offset`）。 */
    val offset: SduiOffset? = null,
    /** 幅の下限（余白を含む）。[width] が数のときは、読むときに幅へ当て終わっているので `null`（[maxWidth]・高さも同じ）。 */
    val minWidth: Double? = null,
    /** 幅の上限（余白を含む）。[minWidth] より小さくはならない（下限が勝つ）。 */
    val maxWidth: Double? = null,
    /** 高さの下限（余白を含む）。 */
    val minHeight: Double? = null,
    /** 高さの上限（余白を含む）。[minHeight] より小さくはならない（下限が勝つ）。 */
    val maxHeight: Double? = null,
    /** 利用者の文字の大きさの設定に、どこまで従うか。このノードと子孫の文字に効く。`null` なら外側のノードの指定のまま。 */
    val textScaling: SduiTextScaling? = null,
    /** `column` / `row` の主軸の残りを、ほかの分け合う子と分ける比（0 より大きい）。`null` なら 1。分け合わない子では効かない。 */
    val weight: Double? = null,
    /** 描いたものの傾き（度。時計回りが正。中心は枠の真ん中）。並びの大きさは変えない。 */
    val rotation: Double? = null,
    /** `stack` のすぐ中の子が、`stack` の中で置かれる場所。`null` なら `stack` の `alignment`。ほかの並べ方の子では効かない。 */
    val stackAlignment: SduiStackAlignment? = null,
    /**
     * `width` に `"hug"` を書いたか（[width] は `null` のまま）。横に広がる `toggle`・`picker`・`datePicker` を中身の幅にする。ほかの部品では
     * `width` を書かないのと同じ（仕様 13.1 節の大きさ）。
     */
    val hugsWidth: Boolean = false,
    /** [stackAlignment] を割合（`{x, y}`）で書いたときの置き場所（そのとき [stackAlignment] は `null`）。 */
    val stackPoint: SduiStackPoint? = null,
) {
    /** 描く角丸（[corners]、無ければ [cornerRadius] を 4 つの角に）。`null` なら角丸なし（切り抜かない）。 */
    public val cornerRadii: SduiCornerRadii?
        get() = corners ?: cornerRadius?.let { SduiCornerRadii.all(it) }

    /**
     * 塗り（`background`・`material`）を安全領域の外まで広げる辺（仕様 12 節の `backgroundIgnoresSafeArea`）。Swift の
     * `extendedBackgroundEdges` と同じ。
     *
     * - `ignoresSafeArea` で枠ごと広げた辺は、もう広がっているので含めない。
     * - 角丸・`blur`・`opacity` を書いたノードは、塗りを枠で切る・枠の層に描くので広げない（`null`）。
     */
    val extendedBackgroundEdges: SduiSafeAreaEdges?
        get() {
            val edges = backgroundIgnoresSafeArea ?: return null
            if (cornerRadii != null || blur != null || opacity != null) return null
            val node = ignoresSafeArea
            return SduiSafeAreaEdges.of(
                top = edges.includesTop && node?.includesTop != true,
                bottom = edges.includesBottom && node?.includesBottom != true,
            )
        }

    public companion object {
        /** 名前付きのスタイルを参照する `props` のキー（仕様 15.1 節。読み方は [expand]）。 */
        internal const val STYLE_KEY: String = "style"

        /** 名前付きのスタイルに書けるキー（12 節のスタイル）。 */
        internal val STYLE_KEYS: Set<String> = setOf(
            "padding", "width", "height", "minWidth", "maxWidth", "minHeight", "maxHeight", "weight", "stackAlignment", "aspectRatio", "background", "cornerRadius", "border", "opacity", "shadow", "offset", "rotation", "blur", "material", "ignoresSafeArea", "backgroundIgnoresSafeArea", "animation",
            "typography", "fontSize", "fontWeight", "color", "textAlign", "maxLines", "minimumScaleFactor", "textOverflow", "textScaling",
            "fontFamily", "italic", "lineHeight", "lineHeightMode", "letterSpacing", "textDecoration",
        )

        /** `props.style` の配列で使う名前の数の上限。超えた分は報告して読み飛ばす。 */
        public const val MAX_STYLE_REFERENCES: Int = 32

        /**
         * 名前付きのスタイル（仕様 15.1 節）を、評価済みの [props] の下に重ねて返します。
         *
         * 重ねる順は、テーマの `defaults` の [type] の既定（キーが無ければ組み込みの既定 [SduiTheme.standardStyles]）→ `props.style`（`@style/<名前>` かその配列。前から順）→ ノードの
         * `props`（後ろが勝つ）。ノードの値が `null` のキーはスタイルの値を使う。重ねるのはキーごと。
         * `props.style` が `@style/` の形（文字列か、`@style/` の文字列と `null` だけの配列）でなければ、名前付きのスタイルの
         * 参照ではないので、そのまま残して報告しない（カスタムコンポーネントの `style` を壊さない）。参照なら取り除き、
         * テーマに無い名前は `invalidProp`（`<location>.style`、配列なら `<location>.style.<番号>`）を報告して読み飛ばす。
         */
        public fun expand(
            props: Map<String, JsonValue>,
            type: String,
            location: String,
            theme: SduiTheme?,
            report: SduiIssueReporter?,
        ): Map<String, JsonValue> = expandStyles(props, type, location, theme, report)

        /** 長さ（`padding`・`width`・`cornerRadius` など）の上限。 */
        internal const val MAX_LENGTH: Double = 10_000.0

        /** `aspectRatio` の上限。 */
        internal const val MAX_ASPECT_RATIO: Double = 1_000.0

        /** `weight` の下限と上限。 */
        internal val WEIGHT_RANGE: ClosedFloatingPointRange<Double> = 0.001..1_000.0

        /** `rotation` の絶対値の上限（度）。 */
        internal const val MAX_ROTATION: Double = 360.0

        /**
         * 評価済みの `props` から読みます。[location] は `props` の場所（`body.children.0.props`）。
         * `@color/…`・`@space/…`・`@radius/…` のトークンは [theme] で値に置き換える（無ければ `invalidProp`）。
         */
        public fun resolve(props: Map<String, JsonValue>, location: String, theme: SduiTheme? = null, report: SduiIssueReporter?): SduiStyle {
            val reader = PropReader(props, location, report, theme)
            val background = reader.background("background")
            // 数（トークン）は cornerRadius に、角ごとのオブジェクトは corners に入れる（どちらか一方だけ）。
            val corners = reader.corners("cornerRadius")
            val uniform = reader.isUniformLength("cornerRadius")
            val hugsWidth = reader.hugs("width")
            val stackPoint = reader.stackPoint("stackAlignment")
            val width = SizeLimits.of(if (hugsWidth) null else reader.size("width", hug = true), reader.length("minWidth"), reader.length("maxWidth"))
            val height = SizeLimits.of(reader.size("height"), reader.length("minHeight"), reader.length("maxHeight"))
            return SduiStyle(
                padding = reader.padding("padding"),
                width = width.size,
                height = height.size,
                aspectRatio = reader.number("aspectRatio", "a number greater than 0 and up to 1000") { it > 0 && it <= MAX_ASPECT_RATIO },
                background = background.first,
                cornerRadius = corners?.takeIf { uniform }?.topStart,
                border = reader.border("border"),
                opacity = reader.number("opacity", "a number from 0 to 1") { it >= 0 && it <= 1 },
                shadow = reader.shadow("shadow"),
                animation = reader.animation("animation"),
                backgroundGradient = background.second,
                blur = reader.number("blur", "a number from 0 to 100") { it >= 0 && it <= SduiShadow.MAX_BLUR },
                material = reader.read("material", "ultraThin, thin, regular or thick") { v ->
                    SduiMaterial.entries.firstOrNull { it.rawValue == v.stringValue }
                },
                ignoresSafeArea = reader.read("ignoresSafeArea", "top, bottom or all") { v ->
                    SduiSafeAreaEdges.entries.firstOrNull { it.rawValue == v.stringValue }
                },
                backgroundIgnoresSafeArea = reader.read("backgroundIgnoresSafeArea", "top, bottom or all") { v ->
                    SduiSafeAreaEdges.entries.firstOrNull { it.rawValue == v.stringValue }
                },
                corners = corners?.takeUnless { uniform },
                offset = reader.offset("offset"),
                minWidth = width.min,
                maxWidth = width.max,
                minHeight = height.min,
                maxHeight = height.max,
                textScaling = reader.read(SduiTextScaling.KEY, "system, fixed or a number from 1 to 10") { SduiTextScaling.parse(it) },
                weight = reader.number("weight", "a number from 0.001 to 1000") { it in WEIGHT_RANGE },
                rotation = reader.number("rotation", "a number from -360 to 360") { kotlin.math.abs(it) <= MAX_ROTATION },
                stackAlignment = if (stackPoint == null) reader.choice("stackAlignment", SduiStackAlignment.entries) { it.rawValue } else null,
                stackPoint = stackPoint,
                hugsWidth = hugsWidth,
            )
        }
    }
}

/** 1 つの向きの大きさと、その下限・上限。下限が上限より大きければ下限が勝つ。数の大きさには当て終えて、下限・上限を外す（仕様 12 節）。 */
private class SizeLimits(val size: SduiSize?, val min: Double?, val max: Double?) {
    companion object {
        fun of(size: SduiSize?, min: Double?, max: Double?): SizeLimits {
            val upper = if (min != null && max != null) maxOf(min, max) else max
            if (size !is SduiSize.Fixed) return SizeLimits(size, min, upper)
            val length = size.value.coerceAtMost(upper ?: size.value).coerceAtLeast(min ?: 0.0)
            return SizeLimits(SduiSize.Fixed(length), null, null)
        }
    }
}
