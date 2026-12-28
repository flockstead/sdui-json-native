package io.github.flockstead.sdui.core.document

import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.SduiIssue

/** 同時に来たイベントの扱い。 */
public enum class SduiConcurrency(public val rawValue: String) {
    /** 前のアクション列が終わるまで、次を無視する（既定）。 */
    DROP("drop"),

    /** 前のアクション列を取り消して、新しい方を走らせる。 */
    REPLACE("replace"),
}

/**
 * イベントに書くアクションの列。
 *
 * JSON では、アクション 1 つ・アクションの配列・`{"do": [...], "finally": [...]}` のどれでも書けます。
 */
public data class SduiActionList(
    /** 順に実行するアクション。失敗したらそこで止まる。 */
    val steps: List<SduiAction> = emptyList(),
    /** [steps] が成功しても失敗しても、最後に必ず実行するアクション。 */
    val finally: List<SduiAction> = emptyList(),
    val concurrency: SduiConcurrency = SduiConcurrency.DROP,
    /** `onChange` などで、最後のイベントからこの時間（ミリ秒）待ってから実行する。 */
    val debounceMs: Int? = null,
) {
    public val isEmpty: Boolean get() = steps.isEmpty() && finally.isEmpty()

    /**
     * 各アクションの場所（列の場所からの相対。`.0`・`.do.1`・空文字列）。パースしたときの JSON の書き方を覚えておき、
     * 実行時の報告もパース時と同じ場所にするために使う。`null` なら `.i`・`.finally.i`。等価性には含めない。
     */
    internal var stepLocations: List<String>? = null
    internal var finallyLocations: List<String>? = null

    internal fun stepLocation(i: Int): String = stepLocations?.getOrNull(i) ?: ".$i"

    internal fun finallyLocation(i: Int): String = finallyLocations?.getOrNull(i) ?: ".finally.$i"

    public companion object {
        public val EMPTY: SduiActionList = SduiActionList()

        private const val MAX_DEBOUNCE_MS = 600_000.0

        internal fun parse(value: JsonValue?, location: String, issues: MutableList<SduiIssue>): SduiActionList {
            if (value == null || value == JsonValue.Null) return EMPTY
            return when (value) {
                is JsonValue.Array -> {
                    val steps = parseSteps(value.items, location, issues, single = false)
                    SduiActionList(steps = steps.map { it.first }).located(location, steps, emptyList())
                }
                is JsonValue.Object -> {
                    val f = value.fields
                    if (f["type"] == null && (f["do"] != null || f["finally"] != null)) {
                        parseBlock(f, location, issues)
                    } else {
                        val steps = parseSteps(listOf(value), location, issues, single = true)
                        SduiActionList(steps = steps.map { it.first }).located(location, steps, emptyList())
                    }
                }
                else -> {
                    issues += SduiIssue(SduiIssue.Code.INVALID_ACTION, location, "action must be an object or an array")
                    EMPTY
                }
            }
        }

        /** `{do, finally, concurrency, debounceMs}` の形の列を読む。 */
        private fun parseBlock(f: Map<String, JsonValue>, location: String, issues: MutableList<SduiIssue>): SduiActionList {
            val concurrency = f["concurrency"]?.let { parseConcurrency(it, "$location.concurrency", issues) } ?: SduiConcurrency.DROP
            val debounceMs = f["debounceMs"]?.let { parseDebounceMs(it, "$location.debounceMs", issues) }
            val steps = parseStepsValue(f["do"], "$location.do", issues)
            val finally = parseStepsValue(f["finally"], "$location.finally", issues)
            return SduiActionList(
                steps = steps.map { it.first },
                finally = finally.map { it.first },
                concurrency = concurrency,
                debounceMs = debounceMs,
            ).located(location, steps, finally)
        }

        /** `concurrency`（`drop`・`replace`）。読めなければ報告して `null`。 */
        private fun parseConcurrency(value: JsonValue, location: String, issues: MutableList<SduiIssue>): SduiConcurrency? {
            SduiConcurrency.entries.firstOrNull { it.rawValue == value.stringValue }?.let { return it }
            issues += SduiIssue(SduiIssue.Code.INVALID_ACTION, location, "concurrency must be 'drop' or 'replace'")
            return null
        }

        /** `debounceMs`（0〜600000 の整数）。読めなければ報告して `null`。 */
        private fun parseDebounceMs(value: JsonValue, location: String, issues: MutableList<SduiIssue>): Int? {
            val n = value.numberValue
            if (n != null && n >= 0 && n % 1.0 == 0.0 && n <= MAX_DEBOUNCE_MS) return n.toInt()
            issues += SduiIssue(SduiIssue.Code.INVALID_ACTION, location, "debounceMs must be an integer in 0...600000")
            return null
        }

        private fun SduiActionList.located(
            base: String,
            steps: List<Pair<SduiAction, String>>,
            finally: List<Pair<SduiAction, String>>,
        ): SduiActionList = also {
            it.stepLocations = steps.map { (_, at) -> at.removePrefix(base) }
            it.finallyLocations = finally.map { (_, at) -> at.removePrefix(base) }
        }

        private fun parseStepsValue(
            value: JsonValue?,
            location: String,
            issues: MutableList<SduiIssue>,
        ): List<Pair<SduiAction, String>> {
            if (value == null || value == JsonValue.Null) return emptyList()
            if (value is JsonValue.Array) return parseSteps(value.items, location, issues, single = false)
            return parseSteps(listOf(value), location, issues, single = true)
        }

        private fun parseSteps(
            items: List<JsonValue>,
            location: String,
            issues: MutableList<SduiIssue>,
            single: Boolean,
        ): List<Pair<SduiAction, String>> = items.mapIndexedNotNull { i, item ->
            val at = if (single) location else "$location.$i"
            SduiAction.parse(item, at, issues)?.let { it to at }
        }
    }
}
