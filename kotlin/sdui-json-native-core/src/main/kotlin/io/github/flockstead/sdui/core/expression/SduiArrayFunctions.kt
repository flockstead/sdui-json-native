package io.github.flockstead.sdui.core.expression

import io.github.flockstead.sdui.core.JsonPath
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.component.SduiComponent
import io.github.flockstead.sdui.core.valueAt
import kotlin.math.abs
import kotlin.math.floor

/**
 * 配列を作り替える組み込み関数（仕様 5.4 節）。どれも新しい配列を返し、元の値は変えません。
 *
 * 1 つ目の引数の `null` は空の配列として読みます（まだ書いていない `state` に足せるように）。
 * 配列でも `null` でもない値・添字に整数でない値を渡したときは、ほかの関数と同じく報告なしで `null`。
 * 結果の要素数の上限は [MAX_COUNT]（`list` の項目の上限と同じ）。足して超えたら評価器が `null` にして報告します。
 */
internal object SduiArrayFunctions {
    /** 結果の配列の要素数の上限。 */
    const val MAX_COUNT: Int = SduiComponent.List.MAX_ITEMS

    /**
     * 結果が上限を超えて、しかも引数のどの配列よりも長い（足したことで超えた）か。
     *
     * もとから上限を超える配列（サーバの JSON から入りうる）に `remove`・`move`・`slice`・`filter`・`sortBy` を使っても、
     * `null` にして `setState` で一覧を消さないように、増えない結果には上限をかけない。
     */
    fun exceedsLimit(count: Int, args: List<JsonValue>): Boolean {
        if (count <= MAX_COUNT) return false
        val longest = args.maxOfOrNull { (it as? JsonValue.Array)?.items?.size ?: 0 } ?: 0
        return count > longest
    }

    val TABLE: Map<String, (List<JsonValue>) -> JsonValue> = mapOf(
        "append" to ::append,
        "remove" to ::remove,
        "toggle" to ::toggle,
        "concat" to ::concat,
        "slice" to ::slice,
        "move" to ::move,
        "filter" to ::filter,
        "sortBy" to ::sortBy,
        "every" to ::every,
        "some" to ::some,
        "sum" to ::sum,
        "split" to ::split,
        "pick" to ::pick,
        "pluck" to ::pluck,
        "indexOf" to ::indexOf,
        "range" to ::range,
        "keys" to ::keys,
        "values" to ::values,
    )

    /** 長すぎる結果を報告するので、評価器が直接扱う関数（[join]）。 */
    const val JOIN: String = "join"

    /**
     * `join(a, 区切り)`・`join(a, 区切り, 'path')`: 要素（`path` があれば、その中の `path` の値）を、間に区切りを入れてつないだ文字列。
     *
     * 要素は `${}` の埋め込みと同じ形で文字にし、`null`（パスが無いものも）は飛ばす。空の配列・`null` は空文字。
     * 結果が [SduiTemplate.MAX_LENGTH]（UTF-16）を超えるなら Kotlin の `null`（評価器が `evaluationStepLimit` を報告して `null` にする）。
     */
    fun join(args: List<JsonValue>): JsonValue? {
        if (args.size != 2 && args.size != 3) return JsonValue.Null
        val a = items(args[0]) ?: return JsonValue.Null
        val separator = (args[1] as? JsonValue.Str)?.value ?: return JsonValue.Null
        val path = if (args.size == 3) (args[2] as? JsonValue.Str)?.let { JsonPath.parse(it.value) } ?: return JsonValue.Null else null
        val out = StringBuilder()
        var first = true
        for (element in a) {
            val value = if (path == null) element else key(element, path)
            if (value == JsonValue.Null) continue
            val piece = SduiTemplate.embed(value)
            if (out.length + piece.length + (if (first) 0 else separator.length) > SduiTemplate.MAX_LENGTH) return null
            if (!first) out.append(separator)
            out.append(piece)
            first = false
        }
        return JsonValue.Str(out.toString())
    }

    /**
     * `split(s, 区切り)`: `s` を区切りの所で前から分けた文字列の配列（`join` の逆。UTF-16 のコード単位で探し、正規化しない）。
     *
     * 区切りが無ければ `s` 1 つ、端や続いた区切りの間は空文字。文字列でない・区切りが空文字なら `null`。
     * [MAX_COUNT] を超えたら、評価器が捨てるので 1 つ超えた所で分けるのをやめる。
     */
    private fun split(args: List<JsonValue>): JsonValue {
        if (args.size != 2) return JsonValue.Null
        val s = (args[0] as? JsonValue.Str)?.value ?: return JsonValue.Null
        val separator = (args[1] as? JsonValue.Str)?.value?.takeIf { it.isNotEmpty() } ?: return JsonValue.Null
        val out = ArrayList<JsonValue>()
        var i = 0
        SduiBuiltinFunctions.forEachMatch(s, separator) { j ->
            out += JsonValue.Str(s.substring(i, j))
            i = j + separator.length
            out.size < MAX_COUNT
        }
        out += JsonValue.Str(s.substring(i))
        return JsonValue.Array(out)
    }

