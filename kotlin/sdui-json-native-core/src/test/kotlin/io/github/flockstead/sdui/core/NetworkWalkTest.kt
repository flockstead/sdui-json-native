package io.github.flockstead.sdui.core

import io.github.flockstead.sdui.core.action.SduiActionRunner
import io.github.flockstead.sdui.core.action.SduiDataFetcher
import io.github.flockstead.sdui.core.action.SduiError
import io.github.flockstead.sdui.core.data.SduiDataSources
import io.github.flockstead.sdui.core.document.SduiDocument
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.Runnable
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlin.coroutines.CoroutineContext
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/** 共有の表 `schema/samples/network-walks/walks.json`：通信の途中の操作の組み合わせ。確かめることは表の `description`。Swift 側（`NetworkWalkTests`）と同じ。 */
class NetworkWalkTest {
    private val table = Samples.table("network-walks/walks.json")

    @Test
    fun walksLeaveNothingStuck() {
        val document = SduiDocument.parse(checkNotNull(table["document"]))
        val keys = (table["keys"] as JsonValue.Object).fields.keys.sorted()
        var walks = listOf("")
        val all = mutableListOf<String>()
        repeat((table["maxDepth"] as JsonValue.Number).value.toInt()) {
            walks = walks.flatMap { walk -> keys.map { walk + it } }
            all += walks
        }
        val listed = (table["walks"] as JsonValue.Array).items.map { (it as JsonValue.Str).value }
        val problems = mutableListOf<String>()
        var walked = 0
        for (walk in (all + listed).distinct()) {
            // 取り消しを聞く Fetcher と、聞かずに後から返事をする Fetcher。待っている返事の数が違うので、片方でだけたどれる道順がある。
            val found = listOf(false, true).associateWith { NetworkWalk(document, table, it).walk(walk) }
            if (walk in listed && found.values.all { it == null }) problems += "$walk：たどれない道順が表にある"
            for ((stubborn, list) in found) {
                if (list == null) continue
                walked++
                problems += list.map { "$walk${if (stubborn) "（取り消しを聞かない）" else ""}：$it" }
            }
        }
        assertEquals(emptyList(), problems.take(20), "${problems.size} 件")
        assertTrue(walked > 500, "$walked")
    }
}

private operator fun JsonValue.get(key: String): JsonValue? = (this as? JsonValue.Object)?.fields?.get(key)

/** 1 つの道順をたどる画面（描かない）。 */
private class NetworkWalk(private val document: SduiDocument, private val table: JsonValue, private val stubborn: Boolean) {
    /** 積んだ仕事を、呼ばれたときに全部進める（時計を使わない）。 */
    private class Queue : CoroutineDispatcher() {
        private val blocks = ArrayDeque<Runnable>()

        override fun dispatch(context: CoroutineContext, block: Runnable) = blocks.addLast(block)

        fun drain() {
            var count = 0
            while (blocks.isNotEmpty()) {
                blocks.removeFirst().run()
                check(count++ < 10_000) { "止まらない" }
            }
        }
    }

    private class Request(val id: Int, val endpoint: String, val reply: CompletableDeferred<JsonValue>)

    private val queue = Queue()
    private val job = Job()
    private val scope = CoroutineScope(queue + job)
    private val store = SduiStore(state = document.state)
    private val requests = mutableListOf<Request>()
    private val waiting = mutableListOf<Request>()
    private val running = mutableSetOf<Char>()
    private val fetcher = SduiDataFetcher { body ->
        val request = Request(requests.size, (body["endpoint"] as JsonValue.Str).value, CompletableDeferred())
        requests += request
        waiting += request
        try {
            if (stubborn) withContext(NonCancellable) { request.reply.await() } else request.reply.await()
        } finally {
            waiting -= request
        }
    }
    private val sources = SduiDataSources(store, document.data, fetcher, scope)
    private val runner =
        SduiActionRunner(store, document.actions, fetcher = fetcher, reload = sources::reload, loadMore = sources::loadMore)
    private var shown = false
    private var dataFailed = false
    private var searched = false

    private fun tapSetting(key: Char, name: String) = (table["taps"]?.get("$key")?.get(name) as? JsonValue.Str)?.value

    private fun flag(key: Char): Boolean =
        tapSetting(key, "flag")?.let { store.value(JsonPath.of("state", it)) == JsonValue.Bool(true) } ?: false

    private fun data(name: String, field: String) = store.value(JsonPath.of("data", name, field))

    /** 同じボタンの列が走っている間は捨てる（仕様 10 節の `drop`）。 */
    private fun tap(key: Char) {
        val action = document.actions.getValue(checkNotNull(tapSetting(key, "action")))
        if (!running.add(key)) return
        scope.launch {
            runner.run(action, "tap.$key")
            running -= key
        }
        queue.drain()
    }

    private fun show(value: Boolean) {
        shown = value
        if (value) sources.start() else sources.stop()
        queue.drain()
    }

    private fun answer(request: Request, key: Char) {
        val reply = """{"from": ${request.id}, "items": [${request.id}], "more": true}"""
        when (key) {
            'x' -> request.reply.completeExceptionally(SduiError("offline"))
            'u' -> request.reply.completeExceptionally(SduiError("unauthorized", JsonValue.parse("""{"status": 401}""")))
            else -> request.reply.complete(JsonValue.parse(reply))
        }
        if (key in "xu" && !request.endpoint.startsWith("add")) dataFailed = true
        queue.drain()
    }

    /** 起きられない手なら `false`。 */
    private fun step(key: Char, problems: MutableList<String>): Boolean {
        when (key) {
            'h' -> if (shown) show(false) else return false
            'v' -> if (!shown) show(true) else return false
            'o', 'x', 'u' -> answer(waiting.firstOrNull() ?: return false, key)
            'O' -> if (waiting.size > 1) answer(waiting.last(), key) else return false
            else -> {
                if (!shown || flag(key)) return false
                if (key == 'S') searched = true
                tap(key)
                val endpoint = tapSetting(key, "endpoint")
                if (endpoint != null && waiting.count { it.endpoint == endpoint } != 1) problems += "$endpoint の送信が 1 つでない"
            }
        }
        return true
    }

    private fun answerAll() {
        var count = 0
        while (waiting.isNotEmpty() && count++ < 100) answer(waiting.first(), 'o')
    }

    /** 見つけた食い違い。たどれない道順なら `null`。 */
    fun walk(walk: String): List<String>? {
        val problems = mutableListOf<String>()
        try {
            show(true)
            if (!walk.all { step(it, problems) }) return null
            answerAll()
            for (key in if (dataFailed) "A" else "ABM") if (flag(key)) problems += "$key の印が残る"
            if (!shown) show(true)
            answerAll()
            for (name in listOf("items", "hits")) {
                val status = data(name, "status")
                if (status == JsonValue.Str("loading")) problems += "$name が loading のまま"
                if (status == JsonValue.Str("idle") && (name == "items" || searched)) problems += "$name を読まない"
            }
            if (data("items", "loadingMore") == JsonValue.Bool(true)) problems += "loadingMore のまま"
            val last = requests.last { it.endpoint == "items" }
            if (data("items", "status") == JsonValue.Str("success") && !dataFailed &&
                data("items", "value")["from"] != JsonValue.Number(last.id.toDouble())
            ) {
                problems += "items が最後の取得の返事でない"
            }
            if (!flag('A')) {
                tap('A')
                if (waiting.none { it.endpoint == "add" }) problems += "もう一度押しても送信しない"
            }
            return problems
        } finally {
            sources.close()
            job.cancel()
            queue.drain()
        }
    }
}
