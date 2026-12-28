package io.github.flockstead.sdui.core.testing

/**
 * 無い id [target] に近い id を 3 つまで、辞書の順（UTF-16 の並び）に返す。近いのは、`/` の前の頭（部品を使う側の id）と
 * 同じもの、最後の区切りが同じもの、小文字にしてコードポイントで 2 つ以内の書き換えで同じになるもの。
 */
internal fun screenTestNearIds(target: String, ids: Collection<String>): List<String> {
    val parts = target.split("/")
    val head = parts.first()
    val last = parts.last()
    val lower = codePointsOf(target.lowercase())
    return ids.toSet().filter { id ->
        id != target && (id == head || id.split("/").last() == last || idEditDistance(codePointsOf(id.lowercase()), lower) <= 2)
    }.sorted().take(3)
}

private fun codePointsOf(s: String): IntArray = s.codePoints().toArray()

/** コードポイントの並びの編集の距離（長さが 3 以上違えば 3）。 */
private fun idEditDistance(a: IntArray, b: IntArray): Int {
    if (kotlin.math.abs(a.size - b.size) > 2) return 3
    var row = IntArray(b.size + 1) { it }
    for (i in 1..a.size) {
        val next = IntArray(b.size + 1)
        next[0] = i
        for (j in 1..b.size) next[j] = minOf(row[j] + 1, next[j - 1] + 1, row[j - 1] + if (a[i - 1] == b[j - 1]) 0 else 1)
        row = next
    }
    return row[b.size]
}