    /** `keys(o)`: オブジェクトのキーの配列。キーは UTF-16 のコード単位の順（JSON のオブジェクトは順番を持たないので、`sortBy` と同じ比べ方で並べる）。 */
    private fun keys(args: List<JsonValue>): JsonValue {
        val fields = (if (args.size == 1) fields(args[0]) else null) ?: return JsonValue.Null
        return JsonValue.Array(fields.keys.sorted().map { JsonValue.Str(it) })
    }

    /** `values(o)`: オブジェクトの値の配列。並びは `keys(o)` と同じ。 */
    private fun values(args: List<JsonValue>): JsonValue {
        val fields = (if (args.size == 1) fields(args[0]) else null) ?: return JsonValue.Null
        return JsonValue.Array(fields.entries.sortedBy { it.key }.map { it.value })
    }

    /** `null` は空のオブジェクト、オブジェクトはその中身、ほかは読めない（`null`）。 */
    private fun fields(v: JsonValue): Map<String, JsonValue>? = when (v) {
        JsonValue.Null -> emptyMap()
        is JsonValue.Object -> v.fields
        else -> null
    }

    /**
     * `pick(o, キーの配列)`: オブジェクト `o` から、キーの並びの順に値を引いた配列（無いキーは `null`。同じ長さになる）。
     *
     * 数のキーは `${}` の埋め込みと同じ形の文字で引く（`setState` の `why.${item.id}` が書くキーと同じ）。ほかの型のキーは `null`。
     * `o` の `null` は空のオブジェクト。
     */
    private fun pick(args: List<JsonValue>): JsonValue {
        if (args.size != 2) return JsonValue.Null
        val fields = fields(args[0]) ?: return JsonValue.Null
        val keys = items(args[1]) ?: return JsonValue.Null
        return JsonValue.Array(
            keys.map { key ->
                when (key) {
                    is JsonValue.Str -> fields[key.value]
                    is JsonValue.Number -> fields[SduiTemplate.embed(key)]
                    else -> null
                } ?: JsonValue.Null
            },
        )
    }

    /** `pluck(a, 'path')`: 要素の中の `path` の値だけの配列（同じ長さ。パスが無い要素は `null`）。要素の値の読み方は `filter` と同じ。 */
    private fun pluck(args: List<JsonValue>): JsonValue {
        if (args.size != 2) return JsonValue.Null
        val a = items(args[0]) ?: return JsonValue.Null
        val path = (args[1] as? JsonValue.Str)?.let { JsonPath.parse(it.value) } ?: return JsonValue.Null
        return JsonValue.Array(a.map { key(it, path) })
    }

    /**
     * `indexOf(a, x)`: `a` の中で `==` で `x` と等しい最初の要素の番号（0 から）。無ければ `-1`。`a` の `null` は空の配列。
     *
     * 比べ方は `contains` と同じ（型が違えば等しくない・文字列は正規化しない）。配列でも `null` でもない `a` は `null`。
     */
    private fun indexOf(args: List<JsonValue>): JsonValue {
        if (args.size != 2) return JsonValue.Null
        val a = items(args[0]) ?: return JsonValue.Null
        return JsonValue.Number(a.indexOfFirst { it.strictlyEquals(args[1]) }.toDouble())
    }

    /**
     * `range(from, to)`: `from` から `to` までの整数を 1 ずつ並べた配列（両端を含む）。`from` が `to` より大きければ空の配列。
     *
     * 整数でない・±2^53 の外の数（1 ずつ並べられない）なら `null`。[MAX_COUNT] を超えたら、評価器が捨てるので 1 つ超えた所で並べるのをやめる。
     */
    private fun range(args: List<JsonValue>): JsonValue {
        if (args.size != 2) return JsonValue.Null
        val from = exactInteger(args[0]) ?: return JsonValue.Null
        val to = exactInteger(args[1]) ?: return JsonValue.Null
        return JsonValue.Array((from..minOf(to, from + MAX_COUNT)).map { JsonValue.Number(it.toDouble()) })
    }

