package io.github.flockstead.sdui.compose

import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.unit.dp
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.component.SduiAxis
import io.github.flockstead.sdui.core.component.SduiComponent
import io.github.flockstead.sdui.core.document.SduiNode
import io.github.flockstead.sdui.core.style.SduiStyle

/*
 * 並べ方が描いている間に替わりうる row・column。Compose は、違う並べ方（`Column`・[SduiHuggingLinear]・[SduiWrapLayout]）の中に置いた子を
 * 別のものとして作り直すので、入力欄のフォーカス（キーボード）・中のスクロールの位置が消え、onAppear がもう一度走る。
 * ここでは 1 つの置き場所に、測り方だけを替えて描く。
 */

/** [key] を `props` に書いたか（値でなく書き方を見る。描いている間に替わらない）。 */
internal fun SduiNode.writes(key: String): Boolean = (props as? JsonValue.Object)?.fields?.containsKey(key) == true

/** 折り返すかが、式の値で替わりうるか（交わる向きの長さが替わりうるものは [switchesStyle]）。 */
internal val SduiNode.mayWrap: Boolean get() = switchesStyle(null, "wrap")

/** 折り返すかが替わりうる `row`。[children] に、今の並べ方の子の置き場所を渡す。 */
@Composable
internal fun SduiRearrangingRow(
    modifier: Modifier,
    row: SduiComponent.Row,
    style: SduiStyle,
    unbounded: Boolean,
    children: @Composable (SduiChildSlot) -> Unit,
) {
    val linear = rememberHuggingPolicy(SduiAxis.HORIZONTAL, row.spacing.dp, verticalAlignment = row.alignment.vertical)
    val wrapped = rememberWrapPolicy(row.spacing.dp, row.lineSpacing.dp, row.alignment, row.lineAlignment, row.minColumnWidth)
    val slot = if (row.wrap) {
        SduiChildSlot(null, null, inWrappableRow = true)
    } else {
        SduiChildSlot(
            SduiMainShare.InHugging, SduiAxis.HORIZONTAL, row.contentAlignment, unbounded,
            hugsCross = style.leavesCross(SduiAxis.HORIZONTAL), inRow = true, inWrappableRow = true,
        )
    }
    Layout({ children(slot) }, modifier, if (row.wrap) wrapped else linear)
}

/** 折り返すかが替わりうる `row` のすぐ中の `column`（[inRow] は、今は折り返さない `row` か）。 */
@Composable
internal fun SduiRearrangingColumn(
    modifier: Modifier,
    column: SduiComponent.Column,
    style: SduiStyle,
    inRow: Boolean,
    unbounded: Boolean,
    children: @Composable (SduiChildSlot) -> Unit,
) {
    val linear = rememberHuggingPolicy(SduiAxis.VERTICAL, column.spacing.dp, horizontalAlignment = column.alignment.horizontal)
    val slot = SduiChildSlot(
        SduiMainShare.InHugging, SduiAxis.VERTICAL, column.contentAlignment, unbounded,
        hugsCross = inRow && style.leavesCross(SduiAxis.VERTICAL),
    )
    Layout({ children(slot) }, modifier, linear)
}
