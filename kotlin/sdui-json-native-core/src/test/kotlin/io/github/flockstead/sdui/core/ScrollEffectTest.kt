package io.github.flockstead.sdui.core

import io.github.flockstead.sdui.core.action.SduiRefreshRule
import io.github.flockstead.sdui.core.component.SduiAxis
import io.github.flockstead.sdui.core.document.SduiDocument
import io.github.flockstead.sdui.core.document.SduiScrollEffect
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.fail

/** 共有の表 `schema/samples/scroll-effect/transform.json`（`scrollEffect` の見た目の変化）。Swift の `ScrollEffectTests` と同じ。 */
class ScrollEffectTest {
    @Test
    fun transformTable() {
        val rows = Samples.rows("scroll-effect/transform.json", "rows")

        for (row in rows) {
            val e = row["effect"] ?: fail("effect")
            val effect = SduiScrollEffect(
                stretch = e["stretch"]?.boolValue ?: false,
                parallax = e["parallax"]?.let { number(it) } ?: 0.0,
                fade = e["fade"]?.boolValue ?: false,
            )
            val actual = effect.transform(
                number(row["scrolled"]),
                number(row["pulled"]),
                number(row["height"]),
                row["reduceMotion"]?.boolValue ?: fail("reduceMotion"),
            )
            assertEquals(number(row["scale"]), actual.scale, 1e-9, "$row")
            assertEquals(number(row["translateY"]), actual.translateY, 1e-9, "$row")
            assertEquals(number(row["opacity"]), actual.opacity, 1e-9, "$row")
        }
    }

    /** 共有の表 `schema/samples/scroll-effect/stretch.json`（引き伸ばす子の決め方）。 */
    @Test
    fun stretchIndexTable() {
        val rows = Samples.rows("scroll-effect/stretch.json", "rows")
        for (row in rows) {
            val document = SduiDocument.parse(row["document"] ?: fail("document"))
            val shown = (row["shown"]?.arrayValue ?: fail("shown")).map { it.boolValue ?: false }
            val refreshes = SduiRefreshRule.of(document.body.events, SduiAxis.VERTICAL) == SduiRefreshRule.ENABLED
            val actual = SduiScrollEffect.stretchIndex(document.body.children, { shown[it] }, refreshes)
            val expected = (row["stretchIndex"] as? JsonValue.Number)?.value?.toInt()
            assertEquals(expected, actual, row["name"]?.stringValue)
        }
    }
}
