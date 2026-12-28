package io.github.flockstead.sdui.core

import io.github.flockstead.sdui.core.document.SduiDocument
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlin.test.fail

/** `schema/samples/scopes/let.json`（並べた名前どうしの読み方）。Swift 側（`LetTableTests`）と同じ表・同じ判定。 */
class LetTableTest {
    /** `let` を書いた画面の、いちばん外のノードの中から見える `let` と報告。 */
    private fun names(let: JsonValue, outer: JsonValue?, state: JsonValue?, reports: List<String> = emptyList()): Pair<JsonValue?, List<String>> {
        val document = SduiDocument.parse(
            JsonValue.Object(mapOf("body" to JsonValue.Object(mapOf("type" to JsonValue.Str("text"), "let" to let)))),
        )
        assertEquals(reports, document.issues.map { it.key })
        val issues = mutableListOf<String>()
        val base = SduiStore(state ?: JsonValue.Object(emptyMap())).scope()
        val locals = outer?.let { mapOf("let" to it) }.orEmpty()
        return document.body.innerLocals(base, locals) { issues += it.key }["let"] to issues
    }

    @Test
    fun table() {
        val cases = Samples.rows("scopes/let.json")
        assertTrue(cases.size > 20)
        for (c in cases) {
            val name = c["name"]?.stringValue ?: "?"
            val (found, issues) = names(c["let"] ?: fail(name), c["outer"], c["state"], c["reports"]?.arrayValue.orEmpty().mapNotNull { it.stringValue })
            assertEquals(c["expect"]?.canonicalJson, found?.canonicalJson, name)
            assertEquals(c["issues"]?.arrayValue?.map { it.stringValue }, issues, name)
        }
    }

    /** 名前が長くつながっても、つながった数だけの手間で決まる。 */
    @Test
    fun longChain() {
        val count = 20_000
        val let = (1 until count).associate { "n$it" to JsonValue.Str("\${let.n${it - 1} + 1}") } + ("n0" to JsonValue.Number(0.0))
        val (found, issues) = names(JsonValue.Object(let), null, null)
        assertEquals(emptyList(), issues)
        assertEquals(JsonValue.Number(count - 1.0), found?.get("n${count - 1}"))
    }

    private fun list(count: Int): JsonValue = JsonValue.Array(List(count) { JsonValue.Null })

    private fun state(value: JsonValue): JsonValue = JsonValue.Object(mapOf("v" to value))

    private fun let(vararg pairs: Pair<String, JsonValue>): JsonValue = JsonValue.Object(mapOf(*pairs))

    /** 並べた名前を読む値は、値の数の上限（100,000）を超えたら null にして報告する。読まない値（state をそのまま読むもの）は数えない。 */
    @Test
    fun valueLimit() {
        val wrap = let("a" to JsonValue.Str("\${state.v}"), "b" to JsonValue.Array(listOf(JsonValue.Str("\${let.a}"))))
        // 包む配列と中の配列で 2 つ。
        for ((count, over) in listOf(99_997 to false, 99_998 to false, 99_999 to true)) {
            val (found, issues) = names(wrap, null, state(list(count)))
            assertEquals(if (over) listOf("evaluationStepLimit@body.let.b") else emptyList(), issues, "$count")
            assertEquals(over, found?.get("b") == JsonValue.Null, "$count")
        }
    }

    /** 並べた名前で 1 段ずつ包むと、深さの上限（512）を超えた名前から null にして報告する。 */
    @Test
    fun depthLimit() {
        val deep = (0 until 511).fold(JsonValue.Number(1.0) as JsonValue) { value, _ -> JsonValue.Array(listOf(value)) }
        val wrap = { name: String -> JsonValue.Array(listOf(JsonValue.Str("\${let.$name}"))) }
        val (found, issues) = names(let("base" to JsonValue.Str("\${state.v}"), "ok" to wrap("base"), "over" to wrap("ok"), "after" to wrap("over")), null, state(deep))
        assertEquals(listOf("evaluationStepLimit@body.let.over"), issues)
        assertEquals(JsonValue.Array(listOf(deep)), found?.get("ok"))
        assertEquals(JsonValue.Null, found?.get("over"))
        assertEquals(JsonValue.Array(listOf(JsonValue.Null)), found?.get("after"))
    }

    /** 1 つずつは収まっても、同じ `let` の合計（値の数・文字列の長さ）で止める。 */
    @Test
    fun totalLimit() {
        val both = let("a" to JsonValue.Str("\${state.v}"), "b" to JsonValue.Str("\${let.a}"), "c" to JsonValue.Str("\${let.a}"))
        for ((count, over) in listOf(49_998 to false, 49_999 to false, 50_000 to true)) {
            val (found, issues) = names(both, null, state(list(count)))
            assertEquals(if (over) listOf("evaluationStepLimit@body.let.c") else emptyList(), issues, "$count")
            assertEquals(over, found?.get("c") == JsonValue.Null, "$count")
        }
        for ((length, over) in listOf(499_999 to false, 500_000 to false, 500_001 to true)) {
            val (_, issues) = names(both, null, state(JsonValue.Str("が".repeat(length))))
            assertEquals(if (over) listOf("evaluationStepLimit@body.let.c") else emptyList(), issues, "$length")
        }
    }

    /** 倍々に増える値・何段も包む値を書いても、上限で止まって落ちない。 */
    @Test
    fun growingChainsStop() {
        fun chain(count: Int, step: (JsonValue) -> JsonValue) =
            let(*(1 until count).map { "n$it" to step(JsonValue.Str("\${let.n${it - 1}}")) }.toTypedArray(), "n0" to JsonValue.Number(0.0))
        for (value in listOf(chain(200) { JsonValue.Array(listOf(it, it)) }, chain(20_000) { JsonValue.Array(listOf(it)) })) {
            val (_, issues) = names(value, null, null)
            assertTrue(issues.isNotEmpty())
            assertTrue(issues.all { it.startsWith("evaluationStepLimit@body.let.n") }, issues.first())
        }
    }

    /** 外側の同じ名前を包み直す `let` を入れ子にしても、上限で止まる（倍々に増える値・深くなる値）。 */
    @Test
    fun nestedWrappingStops() {
        val one = JsonValue.Str("\${let.v}")
        val deep = (0 until 300).fold(one as JsonValue) { value, _ -> JsonValue.Array(listOf(value)) }
        for (value in listOf(JsonValue.Array(listOf(one, one)), deep)) {
            var outer: JsonValue? = null
            var stopped = 0
            repeat(40) {
                val (found, issues) = names(let("v" to value), outer, null)
                assertTrue(issues.all { it == "evaluationStepLimit@body.let.v" })
                stopped += issues.size
                outer = found
            }
            assertTrue(stopped > 0)
        }
    }
}
