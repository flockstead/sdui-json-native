package io.github.flockstead.sdui.core

import io.github.flockstead.sdui.core.expression.SduiExpression
import io.github.flockstead.sdui.core.expression.SduiScope
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse

/** 文字を探す `contains`・`replace`・`split` が長い文字列でもすぐ戻ること（#444。始点ごとに比べ直すと長さの積の時間かかった）。 */
class ContainsTextTest {
    @Test
    fun longNearMissReturnsQuickly() = check("contains(state.h, state.n)", JsonValue.Bool(false))

    @Test
    fun replaceAndSplitReturnQuickly() {
        check("length(replace(state.h, state.n, 'x'))", JsonValue.Number(300_000.0))
        check("length(split(state.h, state.n))", JsonValue.Number(1.0))
    }

    private fun check(source: String, expected: JsonValue) {
        val haystack = "a".repeat(300_000)
        val needle = "a".repeat(150_000) + "b"
        val scope = SduiScope(values = mapOf("state" to JsonValue.Object(mapOf("h" to JsonValue.Str(haystack), "n" to JsonValue.Str(needle)))))
        var result: JsonValue? = null
        // 時間切れを付ける（止まらない実装で、テストが待ち続けずに赤くなるように）。
        val thread = Thread { result = SduiExpression.parse(source).evaluate(scope) }
        thread.isDaemon = true
        thread.start()
        thread.join(5_000)
        assertFalse(thread.isAlive, "$source が 5 秒で戻らない")
        assertEquals(expected, result)
    }
}
