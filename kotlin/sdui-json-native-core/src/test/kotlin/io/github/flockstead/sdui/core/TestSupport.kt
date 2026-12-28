package io.github.flockstead.sdui.core

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import kotlin.test.fail

/** 時間切れ付きで回す。取得・購読はこのブロックの中で動くので、時間切れで止まり、待ち続けずに赤くなる。 */
internal fun runTest(body: suspend CoroutineScope.() -> Unit) = runBlocking { withTimeout(10_000) { body() } }

/** 条件が成り立つまで待つ（時間切れなら失敗）。 */
internal suspend fun waitUntil(condition: () -> Boolean) {
    withTimeout(5_000) { while (!condition()) delay(1) }
}

/** [path] の値が [expected] になるまで待つ（時間切れなら失敗）。 */
internal suspend fun waitFor(store: SduiStore, path: JsonPath, expected: JsonValue) {
    withTimeout(5_000) { store.values(path).first { it.strictlyEquals(expected) } }
}

/** 数か、"Infinity" / "-Infinity" / "NaN" と書いた数。書き忘れは失敗にする。 */
internal fun number(value: JsonValue?, label: String = ""): Double = when (value) {
    is JsonValue.Number -> value.value
    JsonValue.Str("Infinity") -> Double.POSITIVE_INFINITY
    JsonValue.Str("-Infinity") -> Double.NEGATIVE_INFINITY
    JsonValue.Str("NaN") -> Double.NaN
    else -> fail("$label: not a number: $value")
}
