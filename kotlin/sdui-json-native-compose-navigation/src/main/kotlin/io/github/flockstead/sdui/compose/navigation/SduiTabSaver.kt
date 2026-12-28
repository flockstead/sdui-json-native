package io.github.flockstead.sdui.compose.navigation

import android.util.Log
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.saveable.Saver
import io.github.flockstead.sdui.core.SduiStateSnapshot
import io.github.flockstead.sdui.core.document.SduiTabNavigation

/**
 * 選んでいるタブと、タブごとの履歴の保存の形。`[並びの印, selected, タブ 0 の履歴, タブ 1 の履歴, …]`（履歴は [saveStack] の形）。
 * 履歴の大きさの上限は、全部のタブで [SduiStateSnapshot.MAX_BYTES] を分け合う（保存の合計を 1 画面ぶんに抑える）。
 * 読めない・並びの印やタブの数が合わないものは、ログに残して初めからにする。
 */
internal fun tabsSaver(roots: List<SduiTabNavigation.Root>, generation: Int): Saver<SduiTabNavigation, ArrayList<Any>> =
    Saver(
        save = { tabs ->
            val each = SduiStateSnapshot.MAX_BYTES / tabs.stacks.size.coerceAtLeast(1)
            ArrayList<Any>().apply {
                add(generation)
                add(tabs.selected)
                tabs.stacks.forEach { add(saveStack(it, maxBytes = each)) }
            }
        },
        restore = { saved ->
            val sameShape = saved.firstOrNull() == generation
            val selected = saved.getOrNull(1) as? Int
            val stacks = saved.drop(2).map { item -> (item as? List<*>)?.filterNotNull()?.let(::restoreStack) }
            val restored =
                if (sameShape && selected != null && stacks.all { it != null }) {
                    SduiTabNavigation.restore(roots, stacks.filterNotNull(), selected)
                } else {
                    null
                }
            restored ?: null.also { Log.w(LOG_TAG, "could not restore the tabs; starting from the initial tab") }
        },
    )
