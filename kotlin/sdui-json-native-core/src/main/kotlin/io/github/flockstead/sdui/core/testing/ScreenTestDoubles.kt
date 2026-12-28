package io.github.flockstead.sdui.core.testing

import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.action.SduiActionHandler
import io.github.flockstead.sdui.core.action.SduiActionResult
import io.github.flockstead.sdui.core.action.SduiDataFetcher
import io.github.flockstead.sdui.core.action.SduiError
import io.github.flockstead.sdui.core.document.SduiAction
import io.github.flockstead.sdui.core.document.SduiActionList
import io.github.flockstead.sdui.core.document.SduiAlertStyle
import io.github.flockstead.sdui.core.document.SduiNavigationTransition
import io.github.flockstead.sdui.core.document.SduiPresentation

/**
 * アプリに渡ったアクションを記録し、`given.actions` の返事を返すハンドラ。返事が配列なら、同じキーのアクションが来るたびに順に使い、
 * 尽きたら書かなかったときと同じにする。
 */
internal class RecordingHandler(
    private val calls: MutableList<JsonValue>,
    private val responses: Map<String, JsonValue>,
) : SduiActionHandler {
    /** キー → 配列の返事を使った数。 */
    private val used = HashMap<String, Int>()

    /** 開いた画面が返した結果を待つ `onResult` と、その値（手順の後に順に走らせる）。 */
    val results = ArrayDeque<Pair<SduiActionList, JsonValue>>()

    override suspend fun handle(action: SduiAction): SduiActionResult {
        val described = describe(action)
        calls += JsonValue.Object(linkedMapOf<String, JsonValue>("type" to JsonValue.Str(action.typeName)) + described.objectValue.orEmpty())
        val key = if (action is SduiAction.Custom) "custom:${action.name}" else action.typeName
        val reply = answer(key, if (action is SduiAction.Alert) SduiActionResult.NotHandled else SduiActionResult.Handled())
        // navigate の handled の値（null でないもの）は、開いた画面が back の result で返した値とみなす。root は onResult を走らせない（仕様 1.5 節）。
        if (action is SduiAction.Navigate && action.presentation != SduiPresentation.Root && (action.onResult.steps.isNotEmpty() || action.onResult.finally.isNotEmpty())) {
            val result = (reply as? SduiActionResult.Handled)?.result
            if (result != null && result != JsonValue.Null) results.addLast(action.onResult to result)
        }
        return reply
    }

    /**
     * `reload`・`loadMore` を `{type, source}` で記録し、`given.actions` の同じ `type` の返事を返す（書かなければ成功）。
     * 取得はしないので、データソースの値は変わらない（読み直した後の様子は `data` の手順で書く）。
     */
    fun dataAction(type: String, source: String): SduiActionResult {
        calls += JsonValue.Object(linkedMapOf("type" to JsonValue.Str(type), "source" to JsonValue.Str(source)))
        return answer(type, SduiActionResult.Handled())
    }

    /** [key] の返事（配列なら次の 1 つ）。書いていない・尽きたら [unwritten]。 */
    private fun answer(key: String, unwritten: SduiActionResult): SduiActionResult {
        val written = responses[key]
        val response = written?.arrayValue?.let { list ->
            val n = used[key] ?: 0
            used[key] = n + 1
            list.getOrNull(n)
        } ?: written?.takeIf { it.arrayValue == null }
        if (response == null) return unwritten
        response["handled"]?.let { return SduiActionResult.Handled(it) }
        response["failed"]?.stringValue?.let { return SduiActionResult.Failed(SduiError(it, response["data"] ?: JsonValue.Null)) }
        return SduiActionResult.NotHandled
    }

    /** 評価し終えたアクションの中身（共有の表 `schema/samples/actions` の calls と同じ形）。 */
    private fun describe(action: SduiAction): JsonValue = when (action) {
        is SduiAction.Navigate -> obj(
            *listOfNotNull(
                "route" to action.route,
                "params" to action.params,
                "presentation" to JsonValue.Str(action.presentation.rawValue),
                (action.presentation as? SduiPresentation.Sheet)?.let { "detents" to JsonValue.Array(it.sheet.detents.map { JsonValue.Str(it.rawValue) }) },
                action.presentation.transition.takeIf { it != SduiNavigationTransition.STANDARD }?.let { "transition" to JsonValue.Str(it.rawValue) },
            ).toTypedArray(),
        )
        is SduiAction.OpenURL -> obj("url" to action.url)
        is SduiAction.Back -> action.result?.let { obj("result" to it) } ?: obj()
        is SduiAction.Track -> obj("name" to action.name, "params" to action.params)
        is SduiAction.Custom -> obj("name" to JsonValue.Str(action.name), "params" to action.params)
        is SduiAction.Alert -> JsonValue.Object(
            listOfNotNull(
                "title" to action.title,
                "message" to action.message,
                "buttons" to JsonValue.Array(action.buttons.map { obj("label" to it.label, "role" to JsonValue.Str(it.role.rawValue)) }),
                ("style" to JsonValue.Str(action.style.rawValue)).takeIf { action.style != SduiAlertStyle.ALERT },
            ).toMap(),
        )
        is SduiAction.Toast -> obj("message" to action.message)
        is SduiAction.Share -> obj("text" to action.text, "url" to action.url)
        is SduiAction.Copy -> obj("text" to action.text)
        is SduiAction.Haptic -> obj("style" to JsonValue.Str(action.style.rawValue))
        is SduiAction.Unknown -> action.params.takeIf { it is JsonValue.Object } ?: obj()
        else -> obj()
    }

    private fun obj(vararg pairs: Pair<String, JsonValue>): JsonValue = JsonValue.Object(linkedMapOf(*pairs))
}

/** `given.fetch` の返事（`{ok: 値}` / `{fail: 文言, data?}`）を順に返す取得。尽きたら失敗。渡された中身は [requests] に残す。 */
internal class QueueFetcher(responses: List<JsonValue>, private val requests: MutableList<JsonValue>) : SduiDataFetcher {
    private val queue = ArrayDeque(responses)

    override suspend fun fetch(request: JsonValue): JsonValue {
        requests += request
        val response = queue.removeFirstOrNull() ?: throw SduiError("given.fetch に返事が残っていない")
        response["ok"]?.let { return it }
        throw SduiError(response["fail"]?.stringValue ?: "", response["data"] ?: JsonValue.Null)
    }
}
