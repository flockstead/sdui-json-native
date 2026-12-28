package io.github.flockstead.sdui.core.component

import io.github.flockstead.sdui.core.JsonPath
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.expression.SduiTemplate
import io.github.flockstead.sdui.core.style.PropReader
import io.github.flockstead.sdui.core.valueAt

/**
 * `picker` の `options`（13.1 節）。無い・`null` は空。配列でなければ報告して空。要素は `{value, label}` で、読めない要素・
 * `value` が前の要素と等しい要素は報告して除く。[SduiComponent.Picker.MAX_OPTIONS] を超えた分は `options` に 1 回報告して読まない。
 * 店の一覧のような `{id, name}` の並びは、`valueKey`・`labelKey` に要素の中のパスを書いて読む（省くと `value`・`label`）。
 */
internal fun PropReader.pickerOptions(): List<SduiComponent.Picker.Option> {
    val valueKey = optionKey("valueKey", "value")
    val labelKey = optionKey("labelKey", "label")
    val items = read("options", "an array of {value, label}") { it.arrayValue } ?: return emptyList()
    val cap = SduiComponent.Picker.MAX_OPTIONS
    if (items.size > cap) reportAt("options", "at most $cap options")
    val options = mutableListOf<SduiComponent.Picker.Option>()
    // 式の `==` で等しい値を同じキーにする（描き直しのたびに読むので、前の要素すべてとは比べない）。
    // 文字列はコードポイントの並び（String の equals）、数値は -0 と 0 を同じに。文字列と数値（"1" と 1）は別。
    val seen = HashSet<JsonValue>()
    for ((i, item) in items.take(cap).withIndex()) {
        if (item !is JsonValue.Object) {
            reportAt("options.$i", "expected {value, label}")
            continue
        }
        val value = item.valueAt(valueKey) ?: JsonValue.Null
        if (value !is JsonValue.Str && value !is JsonValue.Number && value !is JsonValue.Bool) {
            reportAt("options.$i.$valueKey", "expected a string, number or bool")
            continue
        }
        val key = if (value is JsonValue.Number && value.value == 0.0) JsonValue.Number(0.0) else value
        if (!seen.add(key)) {
            reportAt("options.$i.$valueKey", "the same value is already an option")
            continue
        }
        val label = when (val raw = item.valueAt(labelKey)) {
            null, JsonValue.Null -> SduiTemplate.embed(value)
            is JsonValue.Array, is JsonValue.Object -> {
                reportAt("options.$i.$labelKey", "expected a string, number or bool")
                SduiTemplate.embed(value)
            }
            else -> SduiTemplate.embed(raw)
        }
        options += SduiComponent.Picker.Option(value, label)
    }
    return options
}

/** 要素の中のパス（点で区切る。`table` の列の `key` と同じ）。無い・`null` は [fallback]、読めなければ報告して [fallback]。 */
private fun PropReader.optionKey(key: String, fallback: String): JsonPath =
    read(key, "a dot-separated path such as \"id\"") { v -> v.stringValue?.let { JsonPath.parse(it) } } ?: JsonPath(listOf(fallback))
