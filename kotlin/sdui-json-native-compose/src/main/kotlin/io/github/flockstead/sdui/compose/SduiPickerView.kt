package io.github.flockstead.sdui.compose

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Popup
import androidx.compose.ui.window.PopupProperties
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.component.SduiComponent
import kotlinx.coroutines.flow.first

/**
 * `picker`（仕様 13.1 節）。横に広がり（`row` の中では残りを分け合う）、選んでいる選択肢の文字（無ければ `placeholder` を薄く）を先頭に、
 * 印を末尾に置く。押すと選択肢の一覧を重ねて出し、選ばれたらコアの `Picker.select` で書くかを決めて書く（今の値と同じなら書かない）。
 */
@Composable
internal fun SduiPickerView(
    name: String?,
    picker: SduiComponent.Picker,
    selected: Int?,
    latest: () -> JsonValue,
    textStyle: TextStyle,
    hugs: Boolean,
    modifier: Modifier,
    commit: (JsonValue) -> Unit,
) {
    val enabled = !picker.disabled && (picker.bind != null || picker.showsValue)
    // 選択肢が無ければ開かない。選べなくなったら閉じた状態に戻す（また選べるようになった時に勝手に開かないように）。
    val opens = enabled && picker.options.isNotEmpty()
    var expanded by rememberSduiOpenState(opens)
    val selectedOption = selected?.let { picker.options.getOrNull(it) }
    val text = selectedOption?.label ?: picker.placeholder
    // 押せないときは背景・枠線を含めて全体を薄くする（button と同じ）。
    Box(Modifier.alpha(if (enabled) 1f else DISABLED_ALPHA).then(modifier).fillsWidth(hugs), propagateMinConstraints = hugs) {
        SduiOpenerRow(
            name,
            text,
            placeholder = selectedOption == null,
            textStyle,
            hugs,
            Modifier.fillsWidth(hugs).clickable(enabled = enabled, role = Role.DropdownList) { expanded = opens },
        )
        if (expanded && opens) {
            val dark = isSystemInDarkTheme()
            val maxHeight = sduiMenuMaxHeight(360.dp)
            // 長い一覧（都道府県など）でも、選んでいる項目が見える所から開く（前後があると分かるように、手前の 2 つも見せる）。
            val list = rememberLazyListState(initialFirstVisibleItemIndex = maxOf(0, (selected ?: 0) - 2))
            KeepSelectedOptionShown(list, selected)
            Popup(
                alignment = Alignment.TopStart,
                onDismissRequest = { expanded = false },
                properties = PopupProperties(focusable = true),
            ) {
                // 一覧の背景はこちらで決めるので、文字色も背景に合わせる（ノードの色の指定で読めなくならないように）。
                val menuText = textStyle.copy(color = if (dark) Color.White else Color.Black)
                val mark = rememberSduiMenuWidth(listOf("✓"), menuText, extra = emptyList(), min = 16.dp, max = MENU_MAX_WIDTH)
                val labels = remember(picker.options) { picker.options.map { it.label } }
                LazyColumn(
                    Modifier
                        // 左右の余白 16 ずつと、印と文字の間 8。
                        .width(rememberSduiMenuWidth(labels, menuText, extra = listOf(16.dp, mark, 8.dp, 16.dp), min = 160.dp, max = MENU_MAX_WIDTH))
                        .heightIn(max = maxHeight)
                        .shadow(8.dp, MENU_SHAPE)
                        .background(if (dark) MENU_DARK else Color.White, MENU_SHAPE),
                    state = list,
                    contentPadding = PaddingValues(vertical = 6.dp),
                ) {
                    itemsIndexed(picker.options) { index, option ->
                        Row(
                            Modifier
                                .fillMaxWidth()
                                .selectable(selected = index == selected) {
                                    expanded = false
                                    picker.select(index, latest())?.let(commit)
                                }
                                .padding(horizontal = 16.dp, vertical = 10.dp),
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            // 選んでいることは selectable が読み上げるので、印の文字は読ませない。
                            BasicText(
                                if (index == selected) "✓" else "",
                                Modifier.width(mark).clearAndSetSemantics {},
                                style = menuText,
                            )
                            BasicText(option.label, Modifier.weight(1f), style = menuText)
                        }
                    }
                }
            }
        }
    }
}

/** 窓が低い・文字が大きいなどで、手前の 2 つを見せると選んでいる項目が収まらないときは、選んでいる項目から見せる（開いたときに 1 回だけ）。 */
@Composable
private fun KeepSelectedOptionShown(list: LazyListState, selected: Int?) {
    var placed by rememberSaveable { mutableStateOf(false) }
    LaunchedEffect(Unit) {
        if (placed || selected == null) return@LaunchedEffect
        val layout = snapshotFlow { list.layoutInfo }.first { it.visibleItemsInfo.isNotEmpty() }
        val row = layout.visibleItemsInfo.find { it.index == selected }
        if (row == null || row.offset + row.size > layout.viewportEndOffset) list.scrollToItem(selected)
        placed = true
    }
}

private val MENU_SHAPE = RoundedCornerShape(12.dp)
private val MENU_MAX_WIDTH = 320.dp
private val MENU_DARK = Color(0xFF2C2C2E)
private const val DISABLED_ALPHA = 0.4f