    /** `null` は空の配列、配列はそのまま、ほかは読めない（`null`）。 */
    private fun items(v: JsonValue): List<JsonValue>? = when (v) {
        JsonValue.Null -> emptyList()
        is JsonValue.Array -> v.items
        else -> null
    }

    /** 整数の数値なら `Long`。範囲は ±2^53 に収める（それより大きい数は、どの配列でも範囲外なので丸めてよい）。 */
    private fun integer(v: JsonValue): Long? {
        if (v !is JsonValue.Number) return null
        val n = v.value
        if (!n.isFinite() || n != floor(n)) return null
        return n.coerceIn(-MAX_SAFE, MAX_SAFE).toLong()
    }

    /** ±2^53 の中の整数だけを `Long` にする（[integer] と違い、丸めない）。 */
    private fun exactInteger(v: JsonValue): Long? = if (v is JsonValue.Number && abs(v.value) <= MAX_SAFE) integer(v) else null

    private const val MAX_SAFE: Double = 9_007_199_254_740_992.0

    /** `append(a, x)`: 末尾に `x` を足した配列。 */
    private fun append(args: List<JsonValue>): JsonValue {
        if (args.size != 2) return JsonValue.Null
        val a = items(args[0]) ?: return JsonValue.Null
        return JsonValue.Array(a + args[1])
    }

    /** `remove(a, x)`: `==` で `x` と等しい要素をすべて除いた配列。 */
    private fun remove(args: List<JsonValue>): JsonValue {
        if (args.size != 2) return JsonValue.Null
        val a = items(args[0]) ?: return JsonValue.Null
        return JsonValue.Array(a.filter { !it.strictlyEquals(args[1]) })
    }

    /** `toggle(a, x)`: `x` を含んでいれば `remove`、含んでいなければ `append`。 */
    private fun toggle(args: List<JsonValue>): JsonValue {
        if (args.size != 2) return JsonValue.Null
        val a = items(args[0]) ?: return JsonValue.Null
        return if (a.any { it.strictlyEquals(args[1]) }) {
            JsonValue.Array(a.filter { !it.strictlyEquals(args[1]) })
        } else {
            JsonValue.Array(a + args[1])
        }
    }

    /** `concat(a, b)`: 2 つの配列をつないだ配列。 */
    private fun concat(args: List<JsonValue>): JsonValue {
        if (args.size != 2) return JsonValue.Null
        val a = items(args[0]) ?: return JsonValue.Null
        val b = items(args[1]) ?: return JsonValue.Null
        return JsonValue.Array(a + b)
    }

    /** `slice(a, from)`・`slice(a, from, to)`: `from` 以上 `to` 未満の部分（範囲は [range]）。 */
    private fun slice(args: List<JsonValue>): JsonValue {
        if (args.size != 2 && args.size != 3) return JsonValue.Null
        val a = items(args[0]) ?: return JsonValue.Null
        val range = range(args, a.size) ?: return JsonValue.Null
        return JsonValue.Array(a.slice(range))
    }

    /**
     * `slice`・`substring` の引数 [args]（2 番目が `from`、3 番目があれば `to`）が指す、[count] 個の並びの中の範囲。
     *
     * 負の添字は末尾から数える（`-1` は最後の要素）。範囲の外は端に収め、`to` が `from` 以下なら空。添字が整数でなければ `null`。
     */
    internal fun range(args: List<JsonValue>, count: Int): IntRange? {
        val from = integer(args[1]) ?: return null
        val to = if (args.size == 3) integer(args[2]) ?: return null else count.toLong()
        fun clamp(i: Long): Int = (if (i < 0) maxOf(0L, count + i) else minOf(count.toLong(), i)).toInt()
        return clamp(from) until clamp(to)
    }

    /**
     * `move(a, from, to)`: `from` 番目の要素を抜き、`to` 番目に入れた配列（並べ替え）。
     *
     * どちらかの添字が 0〜要素数 − 1 の外なら、元の配列のまま（`setState` で一覧を消さないように）。
     */
    private fun move(args: List<JsonValue>): JsonValue {
        if (args.size != 3) return JsonValue.Null
        val a = items(args[0]) ?: return JsonValue.Null
        val from = integer(args[1]) ?: return JsonValue.Null
        val to = integer(args[2]) ?: return JsonValue.Null
        if (from < 0 || from >= a.size || to < 0 || to >= a.size) return JsonValue.Array(a)
        val out = a.toMutableList()
        val item = out.removeAt(from.toInt())
        out.add(to.toInt(), item)
        return JsonValue.Array(out)
    }

