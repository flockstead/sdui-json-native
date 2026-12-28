package io.github.flockstead.sdui.core

import io.github.flockstead.sdui.core.component.SduiEnteredValue
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.fail

/** `value` で値を映す入力（仕様 13.1 節「サーバの値を映す」）が見せる値。Swift と同じ表 `schema/samples/entered-value/basic.json` で確かめる。 */
class EnteredValueTest {
    @Test
    fun entersAsInTheTable() {
        val file = Samples.files("entered-value").firstOrNull() ?: fail("the table is missing")
        val cases = Samples.rows(file)
        for (case in cases) {
            var entered = SduiEnteredValue()
            case["steps"]?.arrayValue.orEmpty().forEachIndexed { i, step ->
                val value = step["value"] ?: JsonValue.Null
                entered = when (val op = step["op"]?.stringValue) {
                    "moved" -> entered.moved(value)
                    "released" -> entered.released()
                    "entered" -> entered.entered(value, accepted = step["accepted"] == JsonValue.Bool(true))
                    "settled" -> entered.settled()
                    else -> fail("unknown op: $op")
                }
                assertEquals(step["shown"], entered.shown, "${case["name"]?.stringValue}: step $i")
            }
        }
    }
}
