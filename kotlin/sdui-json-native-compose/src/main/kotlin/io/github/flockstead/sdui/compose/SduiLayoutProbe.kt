package io.github.flockstead.sdui.compose

import androidx.compose.foundation.background
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.boundsInRoot
import androidx.compose.ui.layout.onGloballyPositioned
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.document.SduiNode
import io.github.flockstead.sdui.core.style.SduiStyle
import io.github.flockstead.sdui.core.style.SduiTextStyle

/**
 * 配置の検査の記録係（[SduiLayoutRecording]）があれば、このノードの外枠と見えている所、枠に掛けたスタイル [style] と文字の見た目を
 * 残す。無ければ何もしない。
 */
@Composable
internal fun layoutProbe(
    node: SduiNode,
    location: String,
    itemKeys: List<String>,
    props: Map<String, JsonValue>,
    propsLocation: String,
    context: SduiRenderContext,
    style: SduiStyle,
): Modifier {
    val recorder = LocalSduiLayoutRecorder.current ?: return Modifier
    val textStyle = SduiTextStyle.resolve(props, propsLocation, context.theme, null)
    val maxLines = textStyle.maxLines
    val background = SduiStyle.resolve(props, propsLocation, context.theme, null).background
    val text = ((props["text"] ?: props["title"] ?: props["label"]) as? JsonValue.Str)?.value
    // 描かなくなったら（visible で隠した・項目が消えた）記録から消す（前の枠と重なって見えないように）。
    DisposableEffect(recorder, location, itemKeys) { onDispose { recorder.forget(location, itemKeys) } }
    // 配置が変わらずに描き直した（読み込みで色が変わった・値の動きの途中）ときも、記録の見た目を今の値にする（枠を測り直すのは
    // 配置が変わったときだけなので）。
    SideEffect {
        recorder.frame(location, itemKeys)?.let { recorded ->
            recorded.background = background
            recorded.props = props
            recorded.style = style
            recorded.textStyle = textStyle
        }
    }
    return Modifier.onGloballyPositioned {
        val frame = it.unclippedBoundsInRoot()
        recorder.record(
            SduiLayoutRecorder.Frame(location, itemKeys, node.type, node.id, frame, it.boundsInRoot(), maxLines, text).also { recorded ->
                recorded.background = background
                recorded.props = props
                // 描画の記録：このノードの枠に掛けたスタイルと、文字の見た目。
                recorded.style = style
                recorded.textStyle = textStyle
            },
        )
    }
}
