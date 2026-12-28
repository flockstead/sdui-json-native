package io.github.flockstead.sdui.compose

import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import kotlin.math.ceil

/**
 * 重ねて出す一覧（`picker` の選択肢・`menu` の項目）の幅。いちばん長い [labels] が 1 行で入る幅に、文字の前後の
 * [extra]（余白・印・アイコンの幅。並べるときと同じく 1 つずつ画素に丸めて足す）を足し、[min]〜[max] に収める。
 *
 * 一覧は見えている項目だけを組む `LazyColumn` なので、中身の幅を並べる側に聞けない（聞かずに項目を横いっぱいに
 * 広げると、短い項目だけでも [max] まで広がる）。上限に届いたら、残りの項目は測らない。
 */
@Composable
internal fun rememberSduiMenuWidth(labels: List<String>, style: TextStyle, extra: List<Dp>, min: Dp, max: Dp): Dp {
    val measurer = rememberTextMeasurer(cacheSize = 0)
    val density = LocalDensity.current
    return remember(measurer, density, labels, style, extra, min, max) {
        with(density) {
            val beside = extra.sumOf { it.roundToPx() }
            val room = max.toPx() - beside
            var widest = 0f
            for (label in labels) {
                // 端数で最後の 1 字が折り返さないように、画素に切り上げて 1 つ足す。
                widest = maxOf(widest, ceil(measurer.measure(label, style).size.width.toFloat()) + 1f)
                if (widest >= room) break
            }
            (widest + beside).toDp().coerceIn(min, max)
        }
    }
}

/**
 * 重ねて出す一覧の高さの上限。[max] と、画面の高さから上下に [MENU_WINDOW_MARGIN] ずつ引いた高さの小さい方
 * （Material 3 のメニューと同じ余白。横向きの電話で、先頭・末尾の項目が状態バーと下のバーの裏に入らないように）。
 */
@Composable
internal fun sduiMenuMaxHeight(max: Dp): Dp =
    (LocalConfiguration.current.screenHeightDp.dp - MENU_WINDOW_MARGIN * 2).coerceIn(MENU_WINDOW_MARGIN, max)

private val MENU_WINDOW_MARGIN = 48.dp
