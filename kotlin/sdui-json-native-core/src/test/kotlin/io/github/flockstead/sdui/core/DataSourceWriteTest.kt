package io.github.flockstead.sdui.core

import io.github.flockstead.sdui.core.action.SduiActionResult
import io.github.flockstead.sdui.core.action.SduiDataFetcher
import io.github.flockstead.sdui.core.action.SduiError
import io.github.flockstead.sdui.core.data.SduiDataSources
import io.github.flockstead.sdui.core.document.SduiDataSource
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.async
import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import java.util.Collections
import kotlin.test.Test
import kotlin.test.assertEquals

/** 取得ごとの返事を手で返す Fetcher。 */
private class HeldFetcher : SduiDataFetcher {
    val requests: MutableList<JsonValue> = Collections.synchronizedList(mutableListOf())
    val replies: MutableList<CompletableDeferred<JsonValue>> = Collections.synchronizedList(mutableListOf())

    override suspend fun fetch(request: JsonValue): JsonValue {
        val reply = CompletableDeferred<JsonValue>()
        replies += reply
        requests += request
        return reply.await()
    }
}

/**
 * [SduiDataSources.write]（`setData`。仕様 11.5 節）の配管。状態の移り変わりそのものは `schema/samples/data/state.json`・`paging.json`。
 * Swift 側（`DataSourceWriteTests`）と同じ流れを確かめる。
 */
class DataSourceWriteTest {
    private fun CoroutineScope.sources(fetcher: SduiDataFetcher, store: SduiStore, source: String): SduiDataSources {
        val issues = mutableListOf<SduiIssue>()
        val table = SduiDataSource.parseTable(JsonValue.parse(source), "data", issues)
        assertEquals(emptyList(), issues)
        return SduiDataSources(store, table, fetcher, this)
    }

    private fun entry(store: SduiStore, key: String) = store.value(JsonPath.of("data", "s", key))

    /** 値を替えて成功にする。知らない名前は書かない。閉じた後は失敗。 */
    @Test
    fun writeReplacesTheValue() = runTest {
        val store = SduiStore()
        val data = sources(HeldFetcher(), store, """{"s": {"request": 1, "load": "manual"}}""")
        val value = JsonValue.parse("""{"name": "が❤️"}""")
        assertEquals(SduiActionResult.Handled(value), data.write("s", value))
        assertEquals(value, entry(store, "value"))
        assertEquals(JsonValue.Str("success"), entry(store, "status"))
        assertEquals(SduiActionResult.NotHandled, data.write("missing", value))
        assertEquals(JsonValue.Null, store.value(JsonPath.of("data", "missing")))
        data.close()
        assertEquals(SduiActionResult.Failed(SduiError("stopped")), data.write("s", JsonValue.Null))
        assertEquals(value, entry(store, "value"))
    }

    /** 取得中に書くと取り直す。取り直しの `request` は書いた値を読み、待っている `reload` は取り直した結果で返る。 */
    @Test
    fun writeWhileLoadingFetchesAgainWithTheWrittenValue() = runTest {
        val store = SduiStore()
        val fetcher = HeldFetcher()
        val data = sources(fetcher, store, """{"s": {"request": {"seen": "${'$'}{data.s.value}"}, "load": "manual", "initial": 0}}""")
        val reload = async { data.reload("s") }
        waitUntil { fetcher.requests.size == 1 }
        data.write("s", JsonValue.Number(5.0))
        assertEquals(JsonValue.Number(5.0), entry(store, "value"))
        waitUntil { fetcher.requests.size == 2 }
        assertEquals(listOf(0.0, 5.0), fetcher.requests.map { it["seen"]?.numberValue })
        assertEquals(1, data.waitingCount)
        fetcher.replies[1].complete(JsonValue.Number(6.0))
        assertEquals(SduiActionResult.Handled(JsonValue.Number(6.0)), withTimeout(5_000) { reload.await() })
        assertEquals(JsonValue.Number(6.0), entry(store, "value"))
        data.stop()
    }

    /** 続きのページを取得中に書いても取得は続き、届いたら書いた値の後ろに足す。待っている `loadMore` は足した値で返る。 */
    @Test
    fun writeWhileLoadingMoreKeepsThePage() = runTest {
        val store = SduiStore()
        val fetcher = HeldFetcher()
        val source = """{"s": {"request": {"after": "${'$'}{page.cursor}"}, "paging": {"items": "items", "cursor": "next"}}}"""
        val data = sources(fetcher, store, source)
        data.start()
        waitUntil { fetcher.requests.size == 1 }
        fetcher.replies[0].complete(JsonValue.parse("""{"items": [1], "next": "c2"}"""))
        waitUntil { entry(store, "status") == JsonValue.Str("success") }
        val more = async { data.loadMore("s") }
        waitUntil { fetcher.requests.size == 2 }
        val written = JsonValue.parse("""{"items": [7], "next": "c9"}""")
        data.write("s", written)
        assertEquals(written, entry(store, "value"))
        assertEquals(1, data.waitingCount)
        fetcher.replies[1].complete(JsonValue.parse("""{"items": [2], "next": null}"""))
        val merged = JsonValue.parse("""{"items": [7, 2], "next": null}""")
        assertEquals(SduiActionResult.Handled(merged), withTimeout(5_000) { more.await() })
        assertEquals(merged, entry(store, "value"))
        assertEquals(0, data.waitingCount)
        data.stop()
    }
}
