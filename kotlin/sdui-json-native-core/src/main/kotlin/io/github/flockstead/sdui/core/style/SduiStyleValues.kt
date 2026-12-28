package io.github.flockstead.sdui.core.style

import io.github.flockstead.sdui.core.SduiRendererApi

/** 幅・高さ。ケースは今後増えうる（割合の指定など）ので、`when` には `else` を書いてください。 */
@SduiRendererApi
public sealed interface SduiSize {
    /** 固定の長さ（iOS は pt、Android は dp）。 */
    public data class Fixed(val value: Double) : SduiSize

    /** 親の幅（高さ）いっぱいに広げる。 */
    public data object Fill : SduiSize
}

/** 上下左右の余白（iOS は pt、Android は dp）。左右は書字方向に従う（`start` は日本語・英語では左）。 */
@SduiRendererApi
public data class SduiEdgeInsets(
    /** 上の余白。 */
    val top: Double = 0.0,
    /** 書き始め側（日本語・英語では左）の余白。 */
    val start: Double = 0.0,
    /** 下の余白。 */
    val bottom: Double = 0.0,
    /** 書き終わり側（日本語・英語では右）の余白。 */
    val end: Double = 0.0,
)

/**
 * 角ごとの角丸の半径（pt / dp。`cornerRadius`）。左右は書字方向に従う（[topStart] は書き始め側の上の角）。Swift の
 * `SduiCornerRadii` と同じ。
 */
@SduiRendererApi
public data class SduiCornerRadii(
    /** 書き始め側の上の角。 */
    val topStart: Double = 0.0,
    /** 書き終わり側の上の角。 */
    val topEnd: Double = 0.0,
    /** 書き始め側の下の角。 */
    val bottomStart: Double = 0.0,
    /** 書き終わり側の下の角。 */
    val bottomEnd: Double = 0.0,
) {
    /** 4 つの角が同じ半径か。 */
    public val isUniform: Boolean get() = topStart == topEnd && topStart == bottomStart && topStart == bottomEnd

    /**
     * 幅 [width]・高さ [height] の枠に収めた半径（仕様 12 節）。負・NaN・無限の角と、負・NaN の大きさは 0 とみなす。
     *
     * 書き始め側の上下の和が短い辺を超えたらその 2 つを同じ比で縮め、書き終わり側も同じに縮め（Compose の
     * `RoundedCornerShape` と同じ）、まだ上・下の辺の長さを超える組が残れば 4 つを同じ比で縮める（Skia の角丸と同じ）。
     * 4 つ同じ値なら短い辺の半分まで。Swift の `SduiCornerRadii.fitted(width:height:)` と同じ。
     */
    public fun fitted(width: Double, height: Double): SduiCornerRadii {
        fun corner(value: Double): Double = if (value.isFinite() && value >= 0) value else 0.0
        fun length(value: Double): Double = if (value >= 0) value else 0.0
        val w = length(width)
        val h = length(height)
        var ts = corner(topStart)
        var te = corner(topEnd)
        var bs = corner(bottomStart)
        var be = corner(bottomEnd)
        val shorter = minOf(w, h)
        if (ts + bs > shorter) {
            val scale = shorter / (ts + bs)
            ts *= scale
            bs *= scale
        }
        if (te + be > shorter) {
            val scale = shorter / (te + be)
            te *= scale
            be *= scale
        }
        var scale = 1.0
        if (ts + te > w) scale = minOf(scale, w / (ts + te))
        if (bs + be > w) scale = minOf(scale, w / (bs + be))
        return SduiCornerRadii(ts * scale, te * scale, bs * scale, be * scale)
    }

    public companion object {
        /** 4 つの角が同じ半径。 */
        public fun all(radius: Double): SduiCornerRadii = SduiCornerRadii(radius, radius, radius, radius)
    }
}

/** 枠線。 */
@SduiRendererApi
public data class SduiBorder(
    /** 線の太さ（pt / dp）。JSON で省略すると 1。 */
    val width: Double,
    /** 線の色。 */
    val color: SduiColor,
)

/**
 * 描く位置のずらし（仕様 12 節の `offset`。pt / dp）。並びの中の大きさ・位置は変えず、描く所・押せる所・読み上げの枠だけを
 * 動かす。Swift の `SduiOffset` と同じ。
 */
@SduiRendererApi
public data class SduiOffset(
    /** 横のずらし。正は書き終わり側（日本語・英語では右）。 */
    val x: Double = 0.0,
    /** 縦のずらし。正は下。 */
    val y: Double = 0.0,
) {
    public companion object {
        /** `x`・`y` の絶対値の上限（`shadow` の `x`・`y` と同じ）。 */
        public const val MAX_VALUE: Double = 1_000.0
    }
}

/**
 * `stack` の中の置き場所を割合で書いたもの（仕様 12 節の `stackAlignment` の `{x, y}`）。子の真ん中を、`stack` の幅の [x]・高さの [y] の
 * 所に置く。写真の中の場所を指すので、書字方向によらず [x] は左から。Swift の `SduiStackPoint` と同じ。
 */
@SduiRendererApi
public data class SduiStackPoint(
    /** 左からの割合（0〜1）。 */
    val x: Double = 0.5,
    /** 上からの割合（0〜1）。 */
    val y: Double = 0.5,
)

/** 枠の外側に落とす影（仕様 12 節の `shadow`）。数の意味は Figma のドロップシャドウ（CSS の `box-shadow`）と同じ。 */
@SduiRendererApi
public data class SduiShadow(
    /** 影の色。JSON で省略すると `#00000040`（25% の黒）。 */
    val color: SduiColor = DEFAULT_COLOR,
    /** ぼかし（pt / dp。0〜100）。ガウスぼかしの標準偏差はこの半分。JSON で省略すると 4。 */
    val blur: Double = 4.0,
    /** 横のずらし（pt / dp。-1000〜1000）。正で書き終わり側（日本語・英語では右）。JSON で省略すると 0。 */
    val x: Double = 0.0,
    /** 縦のずらし（pt / dp。-1000〜1000）。正で下。JSON で省略すると 4。 */
    val y: Double = 4.0,
) {
    public companion object {
        /** JSON で `color` を省略したときの色（Figma のドロップシャドウの既定と同じ）。 */
        public val DEFAULT_COLOR: SduiColor = SduiColor(0, 0, 0, 0x40)

        /** `blur` の上限。 */
        internal const val MAX_BLUR: Double = 100.0

        /** `x`・`y` の絶対値の上限。 */
        internal const val MAX_OFFSET: Double = 1_000.0
    }
}
