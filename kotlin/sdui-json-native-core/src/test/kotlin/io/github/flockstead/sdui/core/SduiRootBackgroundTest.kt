package io.github.flockstead.sdui.core

import io.github.flockstead.sdui.core.document.SduiDocument
import io.github.flockstead.sdui.core.style.SduiColor
import io.github.flockstead.sdui.core.style.SduiColorScheme
import io.github.flockstead.sdui.core.style.SduiTheme
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.fail

/** 画面のいちばん外の背景の色の表 `schema/samples/root-background`。Swift の `SduiRootBackgroundTests` と同じ。 */
class SduiRootBackgroundTest {
    @Test
    fun rootBackgroundTable() {
        val cases = Samples.rows("root-background/cases.json")
        for (c in cases) {
            val name = c["name"]?.stringValue
            val theme = c["theme"]?.let { json -> SduiTheme.parse(json) { fail("$name: $it") } }
            val document = SduiDocument.parse(assertNotNull(c["document"], name))
            for (scheme in SduiColorScheme.entries) {
                val expected = assertNotNull(c[scheme.name.lowercase()], name).stringValue?.let { SduiColor.parse(it) }
                assertEquals(expected, document.rootBackground(theme, scheme), "$name ($scheme)")
            }
        }
    }
}
