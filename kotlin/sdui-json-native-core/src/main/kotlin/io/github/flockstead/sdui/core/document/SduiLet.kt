package io.github.flockstead.sdui.core.document

import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.SduiIssue
import io.github.flockstead.sdui.core.SduiIssueReporter
import io.github.flockstead.sdui.core.action.SduiStateLimits
import io.github.flockstead.sdui.core.expression.SduiBinding
import io.github.flockstead.sdui.core.expression.SduiScope

/**
 * ノードの `let`（式に付けた名前。仕様 1.1 節「式に名前を付ける」）。Swift の `SduiLet` と同じ。
 *
 * 値はノードの外側のスコープで評価し、そのノードの `props`・イベントと子孫から `let.<名前>` で読む。並べた名前どうしも
 * 読める（読まれる方から先に評価する。[SduiLetNames]）。自分と同じ名前は、外側の値を読む。
 */
internal object SduiLet {
    /** 一時スコープの名前。 */
    const val SCOPE: String = "let"

    /**
     * `let` を読む。オブジェクトでなければ報告して `null`、式の名前として書けない名前（`[A-Za-z_][A-Za-z0-9_]*` でないもの）は
     * 報告して除く。残りが無ければ `null`。式の構文の報告は [collected] に足す。
     */
    fun parse(
        value: JsonValue?,
        location: String,
        issues: MutableList<SduiIssue>,
        collected: MutableList<SduiIssue>,
    ): SduiLetNames? {
        if (value == null || value == JsonValue.Null) return null
        val fields = (value as? JsonValue.Object)?.fields ?: run {
            issues += SduiIssue(SduiIssue.Code.INVALID_NODE, location, "let must be an object")
            return null
        }
        for (name in fields.keys.sorted()) {
            if (!isName(name)) {
                issues += SduiIssue(SduiIssue.Code.INVALID_NODE, "$location.$name", "a name in let must be letters, digits and '_', and not start with a digit")
            }
        }
        val named = fields.filterKeys(::isName)
        if (named.isEmpty()) return null
        val names = SduiLetNames.of(SduiBinding.compile(JsonValue.Object(named), location) { collected += it }, location)
        for (name in names.stuck) issues += SduiIssue(SduiIssue.Code.INVALID_NODE, "$location.$name", "names in let read each other")
        return names
    }

    private fun isName(name: String): Boolean =
        name.isNotEmpty() && name[0] !in '0'..'9' && name.all { it == '_' || it in 'a'..'z' || it in 'A'..'Z' || it in '0'..'9' }

    /**
     * 外側の一時スコープ [locals] に、[scope]（[locals] を含む）で評価した [names] を足したもの。同じ名前は内側が優先する。
     *
     * 読まれる名前から先に評価する。輪になった名前と、それを読む名前（[SduiLetNames.stuck]）は、互いの値を `null` として最後に評価する。
     * `let` を読む値（並べた名前・自分と同じ名前や外側の名前）は、つなぐ・重ねると深さも大きさも際限なく増えるので、1 つずつと合計を [SduiStateLimits] で止める（超えたら `null` にして報告する）。
     */
    fun adding(
        names: SduiLetNames,
        locals: Map<String, JsonValue>,
        scope: SduiScope,
        report: SduiIssueReporter?,
    ): Map<String, JsonValue> {
        val outer = locals[SCOPE]?.objectValue.orEmpty()
        val fields = (names.binding as? SduiBinding.Object)?.fields
            ?: return locals + (SCOPE to JsonValue.Object(outer + names.binding.evaluate(scope, report).objectValue.orEmpty()))
        val settled = LinkedHashMap<String, JsonValue>()
        val total = SduiStateLimits.Total()

        fun evaluate(name: String): JsonValue {
            val field = fields[name] ?: return JsonValue.Null
            if (name !in names.bounded) return field.evaluate(scope, report)
            var inside = scope
            names.reads[name]?.let { reads ->
                val seen = HashMap<String, JsonValue>()
                for (key in reads) {
                    val value = if (key != name && key in fields) settled[key] ?: JsonValue.Null else outer[key]
                    if (value != null) seen[key] = value
                }
                inside = scope.adding(mapOf(SCOPE to JsonValue.Object(seen)))
            }
            val value = field.evaluate(inside, report)
            val exceeded = total.add(value) ?: return value
            report?.invoke(SduiIssue(SduiIssue.Code.EVALUATION_STEP_LIMIT, "${names.location}.$name", "let: the value has $exceeded"))
            return JsonValue.Null
        }

        for (name in names.order) settled[name] = evaluate(name)
        val last = names.stuck.map { it to evaluate(it) }
        return locals + (SCOPE to JsonValue.Object(outer + settled + last))
    }

    /** 列・取得を始めるときに評価し直す一時スコープ（[SduiNode.currentLocals]）。 */
    val REFRESHED: Set<String> = setOf("args", SCOPE)

    /** 付けた名前（並べた順は UTF-16 の順）。値が全部定数なら、`binding` ごと定数になっている。 */
    fun names(binding: SduiBinding): List<String> = when (binding) {
        is SduiBinding.Object -> binding.fields.keys.sorted()
        is SduiBinding.Constant -> (binding.value as? JsonValue.Object)?.fields?.keys.orEmpty().sorted()
        else -> emptyList()
    }
}

/**
 * ノードの `let`。[binding] は名前 → 値、[location] は `let` の場所。
 *
 * [reads] は、並べた名前を読む値の、読む `let` の名前（自分と外側の名前を含む。並べた名前を読まない値は入れない）。[order] は評価する順、
 * [bounded] は `let` を何か 1 つでも読む値の名前（大きさの上限を付ける）、[stuck] は互いに読み合っていて順が決まらない名前と、それを読む名前（UTF-16 の順）。
 */
internal data class SduiLetNames(
    val binding: SduiBinding,
    val location: String,
    val reads: Map<String, List<String>>,
    val order: List<String>,
    val stuck: List<String>,
    val bounded: Set<String>,
) {
    companion object {
        /**
         * 並べた名前どうしの読み方を調べる。名前を式に直に書いた読み方（`let.a`・`let['a']`）だけを数える。`let` を丸ごと読む値・
         * 式で引く値（`let[state.k]`）は、並べた名前を見ない。自分と同じ名前は外側の値なので、待たない。
         */
        fun of(binding: SduiBinding, location: String): SduiLetNames {
            val fields = (binding as? SduiBinding.Object)?.fields ?: return SduiLetNames(binding, location, emptyMap(), emptyList(), emptyList(), emptySet())
            val reads = HashMap<String, List<String>>()
            val left = HashMap<String, Int>()
            val readers = HashMap<String, MutableList<String>>()
            val bounded = HashSet<String>()
            val names = fields.keys.sorted()
            for (name in names) {
                val found = SduiStateReads.of(fields.getValue(name), SduiLet.SCOPE)
                if (!found.isEmpty) bounded += name
                val keys = found.keys
                val beside = keys.filter { it != name && it in fields }
                if (beside.isEmpty()) continue
                reads[name] = keys
                left[name] = beside.size
                for (key in beside) readers.getOrPut(key) { mutableListOf() } += name
            }
            val order = names.filterTo(mutableListOf()) { it !in reads }
            var next = 0
            while (next < order.size) {
                for (reader in readers[order[next]].orEmpty()) {
                    val rest = (left[reader] ?: 0) - 1
                    left[reader] = rest
                    if (rest == 0) order += reader
                }
                next += 1
            }
            val settled = order.toHashSet()
            return SduiLetNames(binding, location, reads, order, names.filter { it !in settled }, bounded)
        }
    }
}
