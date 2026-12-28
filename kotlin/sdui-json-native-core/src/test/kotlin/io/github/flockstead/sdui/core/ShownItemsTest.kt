package io.github.flockstead.sdui.core

import io.github.flockstead.sdui.core.component.SduiShownItems
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.fail

/** `schema/samples/lists/shown.json`。Swift 側（`ShownItemsTests`）と同じ表・同じ判定。 */
class ShownItemsTest {
    @Test
    fun shownTable() {
        val cases = Samples.rows("lists/shown.json")
        for (c in cases) {
            val name = c["name"]?.stringValue ?: "?"
            val count = c["count"]?.numberValue?.toInt() ?: fail("$name: count")
            fun numbers(key: String): List<Int?> = (c[key]?.arrayValue ?: fail("$name: $key")).map { it.numberValue?.toInt() }
            val shown = SduiShownItems(count, numbers("hidden").filterNotNull().toSet())
            assertEquals(count, shown.count, name)
            assertEquals(numbers("indices"), shown.indices, name)
            assertEquals(numbers("end"), (0 until count).map { shown.endIndex(it) }, name)
            assertEquals(numbers("start"), (0 until count).map { shown.startIndex(it) }, name)
            assertEquals(shown.indices, (0 until count).filter { shown.isShown(it) }, name)
            for (outside in listOf(-1, count)) {
                assertNull(shown.endIndex(outside), name)
                assertNull(shown.startIndex(outside), name)
            }
        }
    }
}
