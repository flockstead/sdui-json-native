package io.github.flockstead.sdui.core

import io.github.flockstead.sdui.core.action.SduiActionResult
import io.github.flockstead.sdui.core.action.SduiDataFetcher
import io.github.flockstead.sdui.core.action.SduiError
import io.github.flockstead.sdui.core.data.SduiDataSources
import io.github.flockstead.sdui.core.document.SduiDataSource
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.cancel
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import kotlin.test.Test
import kotlin.test.assertEquals

class DataSourceImmediateTest {
    /**
     * 画面のスコープがその場で走るディスパッチャ（`lifecycleScope`・`viewModelScope` の `Dispatchers.Main.immediate` と同じ）でも、
     * 続きのページの取得がすぐに失敗したら（`params` の合わない `SduiAppRequests`・Fetcher が無いなど）、`loadMore` は失敗で返り、
     * 列を止める（仕様 11.2 節。Swift は待ちを登録してから取得を走らせるので失敗で返る）。
     */
    @Test
    fun loadMoreReturnsAPageFailureThatHappensAtOnce() = runBlocking {
        withTimeout(10_000) {
            val store = SduiStore()
            val table = SduiDataSource.parseTable(
                JsonValue.parse(
                    """{"s": {"request": {"after": "${'$'}{page.cursor}"}, "paging": {"items": "items", "cursor": "next", "hasMore": "more"}}}""",
                ),
                "data",
                mutableListOf(),
            )
            val fetcher = SduiDataFetcher { request ->
                if (request["after"] == JsonValue.Null) {
                    JsonValue.parse("""{"items": ["りんご🍎"], "next": "c2", "more": true}""")
                } else {
                    throw SduiError("圏外です📡")
                }
            }
            val screen = CoroutineScope(coroutineContext + Job() + Dispatchers.Unconfined)
            val data = SduiDataSources(store, table, fetcher, screen)
            data.start()
            assertEquals(JsonValue.Str("success"), store.value(JsonPath.of("data", "s", "status")))
            val result = withTimeout(5_000) { data.loadMore("s") }
            assertEquals(JsonValue.parse("""{"message": "圏外です📡", "data": null}"""), store.value(JsonPath.of("data", "s", "moreError")))
            assertEquals(SduiActionResult.Failed(SduiError("圏外です📡")), result)
            data.stop()
            screen.cancel()
        }
    }

    private val first = JsonValue.parse("""{"items": ["りんご🍎"], "more": true}""")

    private val both = JsonValue.parse("""{"items": ["りんご🍎", "が"], "more": false}""")

    /** 1 ページ目はすぐ返り、続きのページの返事は 1 回目だけ来ない Fetcher で、その場で走るディスパッチャの上に作る。 */
    private fun withPages(body: suspend (SduiStore, SduiDataSources, CoroutineScope) -> Unit) = runBlocking {
        withTimeout(10_000) {
            val store = SduiStore(state = JsonValue.parse("""{"q": "りんご"}"""))
            val table = SduiDataSource.parseTable(
                JsonValue.parse(
                    """{"s": {"request": {"page": "${'$'}{page.index}"}, "reloadOn": ["state.q"], "paging": {"items": "items", "hasMore": "more"}}}""",
                ),
                "data",
                mutableListOf(),
            )
            var mores = 0
            val fetcher = SduiDataFetcher { request ->
                if (request["page"] == JsonValue.Number(0.0)) return@SduiDataFetcher first
                mores += 1
                if (mores == 1) awaitCancellation()
                JsonValue.parse("""{"items": ["が"], "more": false}""")
            }
            val screen = CoroutineScope(coroutineContext + Job() + Dispatchers.Unconfined)
            val data = SduiDataSources(store, table, fetcher, screen)
            data.start()
            body(store, data, screen)
            data.close()
            screen.cancel()
        }
    }

    /** 続きのページを待つ間に読み直しがその場で終わっても、`loadMore` は読み直した後の続きを読んで返る（仕様 11.2 節）。 */
    @Test
    fun loadMoreReadsThePageAfterTheFirstPageThatIsReloadedAtOnce() {
        withPages { _, data, screen ->
            val more = screen.async { data.loadMore("s") }
            data.reload("s")
            assertEquals<SduiActionResult>(SduiActionResult.Handled(both), withTimeout(2_000) { more.await() })
        }
        // 隠れている間に reloadOn が変わり、出直したときに読み直した。
        withPages { store, data, screen ->
            val more = screen.async { data.loadMore("s") }
            data.stop()
            store.set(JsonValue.Str("みかん🍊"), JsonPath.of("state", "q"))
            data.start()
            assertEquals<SduiActionResult>(SduiActionResult.Handled(both), withTimeout(2_000) { more.await() })
        }
    }

    /** `close` は待ちを失敗で返し、その後の `loadMore`・`reload` は待たずに失敗で返る。 */
    @Test
    fun nothingWaitsAfterClose() = withPages { _, data, screen ->
        val more = screen.async { data.loadMore("s") }
        data.close()
        val stopped = SduiActionResult.Failed(SduiError("stopped"))
        assertEquals<SduiActionResult>(stopped, withTimeout(2_000) { more.await() })
        assertEquals<SduiActionResult>(stopped, withTimeout(2_000) { data.loadMore("s") })
        assertEquals<SduiActionResult>(stopped, withTimeout(2_000) { data.reload("s") })
        assertEquals(0, data.waitingCount)
    }
}
