package io.github.flockstead.sdui.compose

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.requiredSize
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.compositeOver
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.layout.AlignmentLine
import androidx.compose.ui.layout.FirstBaseline
import androidx.compose.ui.layout.layout
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import io.github.flockstead.sdui.core.component.SduiComponent
import io.github.flockstead.sdui.core.component.SduiToggleVariant

private const val DISABLED_ALPHA = 0.4f

/**
 * `toggle`（仕様 13.1 節）。横に広がり（`row` の中では残りを分け合う）、文字を先頭に、スイッチを末尾に置く（iOS の `Toggle` と同じ並び。スイッチの形は Android の標準）。
 * 押されたら、Store から読み直した値を反転して書く（続けて押されても毎回反転する）。
 */
@Composable
internal fun SduiToggleView(
    name: String?,
    toggle: SduiComponent.Toggle,
    isOn: Boolean,
    latest: () -> Boolean,
    textStyle: TextStyle,
    hugs: Boolean,
    modifier: Modifier,
    commit: (Boolean) -> Unit,
) {
    val enabled = !toggle.disabled && (toggle.bind != null || toggle.showsValue)
    if (toggle.variant == SduiToggleVariant.CHECKBOX) {
        SduiCheckboxView(name, toggle, isOn, enabled, latest, textStyle, hugs, modifier, commit)
        return
    }
    // 押せないときは背景・枠線を含めて全体を薄くする（button と同じ）。
    Row(
        Modifier
            .keepSwitchWidth()
            .alpha(if (enabled) 1f else DISABLED_ALPHA)
            .then(modifier)
            .fillsWidth(hugs)
            .toggleable(value = isOn, enabled = enabled, role = Role.Switch) { commit(!latest()) }
            .sduiInputName(name)
            .hugsContentWidth(hugs),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        // 文字は残りの幅に収め、スイッチは潰さない。
        BasicText(toggle.label, Modifier.weight(1f), style = textStyle)
        SduiSwitchShape(isOn, toggle.tint?.compose ?: sduiAccent())
    }
}

/**
 * `toggle` の `variant: checkbox`（仕様 13.1 節）。箱を先頭に、文字を後ろに置き（Android の標準の並び）、行全体を押せる。
 * 箱は Material 3 の Checkbox（18dp・角 2dp・枠 2dp）の形にそろえ、オンは塗りとチェック（既定は Material 3 の onPrimary、`tint` があれば
 * 箱の明るさで白か黒）。文字が折り返したら箱は 1 行目にそろえる（iOS と同じ）。Material のライブラリには依存しない。
 */
@Composable
private fun SduiCheckboxView(
    name: String?,
    toggle: SduiComponent.Toggle,
    isOn: Boolean,
    enabled: Boolean,
    latest: () -> Boolean,
    textStyle: TextStyle,
    hugs: Boolean,
    modifier: Modifier,
    commit: (Boolean) -> Unit,
) {
    val base = if (isSystemInDarkTheme()) SWITCH_DARK else SWITCH_LIGHT
    val tint = toggle.tint?.compose ?: sduiAccent()
    val fill = tint ?: base.onTrack
    // チェックの色は、既定なら Material 3 の onPrimary（スイッチのつまみと同じ）、tint（かアプリの強調の色）があれば箱の明るさで白か黒
    // （半透明の色は地の色に重ねた明るさ）。
    val check =
        when {
            tint == null -> base.onThumb
            fill.compositeOver(base.offTrack).luminance() > 0.5f -> Color.Black
            else -> Color.White
        }
    Row(
        Modifier
            .alpha(if (enabled) 1f else DISABLED_ALPHA)
            .then(modifier)
            .fillsWidth(hugs)
            .toggleable(value = isOn, enabled = enabled, role = Role.Checkbox) { commit(!latest()) }
            .sduiInputName(name)
            .hugsContentWidth(hugs),
        horizontalArrangement = Arrangement.spacedBy(12.dp),
        verticalAlignment = Alignment.Top,
    ) {
        // 狭い取り分でも箱は縮めない（はみ出させる。iOS の固定の大きさと同じ）。
        Canvas(Modifier.requiredSize(24.dp).padding(3.dp)) {
            val corner = CornerRadius(2.dp.toPx())
            val stroke = 2.dp.toPx()
            if (isOn) {
                drawRoundRect(fill, cornerRadius = corner)
                val path =
                    Path().apply {
                        moveTo(size.width * 0.22f, size.height * 0.52f)
                        lineTo(size.width * 0.42f, size.height * 0.72f)
                        lineTo(size.width * 0.80f, size.height * 0.32f)
                    }
                drawPath(path, check, style = Stroke(width = stroke, cap = StrokeCap.Square, join = StrokeJoin.Miter))
            } else {
                drawRoundRect(
                    base.outline,
                    topLeft = Offset(stroke / 2, stroke / 2),
                    size = Size(size.width - stroke, size.height - stroke),
                    cornerRadius = corner,
                    style = Stroke(width = stroke),
                )
            }
        }
        // 1 行目の真ん中を箱の真ん中（12dp）にそろえる。
        BasicText(toggle.label, Modifier.weight(1f).firstLineCentered(12.dp), style = textStyle)
    }
}

