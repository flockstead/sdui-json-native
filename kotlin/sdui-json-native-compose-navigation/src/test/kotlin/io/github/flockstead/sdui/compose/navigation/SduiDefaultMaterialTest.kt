package io.github.flockstead.sdui.compose.navigation

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.test.junit4.createComposeRule
import io.github.flockstead.sdui.core.style.SduiAppearance
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** アプリが `MaterialTheme` を置かないとき、ホストの地は端末の見た目に合わせる（ダークの端末で、明るい地に白い文字を描かない）。 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class SduiDefaultMaterialTest {
    @get:Rule
    val rule = createComposeRule()

    @Test
    @Config(qualifiers = "night")
    fun followsTheDarkDeviceWithoutAnAppTheme() {
        assertEquals(true, background().luminance() < 0.5f)
    }

    @Test
    @Config(qualifiers = "notnight")
    fun staysLightOnTheLightDevice() {
        assertEquals(true, background().luminance() > 0.5f)
    }

    /** アプリが色を決めていれば、端末がダークでもそのまま使う。 */
    @Test
    @Config(qualifiers = "night")
    fun keepsTheColorsOfTheApp() {
        // 1 色だけ変えたものも、アプリが決めた色とみなす。
        val brand = lightColorScheme(secondary = Color(0xFF6B4A2F))
        assertEquals(brand.background, background { MaterialTheme(colorScheme = brand, content = it) })
    }

    /** 見た目の固定が付いたり外れたりしても、中の画面を作り直さない（作り直すと固定が外れ、付け外しを繰り返して止まらない）。 */
    @Test
    fun keepsTheScreenWhenTheAppearanceIsFixed() {
        var appearance by mutableStateOf<SduiAppearance?>(null)
        var made = 0
        rule.setContent { FixedMaterialTheme(appearance) { DisposableEffect(Unit) { made += 1; onDispose {} } } }
        for (next in listOf(SduiAppearance.DARK, null, SduiAppearance.LIGHT, SduiAppearance.SYSTEM)) {
            rule.runOnIdle { appearance = next }
            rule.waitForIdle()
        }
        assertEquals(1, made)
    }

    /** ホストの中の画面から見た、Material の地の色。 */
    private fun background(app: @Composable (@Composable () -> Unit) -> Unit = { it() }): Color {
        var seen = Color.Unspecified
        rule.setContent {
            app { SduiNavigationHost(root = "home") { _, _ -> seen = MaterialTheme.colorScheme.background } }
        }
        rule.waitForIdle()
        return seen
    }
}
