package io.github.flockstead.sdui.core

import io.github.flockstead.sdui.core.document.SduiDocument
import io.github.flockstead.sdui.core.expression.SduiBinding
import io.github.flockstead.sdui.core.expression.SduiExpression
import io.github.flockstead.sdui.core.expression.SduiScope
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue
import kotlin.test.fail

/**
 * 上限の内側の深い値（510 段）を、スタックの小さいスレッド（512 KB。Swift の #469 と同じ条件）で組み立て・評価・比べ・
 * 書き出しても落ちない。Kotlin は再帰の 1 段が小さく、手放しは GC なので、いまは再帰のままで足りることを確かめておく。
 */
class DeepValueStackTest {
    private fun deepArray(leaf: JsonValue, depth: Int = 510): JsonValue =
        (0 until depth).fold(leaf) { value, _ -> JsonValue.Array(listOf(value)) }

    private fun deepObject(leaf: JsonValue, depth: Int = 510): JsonValue =
        (0 until depth).fold(leaf) { value, _ -> JsonValue.Object(mapOf("a" to value)) }

    /** `body` を [kilobytes] KB のスタックのスレッドで走らせ、結果を返す（時間切れは 60 秒）。 */
    private fun <T> onSmallStack(kilobytes: Long = 512, body: () -> T): T {
        var result: Result<T>? = null
        val done = CountDownLatch(1)
        val thread = Thread(null, {
            result = runCatching(body)
            done.countDown()
        }, "small-stack", kilobytes * 1024)
        thread.start()
        if (!done.await(60, TimeUnit.SECONDS)) fail("$kilobytes KB のスレッドで 60 秒たっても終わらない")
        thread.join(60_000)
        return result?.getOrThrow() ?: fail("結果が無い")
    }

    @Test
    fun deepBindingCompilesAndEvaluatesOnSmallStack() {
        for (make in listOf(::deepArray, ::deepObject)) {
            val scope = SduiScope(mapOf("x" to JsonValue.Number(1.0)))
            val expected = make(JsonValue.Number(1.0), 510)
            val same = onSmallStack {
                SduiBinding.compile(make(JsonValue.Str("\${x}"), 510), "props").evaluate(scope).strictlyEquals(expected)
            }
            assertTrue(same)
        }
    }

    @Test
    fun deepValuesCompareOnSmallStack() {
        for (make in listOf(::deepArray, ::deepObject)) {
            val a = make(JsonValue.Str("深い"), 510)
            val b = make(JsonValue.Str("深い"), 510)
            val c = make(JsonValue.Str("浅い"), 510)
            assertTrue(onSmallStack { a.strictlyEquals(b) && a == b && a.hashCode() == b.hashCode() })
            assertFalse(onSmallStack { a.strictlyEquals(c) })
        }
        val scope = SduiScope(
            mapOf(
                "a" to deepArray(JsonValue.Number(1.0)),
                "b" to deepArray(JsonValue.Number(1.0)),
                "list" to JsonValue.Array(listOf(deepArray(JsonValue.Number(1.0)))),
            ),
        )
        val expression = SduiExpression.parse("a == b && contains(list, b)")
        assertEquals(JsonValue.Bool(true), onSmallStack { expression.evaluate(scope) })
    }

    @Test
    fun deepValueWritesCanonicalJsonOnSmallStack() {
        val text = onSmallStack { deepObject(JsonValue.Number(1.0)).canonicalJson }
        assertEquals("{\"a\":".repeat(510) + "1" + "}".repeat(510), text)
    }

    /**
     * 部品を展開した深さの上限（512）の画面を、アプリの裏のスレッド（1 MB）より小さい 768 KB で読んでも落ちない。
     * 1 段の大きさは JIT の進み具合で変わる（途中がいちばん大きい）ので、コンパイルが進むまで何度も読む。
     */
    @Test
    fun deepestScreenParsesOnSmallStack() {
        val leaf: JsonValue = JsonValue.Object(mapOf("type" to JsonValue.Str("text")))
        val text = JsonValue.Str("column")
        val children = (1 until 512).fold(leaf) { node, _ -> JsonValue.Object(mapOf("type" to text, "children" to JsonValue.Array(listOf(node)))) }
        val slots = (1 until 512).fold(leaf) { node, _ -> JsonValue.Object(mapOf("type" to text, "header" to node)) }
        // 部品の中身として展開した先が深い画面（使う所の 1 段と、中身の 510 段）。
        val inside = (1 until 510).fold(leaf) { node, _ -> JsonValue.Object(mapOf("type" to text, "children" to JsonValue.Array(listOf(node)))) }
        val card = JsonValue.Object(mapOf("card" to JsonValue.Object(mapOf("body" to inside))))
        val used = JsonValue.Object(mapOf("type" to text, "children" to JsonValue.Array(listOf(JsonValue.Object(mapOf("type" to JsonValue.Str("@component/card")))))))
        for (document in listOf(JsonValue.Object(mapOf("body" to children)), JsonValue.Object(mapOf("body" to slots)), JsonValue.Object(mapOf("body" to used, "components" to card)))) {
            repeat(150) { onSmallStack(768) { SduiDocument.parse(document) } }
        }
    }
}
