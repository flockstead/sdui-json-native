package io.github.flockstead.sdui.compose.navigation

import androidx.compose.foundation.layout.Box
import androidx.compose.material3.Badge
import androidx.compose.material3.BadgedBox
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.layout
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.testTag
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.Dp

/** バッジ（仕様 1.4・18 節）。空文字は印（点）だけ、それ以外はその文字。 */
@Composable
internal fun BarBadge(text: String) {
    if (text.isEmpty()) Badge() else Badge { Text(text, maxLines = 1, overflow = TextOverflow.Ellipsis) }
}

/**
 * [content]（アイコン）の右上に重ねるバッジ。`null` は何も重ねない。アイコンは拡大しないので、重ねる文字も拡大しない（アイコンを隠さない）。
 * バッジが [room] より長ければ、はみ出す分だけアイコンの側へ寄せる（画面の端にあるボタンで切れないように）。
 * 読み上げはボタン・タブが名前と一緒にするので、バッジだけでは読まない。
 */
@Composable
internal fun OverlaidBadge(badge: String?, room: Dp = Dp.Infinity, content: @Composable () -> Unit) {
    if (badge == null) return content()
    val shifted = Modifier.layout { measurable, constraints ->
        val placed = measurable.measure(constraints)
        val over = if (room == Dp.Infinity) 0 else (placed.width - room.roundToPx()).coerceAtLeast(0)
        layout(placed.width, placed.height) { placed.placeRelative(-over, 0) }
    }
    BadgedBox(badge = { Box(shifted.clearAndSetSemantics { testTag = BADGE_TAG }) { WithoutEnlargedText { BarBadge(badge) } } }) { content() }
}

/** 重ねたバッジを、テストが探す印。 */
internal const val BADGE_TAG = "sdui-bar-badge"

/**
 * 端末の文字の大きさの設定で、標準より大きくしない（小さくする設定には従う）。幅の決まったタブのバーの名前などに使う
 * （iOS のタブのバーも、Material の View のタブのバーも、文字を拡大しない）。
 */
@Composable
internal fun WithoutEnlargedText(content: @Composable () -> Unit) {
    val density = LocalDensity.current
    if (density.fontScale <= 1f) return content()
    CompositionLocalProvider(LocalDensity provides Density(density.density, 1f), content = content)
}
