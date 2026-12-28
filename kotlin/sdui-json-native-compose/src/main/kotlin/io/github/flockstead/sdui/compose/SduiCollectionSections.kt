package io.github.flockstead.sdui.compose

import io.github.flockstead.sdui.core.component.SduiListEntry
import io.github.flockstead.sdui.core.component.SduiListSection
import io.github.flockstead.sdui.core.component.SduiShownItems

/** 区切った項目のひとかたまり。[header] は見出しを描く項目（値の無いかたまりは `null`）。[rows] は全部の項目が隠れていれば空。 */
internal class SectionGroup(val header: SduiListEntry?, val rows: List<SduiListEntry>) {
    /** Lazy の並びの要素の数（見出しも 1 つの要素）。 */
    val size: Int get() = rows.size + (if (header != null) 1 else 0)
}

/** [entries] を [sections] で区切る（範囲外の添字は念のため除く。添字はコアが同じ項目から作る）。[shown] に無い項目は行から外す。 */
internal fun sectionGroups(sections: List<SduiListSection>, entries: List<SduiListEntry>, shown: SduiShownItems): List<SectionGroup> =
    sections.mapNotNull { section ->
        val rows = section.rows.mapNotNull(entries::getOrNull)
        if (rows.isEmpty()) null else SectionGroup(section.header?.let(entries::getOrNull), rows.filter { shown.isShown(it.index) })
    }

/** 項目のキーから、Lazy の並び（見出しを含む）の中の位置を引く表。区切らないなら空（項目の番号のまま）。 */
internal fun lazyIndices(groups: List<SectionGroup>, entries: List<SduiListEntry>): Map<String, Int> {
    if (groups.isEmpty()) return emptyMap()
    val result = HashMap<String, Int>(entries.size)
    var position = 0
    groups.forEach { group ->
        if (group.header != null) position += 1
        group.rows.forEach { entry ->
            result[entry.key] = position
            position += 1
        }
    }
    return result
}