    /** 要素の中の [path] の値。要素がオブジェクト・配列でない・パスが無いときは `null`。 */
    private fun key(element: JsonValue, path: JsonPath): JsonValue = element.valueAt(path) ?: JsonValue.Null

    /**
     * `filter(a, 'path', x)`: 要素の中の `path` の値が `==` で `x` と等しい要素だけの配列（並びは元のまま）。
     *
     * パスが無い・要素がオブジェクトでないときは、その要素の値を `null` として比べる（`x` が `null` なら残る）。
     *
     * `filter(a, 'path', op, x)`: `==` の代わりに `op`（[selection]）で比べる。
     */
    private fun filter(args: List<JsonValue>): JsonValue {
        if (args.size != 3 && args.size != 4) return JsonValue.Null
        val a = items(args[0]) ?: return JsonValue.Null
        val path = (args[1] as? JsonValue.Str)?.let { JsonPath.parse(it.value) } ?: return JsonValue.Null
        if (args.size == 3) return JsonValue.Array(a.filter { key(it, path).strictlyEquals(args[2]) })
        val selects = selection(args[2], args[3]) ?: return JsonValue.Null
        return JsonValue.Array(a.filter { selects(key(it, path)) })
    }

    /**
     * `filter` の比べ方 [op] で、値を [x] と比べる関数。`==`・`!=`・`<`・`<=`・`>`・`>=` は式の演算子と同じ、`in`・`notIn` は
     * 配列 [x] に含まれるか（`contains` と同じ比べ方）、`contains` は値が [x] を含むか（`contains(値, x)` が `true`）。知らない比べ方・`in` の相手が配列でなければ `null`。
     */
    private fun selection(op: JsonValue, x: JsonValue): ((JsonValue) -> Boolean)? {
        val name = (op as? JsonValue.Str)?.value ?: return null
        if (name == "in" || name == "notIn") {
            val list = (x as? JsonValue.Array)?.items ?: return null
            // 集合で引く（並びの長さどうしの積の時間がかからないように）。NaN はどの値とも等しくない。-0 は 0。オブジェクト・配列などは、
            // 正規化した JSON が同じものとだけ比べる。
            val texts = list.mapNotNullTo(HashSet()) { (it as? JsonValue.Str)?.value }
            val numbers = list.mapNotNullTo(HashSet()) { v -> (v as? JsonValue.Number)?.value?.takeIf { !it.isNaN() }?.plus(0.0) }
            val others = list.filter { it !is JsonValue.Str && it !is JsonValue.Number }.groupBy { it.canonicalJson }
            val contains = { v: JsonValue ->
                when (v) {
                    is JsonValue.Str -> v.value in texts
                    is JsonValue.Number -> !v.value.isNaN() && v.value + 0.0 in numbers
                    else -> others.isNotEmpty() && others[v.canonicalJson].orEmpty().any { it.strictlyEquals(v) }
                }
            }
            return if (name == "in") contains else { v -> !contains(v) }
        }
        if (name == "contains") return { v -> SduiBuiltinFunctions.contains(listOf(v, x)) == JsonValue.Bool(true) }
        val operator = SELECTIONS.firstOrNull { it.symbol == name } ?: return null
        return { v -> Evaluator.binary(operator, v, x) == JsonValue.Bool(true) }
    }

    /** `filter` に書ける式の演算子。 */
    private val SELECTIONS = listOf(
        BinaryOperator.EQUAL,
        BinaryOperator.NOT_EQUAL,
        BinaryOperator.LESS,
        BinaryOperator.LESS_OR_EQUAL,
        BinaryOperator.GREATER,
        BinaryOperator.GREATER_OR_EQUAL,
    )

    /**
     * `every(a, 'path', x)`: どの要素の中の `path` の値も `==` で `x` と等しいか（空の配列・`null` は `true`）。
     *
     * 要素の値の読み方は `filter` と同じ。「全部が満たす」は「満たさないものが無い」で書く（`!some(a, 'size', null)`）。
     */
    private fun every(args: List<JsonValue>): JsonValue {
        if (args.size != 3) return JsonValue.Null
        val a = items(args[0]) ?: return JsonValue.Null
        val path = (args[1] as? JsonValue.Str)?.let { JsonPath.parse(it.value) } ?: return JsonValue.Null
        return JsonValue.Bool(a.all { key(it, path).strictlyEquals(args[2]) })
    }

    /** `some(a, 'path', x)`: 要素の中の `path` の値が `==` で `x` と等しい要素があるか（空の配列・`null` は `false`）。 */
    private fun some(args: List<JsonValue>): JsonValue {
        if (args.size != 3) return JsonValue.Null
        val a = items(args[0]) ?: return JsonValue.Null
        val path = (args[1] as? JsonValue.Str)?.let { JsonPath.parse(it.value) } ?: return JsonValue.Null
        return JsonValue.Bool(a.any { key(it, path).strictlyEquals(args[2]) })
    }

