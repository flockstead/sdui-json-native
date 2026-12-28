package io.github.flockstead.sdui.compose

import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.wrapContentHeight
import androidx.compose.foundation.layout.wrapContentWidth
import androidx.compose.runtime.Immutable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.LayoutDirection
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.component.SduiAxis
import io.github.flockstead.sdui.core.document.SduiNode
import io.github.flockstead.sdui.core.style.SduiStackPoint
import io.github.flockstead.sdui.core.style.SduiStyle
import io.github.flockstead.sdui.core.style.SduiTheme
import kotlin.math.roundToInt

/**
 * 残りを分け合う子に付ける、並べ方ごとの印の作り方。描き直しで同じ値と比べられるよう、関数でなく値で持つ。
 * [Immutable] が無いと、Compose は [SduiChildSlot] を値で比べず、親を描き直すたびに子孫を全部描き直す。
 */
@Immutable
internal sealed interface SduiMainShare {
    /**
     * 残りを比 [weight] で分ける印。[capped] なら、分けた長さより短くてよい（主軸に `maxWidth` / `maxHeight` のある子。余りはほかの子に
     * 配らない）。
     */
    fun modifier(weight: Float, capped: Boolean): Modifier

    /** Compose の `Column` の中。[fill] が偽なら、どの子も分けた長さより短くてよい（下から出るシートの中身）。 */
    data class InColumn(val scope: ColumnScope, val fill: Boolean = true) : SduiMainShare {
        override fun modifier(weight: Float, capped: Boolean): Modifier = with(scope) { Modifier.weight(weight, fill = fill && !capped) }
    }

    /** [SduiHuggingLinear]・[SduiFitLinear]・[SduiFirstFitView] の中。 */
    data object InHugging : SduiMainShare {
        override fun modifier(weight: Float, capped: Boolean): Modifier = Modifier.huggingWeight(weight, capped)
    }

    /** もう分けた長さの枠の中（出入りの動きの枠）。枠いっぱいに描く [modifier] をそのまま付ける。 */
    data class Filling(val modifier: Modifier) : SduiMainShare {
        override fun modifier(weight: Float, capped: Boolean): Modifier = modifier
    }
}

/**
 * すぐ中の子が `stackAlignment` を持ちうるか。式の値では決めず、書いた JSON とテーマから見る（SwiftUI と同じ）。部品を使う子は、
 * パースで展開した部品の `body` の props を持つので、同じ見方で足りる。
 */
internal fun SduiNode.mayPlaceChildren(theme: SduiTheme?): Boolean {
    val styled = theme?.styles?.values?.any { it["stackAlignment"] != null } == true
    val placed = if (repeatsTemplate) listOfNotNull(slots["template"]) else children
    return placed.any { child ->
        val props = (child.props as? JsonValue.Object)?.fields.orEmpty()
        props["stackAlignment"] != null || (styled && (props["style"] != null || theme.defaults[child.type]?.isNotEmpty() == true))
    }
}

/** 子の真ん中を、`stack` の幅と高さの割合の所に置く（`stackAlignment` の `{x, y}`。仕様 12 節）。書字方向によらず左から数える。 */
internal data class SduiStackPointAlignment(val point: SduiStackPoint) : Alignment {
    override fun align(size: IntSize, space: IntSize, layoutDirection: LayoutDirection): IntOffset = IntOffset(
        (space.width * point.x - size.width / 2.0).roundToInt(),
        (space.height * point.y - size.height / 2.0).roundToInt(),
    )
}

/** `stack` より大きい子を、`stack` の大きさの枠の中で置く場所。割合なら、枠の真ん中が割合の所に来るので、枠の中では真ん中。 */
internal fun Alignment?.withinFrame(otherwise: Alignment): Alignment = if (this is SduiStackPointAlignment) Alignment.Center else this ?: otherwise

/** 残りを分ける比（`weight`。書かなければ 1）。 */
internal val SduiStyle.shareWeight: Float
    get() = (weight ?: 1.0).toFloat()

