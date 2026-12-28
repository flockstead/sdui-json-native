package io.github.flockstead.sdui.core.testing

import io.github.flockstead.sdui.core.JsonKeys
import io.github.flockstead.sdui.core.JsonValue

/** 画面の `state` に `given.state` を重ねる。オブジェクトどうしは入れ子まで重ね、ほか（`null` を含む）は置き換える。画面のユニットテストと状態をたどる検査で同じ。 */
internal fun mergeGivenState(base: JsonValue, over: Map<String, JsonValue>): JsonValue {
    val out = LinkedHashMap(base.objectValue.orEmpty())
    for ((key, value) in over) put(out, key, value)
    return JsonValue.Object(out)
}

private fun merge(base: JsonValue?, over: JsonValue): JsonValue {
    if (base !is JsonValue.Object || over !is JsonValue.Object) return over
    val out = LinkedHashMap(base.fields)
    for ((key, value) in over.fields) put(out, key, value)
    return JsonValue.Object(out)
}

/** Store の書き込みと同じく、正規等価なキーが既にあればその綴りのキーに重ねる（Swift の `Dictionary` と同じ結果）。 */
private fun put(out: LinkedHashMap<String, JsonValue>, key: String, value: JsonValue) {
    val existing = JsonKeys.existing(out, key) ?: key
    out[existing] = merge(out[existing], value)
}
