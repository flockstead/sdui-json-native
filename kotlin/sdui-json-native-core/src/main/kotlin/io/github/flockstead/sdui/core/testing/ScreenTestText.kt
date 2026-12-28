package io.github.flockstead.sdui.core.testing

import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.component.SduiTextSpan
import io.github.flockstead.sdui.core.expression.SduiTemplate

/** ノードに出る文字を引く `props` のキー（前のものが勝つ）。 */
private val TEXT_KEYS = listOf("text", "title", "label")

/**
 * 画面のテストの `expect.text` が比べる、ノードに出る文字。[props] は評価した `props`。`spans` のある `text` は、描くときと同じく
 * `text` を使わず、部分の `text` をつなぐ（読めない部分は空文字。仕様 13.6 節）。
 */
internal fun screenTestText(type: String, props: Map<String, JsonValue>): JsonValue {
    val spans = if (type == "text") props["spans"]?.arrayValue else null
    if (spans == null) return TEXT_KEYS.firstNotNullOfOrNull { props[it] } ?: JsonValue.Null
    return JsonValue.Str(
        spans.take(SduiTextSpan.MAX_SPANS).joinToString("") { span ->
            when (val text = span["text"]) {
                is JsonValue.Str, is JsonValue.Number, is JsonValue.Bool -> SduiTemplate.embed(text)
                else -> ""
            }
        },
    )
}
