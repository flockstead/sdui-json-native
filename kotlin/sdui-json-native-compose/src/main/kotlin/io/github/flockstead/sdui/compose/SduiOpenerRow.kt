package io.github.flockstead.sdui.compose

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp

/**
 * 押すと選ぶものが開く入力（`picker`・`datePicker`）の、閉じているときの行。[text] を先頭に（何も選んでいなければ [placeholder] で薄く）、
 * 開く印を末尾に置く。Swift の `SduiOpenerLabel` と同じ。
 */
@Composable
internal fun SduiOpenerRow(name: String?, text: String, placeholder: Boolean, textStyle: TextStyle, hugs: Boolean, modifier: Modifier) {
    Row(
        modifier.sduiInputName(name, text).hugsContentWidth(hugs),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        BasicText(
            text,
            Modifier.weight(1f).alpha(if (placeholder) PLACEHOLDER_ALPHA else 1f),
            style = textStyle,
            // 1 行に収め、入りきらなければ末尾を … で切る（折り返して日付が割れないように。仕様 13.1 節）。
            maxLines = 1,
            softWrap = false,
            overflow = TextOverflow.Ellipsis,
        )
        // 開く印は飾り（読み上げは「選んだ項目、プルダウン」。印の文字は読ませない）。
        BasicText("▾", Modifier.clearAndSetSemantics {}, style = textStyle)
    }
}

private const val PLACEHOLDER_ALPHA = 0.5f
