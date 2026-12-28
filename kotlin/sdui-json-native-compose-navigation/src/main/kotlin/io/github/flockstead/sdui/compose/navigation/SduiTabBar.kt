package io.github.flockstead.sdui.compose.navigation

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.material3.Icon
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarDefaults
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationBarItemDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import io.github.flockstead.sdui.compose.sduiIconLookup
import io.github.flockstead.sdui.core.document.SduiAppTab

/**
 * 骨格の下のタブのバー（仕様 18 節）。[tint] は選んだタブの色、[background] は背景（無ければ Material 3 の既定のまま）。
 * [images] は骨格の `iconImage` の取れた画像。
 */
@Composable
internal fun TabBar(
    items: List<SduiAppTab>,
    selected: Int,
    tint: Color?,
    background: Color?,
    images: (SduiAppTab, Boolean) -> ImageBitmap?,
    onSelect: (Int) -> Unit,
) {
    val colors =
        if (tint == null) {
            NavigationBarItemDefaults.colors()
        } else {
            NavigationBarItemDefaults.colors(
                selectedIconColor = tint,
                selectedTextColor = tint,
                indicatorColor = tint.copy(alpha = tint.alpha * INDICATOR_ALPHA),
            )
        }
    NavigationBar(containerColor = background ?: NavigationBarDefaults.containerColor) {
        items.forEachIndexed { index, item ->
            val chosen = index == selected
            NavigationBarItem(
                selected = chosen,
                onClick = { onSelect(index) },
                icon = { TabIcon(item, chosen, images(item, chosen)) },
                label = { WithoutEnlargedText { TabLabel(item) } },
                colors = colors,
            )
        }
    }
}

/**
 * タブの名前。Material 3 は、名前のあるタブのアイコン（とバッジ）を読み上げから外すので、バッジの文字は名前の後に読ませる
 * （iOS のタブのバーも、名前の後にバッジの値を読む）。印（点）だけのバッジは読むものが無い。
 */
@Composable
private fun TabLabel(item: SduiAppTab) {
    val badge = item.badge
    val spoken = if (badge.isNullOrEmpty()) Modifier else Modifier.semantics { contentDescription = listOf(item.label, badge).filter { it.isNotEmpty() }.joinToString(", ") }
    Text(item.label, spoken, maxLines = 1, overflow = TextOverflow.Ellipsis)
}

/** タブのアイコンとバッジ。取れた画像 [image]（骨格の `iconImage`）があればそれ、無ければ名前の絵。アイコンの名前の決め方はコアの [SduiAppTab.iconName]（アプリの絵か組み込みにあるか）。 */
@Composable
private fun TabIcon(item: SduiAppTab, selected: Boolean, image: ImageBitmap?) {
    val lookup = sduiIconLookup()
    val vector = item.iconName(selected) { lookup(it) != null }?.let(lookup)
    OverlaidBadge(item.badge) {
        // 絵が無いときも、場所を空けて並びを揃える（ラベルは読み上げに使うので、絵には付けない）。
        when {
            image != null -> Icon(image, contentDescription = null, modifier = Modifier.size(24.dp))
            vector != null -> Icon(vector, contentDescription = null)
            else -> Box(Modifier.size(24.dp))
        }
    }
}

/** 選んだタブの印（溝）の不透明度。`tint` を薄くして敷く（Material 3 の secondaryContainer の役）。 */
private const val INDICATOR_ALPHA = 0.16f
