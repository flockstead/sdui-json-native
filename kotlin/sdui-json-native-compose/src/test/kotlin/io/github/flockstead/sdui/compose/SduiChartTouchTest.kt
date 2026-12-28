package io.github.flockstead.sdui.compose

import android.graphics.Color
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.test.TouchInjectionScope
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.click
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.unit.LayoutDirection
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.document.SduiDocument
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** `chart` の吹き出し（`tooltip`。仕様 13 節）を、なぞって動かす。 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [34], qualifiers = "w320dp-h400dp-mdpi")
class SduiChartTouchTest {
    @get:Rule
    val rule = createComposeRule()

    private val document = SduiDocument.parse(
        """{"body":{"type":"chart","props":{"variant":"bar","tooltip":true,"label":"day","height":200,
           "items":[{"day":"月","n":3},{"day":"火","n":"${'$'}{env.n}"},{"day":"水","n":5},{"day":"木 🌿","n":4}],
           "series":[{"name":"売上","value":"n"}]}}}""",
    )

    private val tapped = SduiDocument.parse(
        """{"body":{"type":"chart","props":{"variant":"bar","tooltip":true,"height":200,"items":"${'$'}{env.items}","series":[{"name":"売上","value":"n"}]}}}""",
    )

    /** なぞっている間に値が替わっても追い続け、離しても選んだまま。押すと消える。 */
    @Test
    fun aTraceFollowsTheFingerWhileValuesChangeAndStaysAfterLifting() {
        var n by mutableIntStateOf(1)
        rule.setContent { SduiView(document, env = JsonValue.Object(mapOf("n" to JsonValue.Number(n.toDouble())))) }
        assertEquals(emptyList<Int>(), dimmed())

        touch { down(at(0)) }
        touch { moveTo(at(1)) }
        assertEquals(listOf(0, 2, 3), dimmed())
        rule.runOnIdle { n = 2 }
        touch { moveTo(at(2)) }
        assertEquals("値が替わった後も指を追う", listOf(0, 1, 3), dimmed())
        touch { up() }
        assertEquals("離しても選んだまま", listOf(0, 1, 3), dimmed())

        touch { click(at(2)) }
        assertEquals("押すと消える", emptyList<Int>(), dimmed())
    }

    /** 出した後に項目の数・向きが替わっても、今の項目で選ぶ。 */
    @Test
    fun tapsUseTheCurrentItemsAndDirection() {
        var items by mutableStateOf("[]")
        var direction by mutableStateOf(LayoutDirection.Ltr)
        rule.setContent {
            CompositionLocalProvider(LocalLayoutDirection provides direction) {
                SduiView(tapped, env = JsonValue.Object(mapOf("items" to JsonValue.parse(items))))
            }
        }
        touch { click(at(2)) }
        items = """[{"n":3},{"n":3},{"n":3},{"n":3}]"""
        assertEquals(emptyList<Int>(), dimmed())
        touch { click(at(2)) }
        assertEquals(listOf(0, 1, 3), dimmed())
        touch { click(Offset(160f, 199f)) }
        assertEquals("項目の外を押すと消える", emptyList<Int>(), dimmed())

        direction = LayoutDirection.Rtl
        dimmed()
        touch { click(Offset(40f, 100f)) }
        assertEquals("左端の棒だけ濃い", 3, (0..3).count { red(Offset(35f + 77 * it, 170f)) > 160 })
        assertTrue(red(Offset(35f, 170f)) < 160)
    }

    private fun touch(block: TouchInjectionScope.() -> Unit) = rule.onRoot().performTouchInput(block)

    /** [item] 番目の棒の下の方。 */
    private fun at(item: Int) = Offset(50f + 77 * item, 170f)

    /** 描いて（押した所を決める形も描くときに決まる）、薄く描いている棒を返す（ほかの項目を選んでいるとき）。選んだ棒には縦の線が重なるので、どちらの色でもない。 */
    private fun dimmed(): List<Int> = (0..3).filter { red(at(it)) > 160 }

    private fun red(at: Offset): Int = Color.red(rule.onRoot().captureToImage().asAndroidBitmap().getPixel(at.x.toInt(), at.y.toInt()))
}
