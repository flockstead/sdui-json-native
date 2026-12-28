package io.github.flockstead.sdui.core.component

import io.github.flockstead.sdui.core.SduiRendererApi

/**
 * `list`・`grid` の項目のうち、`template` の `visible` が真で描くもの（仕様 14.1 節）。隠した項目は並びから外すので、
 * 描く並びと、端に近づいたか（`onEndReached`・`onStartReached`）を数える添字をここで決める。
 * 表は `schema/samples/lists/shown.json`。Swift の同じ名前の型と同じ。
 */
@SduiRendererApi
public class SduiShownItems(
    count: Int,
    /** 隠した項目の番号。範囲の外の番号は無いものとみなす。 */
    hidden: Set<Int> = emptySet(),
) {
    /** 隠したものを含めた項目の数（負の数は 0 とみなす）。 */
    public val count: Int = maxOf(0, count)

    /** 描く項目の番号（並びの順）。 */
    public val indices: List<Int> = (0 until this.count).filter { it !in hidden }

    /** 番号 → 描く並びの中の位置。何も隠していなければ `null`（番号のまま）。 */
    private val places: Map<Int, Int>? =
        if (indices.size == this.count) null else HashMap<Int, Int>().also { map -> indices.forEachIndexed { place, index -> map[index] = place } }

    private fun place(index: Int): Int? = if (places == null) index.takeIf { it in 0 until count } else places[index]

    /** 番号 [index] の項目を描くか。 */
    public fun isShown(index: Int): Boolean = place(index) != null

    /** 末尾に近いかを数える添字（描いている項目だけを末尾から数える。末尾の項目が `count - 1`）。描かない項目は `null`。 */
    public fun endIndex(index: Int): Int? = place(index)?.let { count - indices.size + it }

    /** 先頭に近いかを数える添字（描いている項目だけを先頭から数える）。描かない項目は `null`。 */
    public fun startIndex(index: Int): Int? = place(index)
}