/** 文字の 1 行目の真ん中が上から [center] に来るように、上に余白を足す（1 行目が箱より高ければ何もしない）。 */
private fun Modifier.firstLineCentered(center: Dp): Modifier =
    layout { measurable, constraints ->
        val placeable = measurable.measure(constraints)
        val first = placeable[FirstBaseline]
        // 1 行目の真ん中は、ベースラインから字の高さの半分ほど上（ベースラインの位置の 0.65 倍を目安にする）。
        val lineCenter = if (first == AlignmentLine.Unspecified) placeable.height / 2 else (first * 0.65f).toInt()
        val top = (center.roundToPx() - lineCenter).coerceAtLeast(0)
        layout(placeable.width, placeable.height + top) { placeable.placeRelative(0, top) }
    }

/**
 * スイッチの見た目。Android の標準（Material 3 の Switch。52×32 の溝、オンは塗りと 24dp のつまみ、オフは枠線と
 * 16dp のつまみ）にそろえ、端末のダークモードに合わせて色を変える。Material のライブラリには依存せず、色は
 * Material 3 の既定の配色（baseline）の値を写す。[tint]（`toggle` の `tint`）があれば、オンの溝をその色にし、つまみは溝の明るさで
 * 白か黒にする（iOS の `tint` と同じく、オンの色だけを変える）。
 */
@Composable
private fun SduiSwitchShape(isOn: Boolean, tint: Color?) {
    val base = if (isSystemInDarkTheme()) SWITCH_DARK else SWITCH_LIGHT
    val colors =
        if (tint == null) {
            base
        } else {
            // 半透明の色は、オフの溝の色に重ねた明るさで決める。
            val light = tint.compositeOver(base.offTrack).luminance() > 0.5f
            SwitchColors(tint, if (light) Color.Black else Color.White, base.offTrack, base.outline)
        }
    Box(
        Modifier
            .size(width = SWITCH_WIDTH, height = 32.dp)
            .background(if (isOn) colors.onTrack else colors.offTrack, CircleShape)
            .then(if (isOn) Modifier else Modifier.border(2.dp, colors.outline, CircleShape))
            .padding(horizontal = 4.dp),
        contentAlignment = if (isOn) Alignment.CenterEnd else Alignment.CenterStart,
    ) {
        Box(
            Modifier
                .padding(horizontal = if (isOn) 0.dp else 4.dp)
                .size(if (isOn) 24.dp else 16.dp)
                .background(if (isOn) colors.onThumb else colors.outline, CircleShape),
        )
    }
}

/**
 * 親の `row` が残りを分け合って、スイッチの幅（[SWITCH_WIDTH]）と文字との間隔より狭い取り分しか来なくても、スイッチを潰さない
 * （SwiftUI の `SduiMinimumWidthLayout` と同じ）。取り分の幅として振る舞い、はみ出した分は先頭側
 * （隣の `spacer` の側）に出す。
 */
private fun Modifier.keepSwitchWidth(): Modifier = layout { measurable, constraints ->
    // 文字との間隔（8dp）も残す（文字が空でも Row は間隔を取る）。
    val min = (SWITCH_WIDTH + 8.dp).roundToPx()
    val inner = if (constraints.maxWidth < min) constraints.copy(minWidth = min, maxWidth = min) else constraints
    val placeable = measurable.measure(inner)
    val width = placeable.width.coerceIn(constraints.minWidth, constraints.maxWidth)
    layout(width, placeable.height) { placeable.placeRelative(width - placeable.width, 0) }
}

private val SWITCH_WIDTH = 52.dp

/** スイッチの色（Material 3 の baseline の primary・onPrimary・surfaceContainerHighest・outline）。 */
private class SwitchColors(val onTrack: Color, val onThumb: Color, val offTrack: Color, val outline: Color)

private val SWITCH_LIGHT = SwitchColors(Color(0xFF6750A4), Color(0xFFFFFFFF), Color(0xFFE6E0E9), Color(0xFF79747E))
private val SWITCH_DARK = SwitchColors(Color(0xFFD0BCFF), Color(0xFF381E72), Color(0xFF36343B), Color(0xFF938F99))
