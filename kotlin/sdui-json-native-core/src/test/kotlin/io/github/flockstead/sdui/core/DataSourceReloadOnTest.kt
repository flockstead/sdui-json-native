package io.github.flockstead.sdui.core

import io.github.flockstead.sdui.core.action.SduiDataFetcher
import io.github.flockstead.sdui.core.action.SduiError
import io.github.flockstead.sdui.core.data.SduiDataSources
import io.github.flockstead.sdui.core.document.SduiDataSource
import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeoutOrNull
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.fail

/**
 * `schema/samples/reload-on/table.json`：1 つのアクション列の中の途中の値で `reloadOn` が取得し直さない（仕様 11 節）。
 * Swift 側（`DataSourceReloadOnTests`）と同じ表。
 */
class DataSourceReloadOnTest {
    @Test
    fun reloadOnTable() {
        val cases = Samples.rows("reload-on/table.json")
        cases.forEach(::run)
    }

    private fun run(c: JsonValue) = runBlocking {
        val name = c["name"]?.stringValue ?: "?"
        val issues = mutableListOf<SduiIssue>()
        val source = c["source"] ?: fail("$name: source")
        val table = SduiDataSource.parseTable(JsonValue.Object(mapOf("s" to source)), "data", issues)
        assertEquals(emptyList(), issues, name)
        val store = SduiStore(c["state"] ?: fail("$name: state"))
        val requests = mutableListOf<JsonValue>()
        var failing = false
        val fetcher = SduiDataFetcher {
            requests += it
            if (failing) throw SduiError("offline")
            it
        }
        val data = SduiDataSources(store, table, fetcher, this)
        val expected = mutableListOf<JsonValue>()

        // 取得が expected の数だけ始まって終わるのを（時間切れ付きで）待ち、少し置いて余計な取得が無いことを見る。
        suspend fun expect(more: List<JsonValue>?, label: String) {
            expected += more ?: fail("$name: requests")
            val ended = JsonValue.Str(if (failing) "error" else "success")
            withTimeoutOrNull(2_000) {
                while (requests.size < expected.size || store.value(JsonPath.of("data", "s", "status")) != ended) delay(1)
            }
            delay(30)
            assertEquals<List<JsonValue>>(expected, requests, "$name: $label")
        }
        try {
            data.start()
            expect(c["requests"]?.arrayValue, "start")
            c["steps"]?.arrayValue.orEmpty().forEachIndexed { i, step ->
                failing = step["fail"] == JsonValue.Bool(true)
                for (write in step["set"]?.arrayValue.orEmpty()) {
                    val (path, value) = write.arrayValue ?: fail("$name: set")
                    store.set(value, path.stringValue?.let(JsonPath::parse) ?: fail("$name: path"))
                }
                when (step["then"]?.stringValue) {
                    "stop" -> data.stop()
                    "start" -> data.start()
                    "reload" -> data.reload("s")
                    "write" -> data.write("s", JsonValue.Str("written"))
                }
                expect(step["requests"]?.arrayValue, "step $i")
            }
        } finally {
            data.stop()
        }
    }
}
