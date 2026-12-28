package io.github.flockstead.sdui.compose

import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.ProgressBarRangeInfo
import androidx.compose.ui.semantics.progressBarRangeInfo
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.component.SduiAsyncPhase
import io.github.flockstead.sdui.core.data.SduiDataScope
import io.github.flockstead.sdui.core.document.SduiNode
import io.github.flockstead.sdui.core.style.SduiStyle

/**
 * `async`（仕様 14.2 節）: `data.<source>` から描くスロットを決める。`loading` / `error` のスロットが無ければ
 * アプリの既定のプレースホルダ（無ければ `loading` はくるくる、`error` は何も描かない）。
 * `content` が無いのはパースの問題（報告済み）なので何も描かない。
 *
 * 状態ごとに別のノードとして描く（`content` に替わったら `onAppear` が実行され、`loading` 側の状態は引き継がない）。
 */
@Composable
internal fun SduiAsyncView(
    node: SduiNode,
    location: String,
    locals: Map<String, JsonValue>,
    itemKeys: List<String>,
    context: SduiRenderContext,
    /** `source` を引く範囲（`async` の場所の範囲。自分の data は子孫だけに見えるので、外側。仕様 11.1 節）。 */
    sourceScope: SduiDataScope,
    style: SduiStyle,
    slot: SduiChildSlot,
    modifier: Modifier,
    /**
     * 枠の大きさを決めるスタイルが無いときに中身の外側に掛ける、`async` の飾り（測る外枠・読み上げ・scroll の目印と、背景・枠線などの
     * 見た目のスタイル。[SduiChildSlot.around]）。
     */
    decoration: Modifier,
) {
    // その名前のデータソースが変わったら、ここ（状態のスロットの選び直し）を描き直す。Store を直に読むので、呼んだ側の再コンポーズ
    // （引数が変わること）には頼らない（仕様 2.2 節）。
    if (!node.dataReads.isEmpty) context.model.dataRevisions.read(node.dataReads)
    // 名前はコアの target で引く（コードポイントの完全一致。Swift と同じ）。
    val target = node.fields["source"]?.stringValue?.let { sourceScope.target(it) }
    val phase = SduiAsyncPhase.of(target?.let { context.model.store.value(it.path) })
    val slotNode = node.slots[phase.rawValue]
    key(phase) {
        when {
            // 高さを合わせる判定は row のすぐ中の子だけ（仕様 14.4 節）。async の中の山には渡さない。
            // 枠の大きさを決めるスタイル（[ownsFrame]）が無ければ、async は自分の枠を持たず、中身は親の並びに直に置いたように
            // 大きさを決める（背景・枠線などの見た目は [decoration] に入っていて、中身の外枠に描く。仕様 14.2 節）。
            // あれば、そのスタイルの枠で包む（Swift の ZStack と同じ）。
            slotNode != null -> if (style.ownsFrame) {
                Box(modifier) { SduiNodeView(slotNode, "$location.${phase.rawValue}", locals, itemKeys, context) }
            } else {
                SduiNodeView(slotNode, "$location.${phase.rawValue}", locals, itemKeys, context, slot.copy(hugsCross = false, inRow = false, around = decoration))
            }
            phase == SduiAsyncPhase.CONTENT -> Unit
            else -> {
                val placeholder = context.asyncPlaceholder
                if (placeholder != null) {
                    val model = context.model
                    val source = node.fields["source"]?.stringValue
                    val retry = remember(model, source, sourceScope) {
                        { if (source != null) model.data.retry(source, sourceScope) }
                    }
                    Box(modifier) { placeholder(phase, retry) }
                } else if (phase == SduiAsyncPhase.LOADING) {
                    Box(modifier) { SduiSpinner() }
                }
            }
        }
    }
}

/**
 * 項目の無い `list`・`grid`・`pager` の `empty` を描く。スタイルによらず、囲むノードの [modifier]（`id` の枠・読み上げ・タップ・
 * `padding`）を付けた枠で包む（SwiftUI では囲むノードの修飾が `empty` の外に付くのと同じ）。
 * スタイルが既定でも修飾を捨てない。親の並びの印は渡さない。残りを分け合うか（自分か empty の主軸が fill）は囲むノードが決め、
 * その weight は [modifier] に入っている（仕様 14 節。swipeCards の #481 と同じ形）。
 * 小さい `empty` は左上に置く（SwiftUI の既定の並べ方と同じ）。
 */
@Composable
internal fun EmptySlot(
    child: SduiNode,
    location: String,
    locals: Map<String, JsonValue>,
    itemKeys: List<String>,
    context: SduiRenderContext,
    modifier: Modifier,
) {
    Box(modifier) { SduiNodeView(child, location, locals, itemKeys, context) }
}

/** 既定の読み込み中の表示。Material に依存しないので自分で描く（弧が回る。色はアプリの強調の色 [LocalSduiAccentColor]、無ければ灰色）。 */
@Composable
internal fun SduiSpinner() {
    val color = sduiAccent() ?: SPINNER_COLOR
    val transition = rememberInfiniteTransition(label = "spinner")
    val angle by transition.animateFloat(
        initialValue = 0f,
        targetValue = 360f,
        animationSpec = infiniteRepeatable(tween(SPIN_MILLIS, easing = LinearEasing), RepeatMode.Restart),
        label = "angle",
    )
    Canvas(
        Modifier
            .size(SPINNER_SIZE.dp)
            .semantics { progressBarRangeInfo = ProgressBarRangeInfo.Indeterminate },
    ) {
        ring(color, angle, SPINNER_SWEEP, SPINNER_STROKE.dp.toPx())
    }
}

private const val SPIN_MILLIS = 900
private const val SPINNER_SIZE = 20
private const val SPINNER_STROKE = 2
private const val SPINNER_SWEEP = 270f
private val SPINNER_COLOR = Color.Gray
