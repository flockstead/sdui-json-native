package io.github.flockstead.sdui.compose.navigation

import androidx.compose.foundation.background
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.ColorScheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance
import io.github.flockstead.sdui.core.style.SduiAppearance

/**
 * [appearance] が `light` / `dark` で、アプリの [MaterialTheme] の背景がその見た目でない（明るさが逆）なら、Material の標準の
 * ライト / ダークの色にする。合っていれば、アプリの色をそのまま使う。固定していなければ、アプリが [MaterialTheme] の色を
 * 決めていない（Material の標準のライトのまま）ときだけ、端末の見た目の標準の色にする（中の文字は端末に合わせて白くなるため）。
 */
@Composable
internal fun FixedMaterialTheme(appearance: SduiAppearance?, content: @Composable () -> Unit) {
    val app = MaterialTheme.colorScheme
    // いつも読む（枝の中だけで読むと、見た目の固定が付いたときに Compose が中の画面を作り直す）。
    val system = isSystemInDarkTheme()
    val dark = when (appearance) {
        SduiAppearance.LIGHT -> false
        SduiAppearance.DARK -> true
        SduiAppearance.SYSTEM, null -> if (isUnsetScheme(app)) system else null
    }
    val scheme = when {
        dark == null || dark == (app.background.luminance() < 0.5f) -> app
        dark -> darkColorScheme()
        else -> lightColorScheme()
    }
    // 枝で分けない（端末の切り替えで中の画面が作り直され、state が消えないように）。
    MaterialTheme(colorScheme = scheme, content = content)
}

/** [MaterialTheme] を置いていない（か、色を 1 つも変えていない）ときの色か。`ColorScheme` は値で比べられないので、色を 1 つずつ見る。 */
private fun isUnsetScheme(scheme: ColorScheme): Boolean = SCHEME_COLORS.all { it(scheme) == it(STANDARD_LIGHT) }

private val STANDARD_LIGHT = lightColorScheme()

private val SCHEME_COLORS: List<(ColorScheme) -> Color> = listOf(
    ColorScheme::primary, ColorScheme::onPrimary, ColorScheme::primaryContainer, ColorScheme::onPrimaryContainer,
    ColorScheme::inversePrimary, ColorScheme::secondary, ColorScheme::onSecondary, ColorScheme::secondaryContainer,
    ColorScheme::onSecondaryContainer, ColorScheme::tertiary, ColorScheme::onTertiary, ColorScheme::tertiaryContainer,
    ColorScheme::onTertiaryContainer, ColorScheme::background, ColorScheme::onBackground, ColorScheme::surface,
    ColorScheme::onSurface, ColorScheme::surfaceVariant, ColorScheme::onSurfaceVariant, ColorScheme::surfaceTint,
    ColorScheme::inverseSurface, ColorScheme::inverseOnSurface, ColorScheme::error, ColorScheme::onError,
    ColorScheme::errorContainer, ColorScheme::onErrorContainer, ColorScheme::outline, ColorScheme::outlineVariant,
    ColorScheme::scrim, ColorScheme::surfaceBright, ColorScheme::surfaceDim, ColorScheme::surfaceContainer,
    ColorScheme::surfaceContainerHigh, ColorScheme::surfaceContainerHighest, ColorScheme::surfaceContainerLow, ColorScheme::surfaceContainerLowest,
)
