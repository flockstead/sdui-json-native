package io.github.flockstead.sdui.core

import io.github.flockstead.sdui.core.action.SduiError
import io.github.flockstead.sdui.core.document.SduiScreenLoadState
import io.github.flockstead.sdui.core.document.SduiScreenLoadState.Effect
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlin.test.fail

/**
 * `schema/samples/screen/load.json` と、Lean の模型（`formal/screen`）が決めた `load-model-random.json`。
 * Swift 側（`ScreenLoadStateTests`）と同じ表・同じ判定。
 */
class ScreenLoadStateTest {
    @Test
    fun screenLoadTable() {
        for (fileName in listOf("load.json", "load-model-random.json")) checkTable(fileName)
    }

    private fun checkTable(fileName: String) {
        val cases = Samples.rows("screen/$fileName")
        assertTrue(cases.size > 10)
        for (c in cases) {
            val name = c["name"]?.stringValue ?: "?"
            val fallback = c["fallback"]?.takeUnless { it.isNull }
            val state = SduiScreenLoadState(c["maxAge"]?.numberValue, fallback)
            assertTrue(published(state).strictlyEquals(c["initial"] ?: JsonValue.Null), "$name: initial")
            val steps = c["steps"]?.arrayValue.orEmpty()
            assertTrue(steps.isNotEmpty(), "$name: no steps")
            // writeCache を出た順に当てたキャッシュの中身。
            var cache: JsonValue = JsonValue.Null
            steps.forEachIndexed { i, step ->
                val label = "$name step $i"
                val event = step["event"] ?: JsonValue.Null
                val effects = when (event.stringValue) {
                    "start" -> state.start()
                    "stop" -> state.stop()
                    "refresh" -> state.refresh()
                    "touched" -> state.touched()
                    "fingerDown" -> state.fingerDown()
                    else -> {
                        val entry = event.objectValue?.get("cacheLoaded")
                        when {
                            entry != null -> state.cacheLoaded(
                                if (entry.isNull) null else SduiScreenLoadState.CacheEntry(entry["document"] ?: JsonValue.Null, entry["age"]?.numberValue ?: Double.NaN),
                            )
                            event["succeeded"] != null -> state.succeeded(event["succeeded"]?.numberValue?.toLong() ?: fail(label), event["document"] ?: JsonValue.Null)
                            event["failed"] != null -> state.failed(
                                event["failed"]?.numberValue?.toLong() ?: fail(label),
                                SduiError(event["message"]?.stringValue ?: "", event["data"] ?: JsonValue.Null),
                            )
                            else -> fail("$label: unknown event $event")
                        }
                    }
                }
                val expected = step["effects"]?.arrayValue.orEmpty().map { it.stringValue ?: fail(label) }
                assertEquals(expected, effects.map(::describe), label)
                // writeCache が書くのは、その出来事（succeeded）のドキュメント。
                effects.filterIsInstance<Effect.WriteCache>().forEach {
                    assertTrue(it.document.strictlyEquals(event["document"] ?: JsonValue.Null), "$label: writeCache ${it.document}")
                    cache = it.document
                }
                val published = step["published"] ?: JsonValue.Null
                assertTrue(published(state).strictlyEquals(published), "$label: ${published(state)}, expected $published")
            }
            c["cache"]?.let { expected -> assertTrue(cache.strictlyEquals(expected), "$name: cache $cache, expected $expected") }
        }
    }

    /** 画面の出入り・時刻・スクロールで走るイベントは、触ったことにしない。 */
    @Test
    fun automaticEventsAreNotTouches() {
        val table = Samples.table("screen/load.json")["userEvents"]?.objectValue ?: fail("userEvents")
        assertTrue(table.size > 10)
        for ((event, expected) in table) assertEquals(expected, JsonValue.Bool(SduiScreenLoadState.isUserEvent(event)), event)
    }

    /** NaN の経過と NaN の maxAge は古いとみなす（表の JSON には書けないので、ここで確かめる）。 */
    @Test
    fun nanIsStale() {
        val one = JsonValue.Number(1.0)
        val state = SduiScreenLoadState(maxAge = 60.0)
        state.start()
        assertEquals(listOf<Effect>(Effect.Fetch(1)), state.cacheLoaded(SduiScreenLoadState.CacheEntry(one, Double.NaN)))
        val nanMax = SduiScreenLoadState(maxAge = Double.NaN)
        nanMax.start()
        assertEquals(listOf<Effect>(Effect.Fetch(1)), nanMax.cacheLoaded(SduiScreenLoadState.CacheEntry(one, 0.0)))
        val infinite = SduiScreenLoadState(maxAge = Double.POSITIVE_INFINITY)
        infinite.start()
        assertEquals(emptyList(), infinite.cacheLoaded(SduiScreenLoadState.CacheEntry(one, 1e300)))
    }

    private fun published(s: SduiScreenLoadState): JsonValue {
        val error = s.error?.let { JsonValue.Object(mapOf("message" to JsonValue.Str(it.message), "data" to it.data)) } ?: JsonValue.Null
        return JsonValue.Object(
            mapOf(
                "phase" to JsonValue.Str(s.phase.rawValue),
                "source" to (s.source?.let { JsonValue.Str(it.rawValue) } ?: JsonValue.Null),
                "document" to (s.document ?: JsonValue.Null),
                "refreshing" to JsonValue.Bool(s.refreshing),
                "error" to error,
            ),
        )
    }

    private fun describe(effect: Effect): String = when (effect) {
        Effect.ReadCache -> "readCache"
        is Effect.Fetch -> "fetch ${effect.id}"
        is Effect.Cancel -> "cancel ${effect.id}"
        is Effect.WriteCache -> "writeCache"
    }
}