/**
 * 親が子に渡す、主軸の伸び方（仕様 12・13 節）。`column` / `row` の中では、`spacer`・`scroll`・主軸の `fill` の子が
 * ほかの子を測った残りを `weight` の比で分ける（[share]）。それ以外（`stack`・`scroll` の中・ルート）では
 * [share] は `null` で、`spacer` は最小の長さだけを取る。[axis] は親が並べる向き（無ければ `null`）。
 * [overflow] は、固定の大きさの子が親より大きいときに置く場所（親の `column`・`row`・`stack` の揃え。それ以外は左上）。
 */
internal data class SduiChildSlot(
    val share: SduiMainShare?,
    val axis: SduiAxis?,
    val overflow: Alignment = Alignment.TopStart,
    /** 親の主軸の大きさに上限が無い（外側の `scroll` の向きで、固定の大きさが無い）。 */
    val mainUnbounded: Boolean = false,
    /**
     * 親が交わる向きの長さの無い並べ方（`height` の無い `row`・`row` の直接の子で `width` の無い `column`）を
     * [SduiHuggingLinear] で並べている。[share] はその並べ方の印で、交わる向きをほかの子に合わせる子（[followsCrossAxis]）は印を足す。
     */
    val hugsCross: Boolean = false,
    /**
     * 親が `row` か（横の `scroll`・`marquee` では偽）。`row` の直接の子で `width` の無い `column` だけが、幅をほかの子に合わせる子で
     * 広がらない並べ方になる（仕様 13 節「縦横を入れ替えた形」）。
     */
    val inRow: Boolean = false,
    /** 親が、折り返すかを式で書いた `row` か（[inRow] が描いている間に替わりうる。[SduiRearrangingRow]）。 */
    val inWrappableRow: Boolean = false,
    /**
     * 枠の大きさを決めるスタイル（[ownsFrame]）の無い `async` が、スロットの中身にそのまま渡す自分の飾り（測る外枠・読み上げ・scroll の目印と、
     * 背景・枠線などの見た目のスタイル。async は押す操作を持たない。仕様 14.2 節）。
     * 中身は親の並びに直に置いたように大きさを決めるので、`async` は自分の枠を持たない。代わりに中身の外側にこれを掛ける。
     */
    val around: Modifier = Modifier,
    /** 親が `stack` なら、その重ねる並べ方（すぐ中の子が `stackAlignment` で自分の置き場所を決める。仕様 12 節）。 */
    val stack: BoxScope? = null,
) {
    /** 親の `stack` の中での置き場所（[style] の `stackAlignment`。割合なら [SduiStackPointAlignment]）。`stack` の子でないか、書いていなければ `null`。 */
    fun placeInStack(style: SduiStyle): Alignment? = if (stack == null) null else style.stackPoint?.let(::SduiStackPointAlignment) ?: style.stackAlignment?.alignment

    /** `stack` の中の置き場所 [place] を親へ伝える印（無ければ `stack` の揃え）。 */
    fun stackMark(place: Alignment?): Modifier = if (stack == null || place == null) Modifier else with(stack) { Modifier.align(place) }

    companion object {
        val NONE: SduiChildSlot = SduiChildSlot(null, null)
    }
}

/**
 * 残りを分け合う子に `aspectRatio` があるとき、分けた長さの枠の先頭に、比で決まる大きさのまま置く（仕様 13 節。SwiftUI と同じ）。
 * 並べ方は分けた長さちょうどを渡すので、これが無いと比が効かず、枠いっぱいに伸びる。主軸の大きさを書いた子は、その大きさの中で比を決める。
 */
internal fun ratioSlack(style: SduiStyle, axis: SduiAxis?): Modifier = when {
    style.aspectRatio == null -> Modifier
    axis == SduiAxis.VERTICAL && style.height == null -> Modifier.wrapContentHeight(Alignment.Top)
    axis == SduiAxis.HORIZONTAL && style.width == null -> Modifier.wrapContentWidth(Alignment.Start)
    else -> Modifier
}
