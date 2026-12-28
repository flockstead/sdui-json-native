package io.github.flockstead.sdui.compose

import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.items
import androidx.compose.runtime.Composable
import androidx.compose.runtime.key
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.component.SduiListEntry
import io.github.flockstead.sdui.core.component.SduiSwipeSide
import io.github.flockstead.sdui.core.document.SduiMenuItem
import io.github.flockstead.sdui.core.document.SduiNode
import io.github.flockstead.sdui.core.document.SduiSwipeActions

/**
 * 払える行（[SduiSwipeRow]）。見出しは行と同じく、読む `state`・`env`・画面の `data` を今の値にして評価する（変わると描き直す）。
 * ボタンの `onTap` のゲートのキー・報告の場所は行の `swipeActions.<側>.<i>.onTap`（Swift と同じ）。
 */
@Composable
internal fun SwipeableRow(
    template: SduiNode,
    actions: SduiSwipeActions,
    coordinator: SduiSwipeCoordinator,
    entry: SduiListEntry,
    location: String,
    locals: Map<String, JsonValue>,
    itemKeys: List<String>,
    context: SduiRenderContext,
) {
    val rowLocation = "$location.template"
    val rowLocals = locals + entry.locals
    val keys = itemKeys + entry.key
    // 見出しは行と同じく、読む state・env・画面の data が変わったら描き直し、今の値で評価する（報告の場所は menu と同じ形）。
    val fresh = context.refreshing(context.model.document.readsNow && template.readsNow, template.stateReads, template.dataReads, template.envReads)
    val scope = fresh.scope.adding(rowLocals)
    fun titles(items: List<SduiMenuItem>, side: SduiSwipeSide): List<String> =
        items.mapIndexed { i, item -> item.title(scope, context.report, "$rowLocation.swipeActions.${side.rawValue}.$i") }
    SduiSwipeRow(
        actions = actions,
        rowKey = entry.key,
        rowLocation = rowLocation,
        titles = SwipeTitles(titles(actions.leading, SduiSwipeSide.LEADING), titles(actions.trailing, SduiSwipeSide.TRAILING)),
        coordinator = coordinator,
        select = { side, index ->
            val items = if (side == SduiSwipeSide.LEADING) actions.leading else actions.trailing
            val list = items.getOrNull(index)?.onTap
            if (list != null && !list.isEmpty) {
                val event = "swipeActions.${side.rawValue}.$index.onTap"
                context.model.events.trigger(list, "$rowLocation.$event", gateKey(rowLocation, keys, event), context.starting(rowLocals), context.runner)
            }
        },
    ) {
        SduiNodeView(template, rowLocation, rowLocals, keys, context)
    }
}