    /**
     * `sum(a)`・`sum(a, 'path')`: 要素（`path` があれば、その中の `path` の値）の数を、前から順に足した数（空の配列・`null` は 0）。
     *
     * `null`（パスが無いものも）は飛ばし、文字列は `toNumber` と同じ決まりで数にする（金額を文字列で返す API のため。0.4.0）。
     * 数にできない値があれば `null`（一部だけを足した額を見せない）。結果が有限でなければ `null`。
     */
    private fun sum(args: List<JsonValue>): JsonValue {
        if (args.size != 1 && args.size != 2) return JsonValue.Null
        val a = items(args[0]) ?: return JsonValue.Null
        val path = if (args.size == 2) (args[1] as? JsonValue.Str)?.let { JsonPath.parse(it.value) } ?: return JsonValue.Null else null
        var total = 0.0
        for (element in a) {
            when (val value = if (path == null) element else key(element, path)) {
                JsonValue.Null -> continue
                is JsonValue.Number -> total += value.value
                // 文字列は toNumber と同じ決まりで数にする（金額を文字列で返す API のため。0.4.0）。
                is JsonValue.Str -> total += (SduiBuiltinFunctions.toNumber(listOf(value)) as? JsonValue.Number)?.value ?: return JsonValue.Null
                else -> return JsonValue.Null
            }
        }
        return if (total.isFinite()) JsonValue.Number(total) else JsonValue.Null
    }

    /**
     * `sortBy(a, 'path')`・`sortBy(a, 'path', 'desc')`: 要素の中の `path` の値で並べ替えた配列（安定）。
     *
     * 比べ方は `<` と同じ（数値どうし・文字列どうしだけ比べられる。文字列は UTF-16 のコード単位の順）。
     * 数値の要素・文字列の要素・それ以外（`null`・真偽値・配列・オブジェクト・有限でない数・パスが無い）の順にまとめ、それ以外は元の並びのまま
     * いちばん後ろに置く。`desc` は数値どうし・文字列どうしの順だけを逆にする（まとまりの順と、後ろに置く要素は変えない）。
     * 3 つ目の引数は `'asc'` か `'desc'` だけ（ほかは `null`）。
     */
    private fun sortBy(args: List<JsonValue>): JsonValue {
        if (args.size != 2 && args.size != 3) return JsonValue.Null
        val a = items(args[0]) ?: return JsonValue.Null
        val path = (args[1] as? JsonValue.Str)?.let { JsonPath.parse(it.value) } ?: return JsonValue.Null
        var descending = false
        if (args.size == 3) {
            val order = (args[2] as? JsonValue.Str)?.value
            if (order != "asc" && order != "desc") return JsonValue.Null
            descending = order == "desc"
        }
        fun rank(v: JsonValue): Int = when (v) {
            // 有限でない数（アプリの値から入りうる NaN など）は順が決まらないので、それ以外のまとまりに入れる。
            is JsonValue.Number -> if (v.value.isFinite()) 0 else 2
            is JsonValue.Str -> 1
            else -> 2
        }

        // 同じまとまりの 2 つの値の順。それ以外のまとまりは 0（元の並び）。-0.0 と 0.0 は等しい（< と同じ）。
        fun order(l: JsonValue, r: JsonValue): Int = when {
            // 有限な数どうしだけ比べる。±Infinity は NaN・null と同じまとまりなので、大小で比べると順が推移的でなくなり、
            // sortedWith が IllegalArgumentException を投げる。
            l is JsonValue.Number && r is JsonValue.Number && l.value.isFinite() && r.value.isFinite() -> when {
                l.value < r.value -> -1
                l.value > r.value -> 1
                else -> 0
            }
            // String.compareTo は UTF-16 のコード単位で比べる（Swift 側も UTF-16 で比べる）。
            l is JsonValue.Str && r is JsonValue.Str -> l.value.compareTo(r.value).coerceIn(-1, 1)
            else -> 0
        }
        val keyed = a.map { it to key(it, path) }
        // sortedWith は安定。
        val sorted = keyed.sortedWith { l, r ->
            val rl = rank(l.second)
            val rr = rank(r.second)
            when {
                rl != rr -> rl.compareTo(rr)
                descending -> order(r.second, l.second)
                else -> order(l.second, r.second)
            }
        }
        return JsonValue.Array(sorted.map { it.first })
    }
}
