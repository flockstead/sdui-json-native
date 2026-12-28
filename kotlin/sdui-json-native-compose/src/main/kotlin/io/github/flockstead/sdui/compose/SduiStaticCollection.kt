package io.github.flockstead.sdui.compose

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.runtime.key
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import io.github.flockstead.sdui.core.component.SduiAlignment
import io.github.flockstead.sdui.core.component.SduiAxis
import io.github.flockstead.sdui.core.component.SduiListEntry

/** 並びに描く頭・末尾・項目・区切りと、その描き方。[groups] が空なら区切らずに [entries] を並べる。 */
internal class CollectionParts(
    val head: (@Composable () -> Unit)?,
    val foot: (@Composable () -> Unit)?,
    val entries: List<SduiListEntry>,
    val groups: List<SectionGroup>,
    val section: @Composable (SduiListEntry) -> Unit,
    val entry: @Composable (SduiListEntry) -> Unit,
)

/**
 * スクロールさせずに全部を並べる（Lazy の並びで描けない所。[canBeLazy]）。区切りの見出しは貼り付けずに描く（SwiftUI と同じ）。
 * [boundedWidth] は幅に上限があるか。
 */
@Composable
internal fun StaticCollection(
    layout: SduiCollectionLayout,
    parts: CollectionParts,
    padding: PaddingValues,
    boundedWidth: Boolean,
) {
    val gap = Arrangement.spacedBy(layout.spacing.dp)
    if (layout is SduiCollectionLayout.List && layout.axis == SduiAxis.HORIZONTAL) {
        Row(Modifier.padding(padding), horizontalArrangement = gap, verticalAlignment = Alignment.Top) {
            parts.head?.invoke()
            parts.entries.forEach { key(it.key) { parts.entry(it) } }
            parts.foot?.invoke()
        }
        return
    }
    Column(Modifier.padding(padding), verticalArrangement = gap, horizontalAlignment = Alignment.Start) {
        parts.head?.invoke()
        if (layout is SduiCollectionLayout.Grid) {
            StaticGridRows(layout, parts, boundedWidth)
        } else if (parts.groups.isNotEmpty()) {
            parts.groups.forEach { group ->
                group.header?.let { key("h" + it.key) { parts.section(it) } }
                group.rows.forEach { key("r" + it.key) { parts.entry(it) } }
            }
        } else {
            parts.entries.forEach { key(it.key) { parts.entry(it) } }
        }
        parts.foot?.invoke()
    }
}

/** スクロールしない `grid` の行。幅に上限があれば列の幅をそろえる。無ければ（等分できないので）中身の幅のまま並べる。 */
@Composable
private fun StaticGridRows(layout: SduiCollectionLayout.Grid, parts: CollectionParts, boundedWidth: Boolean) {
    if (boundedWidth && layout.minColumnWidth != null) {
        // 列の数を幅から決める。升は列の幅いっぱい（欠けた最後の行も同じ幅）。
        SduiWrapLayout(
            Modifier,
            layout.spacing.dp,
            layout.spacing.dp,
            SduiAlignment.START,
            minColumnWidth = layout.minColumnWidth,
            limitsColumnsToChildren = false,
        ) {
            parts.entries.forEach { entry -> key(entry.key) { Box(Modifier.fillMaxWidth()) { parts.entry(entry) } } }
        }
        return
    }
    val columns = layout.fixedColumns
    parts.entries.chunked(columns).forEach { row ->
        Row(horizontalArrangement = Arrangement.spacedBy(layout.spacing.dp), verticalAlignment = Alignment.Top) {
            row.forEach { entry ->
                key(entry.key) { Box(if (boundedWidth) Modifier.weight(1f) else Modifier) { parts.entry(entry) } }
            }
            // 最後の行が欠けても、1 列の幅は同じにする。
            if (boundedWidth) repeat(columns - row.size) { Box(Modifier.weight(1f)) }
        }
    }
}
