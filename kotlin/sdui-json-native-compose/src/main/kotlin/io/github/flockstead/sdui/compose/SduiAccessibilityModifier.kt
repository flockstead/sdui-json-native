package io.github.flockstead.sdui.compose

import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusEventModifierNode
import androidx.compose.ui.focus.FocusRequesterModifierNode
import androidx.compose.ui.focus.FocusState
import androidx.compose.ui.focus.requestFocus
import androidx.compose.ui.node.ModifierNodeElement
import androidx.compose.ui.node.SemanticsModifierNode
import androidx.compose.ui.node.invalidateSemantics
import androidx.compose.ui.platform.InspectorInfo
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.SemanticsPropertyReceiver
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.disabled
import androidx.compose.ui.semantics.focused
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.isTraversalGroup
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.onLongClick
import androidx.compose.ui.semantics.progressBarRangeInfo
import androidx.compose.ui.semantics.requestFocus
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.component.SduiComponent
import io.github.flockstead.sdui.core.document.SduiNode
import io.github.flockstead.sdui.core.style.SduiAccessibility

/**
 * 読み上げの指定（[SduiAccessibility.applied] の結果）を semantics に写す（仕様 12.1 節）。
 * 何を掛けるかはコアが決めるので、ここは置き換えるだけ。
 *
 * ノードの一番外（`clickable` などより外）に掛ける。同じノードの内側の semantics は、外の
 * `clearAndSetSemantics` で消えるので、`button` の役割・押す操作・長押し（[onLongPress]）・押せない状態・フォーカスはここで付け直す。
 * [framePressable] は `button` 以外で枠全体が押せるか（`onTap`・`onLongPress` のどちらかがある。仕様 13 節）、
 * [frameTaps] はそのとき `onTap` があるか。
 */
internal fun Modifier.sduiAccessibility(
    accessibility: SduiAccessibility,
    component: SduiComponent,
    onLongPress: (() -> Unit)? = null,
    framePressable: Boolean = false,
    frameTaps: Boolean = false,
    onTap: () -> Unit,
): Modifier {
    if (accessibility.hidden == true) return clearAndSetSemantics {}
    // 入力のラベルは欄の名前。値・操作を残すよう、欄の側が読み上げに足す（[inputName]）。
    if (component.isNamedInput) return this
    val button = component as? SduiComponent.Button
    val hint = accessibility.hint
    val heading = accessibility.heading == true
    val selected = accessibility.selected == true
    val label = accessibility.label
    if (label != null) {
        // 子孫と合わせて 1 つにし、子孫の文字の代わりにラベルを読む。
        // 押せるノードは 1 つの読み上げの要素として区切る。区切らないと、押せる祖先（`onTap` を付けたカードなど）の読み上げに
        // 溶けて、中のボタンだけを選べず、押せもしない（`clickable` が付ける区切りは、下の clearAndSetSemantics が消す）。
        val focusable = if (button != null) !button.disabled else framePressable
        val base = (if (button != null || framePressable) semantics(mergeDescendants = true) {} else this)
            .then(if (focusable) SduiSpokenFocusElement else Modifier)
        return base.clearAndSetSemantics {
            contentDescription = label
            if (heading) heading()
            if (selected) this.selected = true
            if (component is SduiComponent.Image || component is SduiComponent.Icon) role = Role.Image
            if (button == null && framePressable) {
                // 押せる枠は、画像・アイコンでもボタンとして読む（label の無いときの clickable と同じ）。
                role = Role.Button
                if (frameTaps) onClick(label = hint) { onTap(); true }
            }
            // 進み具合は作り直すと消えるので付け直す（「何パーセント」を読む。SwiftUI は要素をまとめ直さない）。
            if (component is SduiComponent.Progress) progressBarRangeInfo = component.rangeInfo
            if (button != null) {
                role = Role.Button
                if (button.disabled) {
                    disabled()
                } else {
                    onClick(label = hint) { onTap(); true }
                }
            }
            if (onLongPress != null && button?.disabled != true) onLongClick { onLongPress(); true }
        }
    }
    if (!heading && !selected && (button == null || hint == null)) return this
    return semantics(mergeDescendants = true) {
        if (heading) heading()
        if (selected) this.selected = true
        // ヒントは押したときの説明として読む（TalkBack の「ダブルタップで〜」）。外側が勝つので clickable の onClick を上書きする。
        if (button != null && hint != null && !button.disabled) onClick(label = hint) { onTap(); true }
    }
}

/**
 * すぐ内側の押せる枠（`clickable`）のフォーカスを、読み上げに伝え直す。無いと、外付けのキーボードの Tab で移っても TalkBack が
 * 移った先を知らず、読まない。中の別のボタンのフォーカスは数えない。
 */
private data object SduiSpokenFocusElement : ModifierNodeElement<SduiSpokenFocusNode>() {
    override fun create() = SduiSpokenFocusNode()

    override fun update(node: SduiSpokenFocusNode) = Unit

    override fun InspectorInfo.inspectableProperties() {
        name = "sduiSpokenFocus"
    }
}

private class SduiSpokenFocusNode : Modifier.Node(), FocusEventModifierNode, FocusRequesterModifierNode, SemanticsModifierNode {
    private var isFocused = false

    override fun onFocusEvent(focusState: FocusState) {
        if (isFocused == focusState.isFocused) return
        isFocused = focusState.isFocused
        invalidateSemantics()
    }

    override fun SemanticsPropertyReceiver.applySemantics() {
        focused = isFocused
        requestFocus { this@SduiSpokenFocusNode.requestFocus() }
    }
}

/** ラベルを欄の名前として読む入力か（コアの `applied` がラベルだけを残す型）。 */
private val SduiComponent.isNamedInput: Boolean
    get() = this is SduiComponent.TextField || this is SduiComponent.Toggle || this is SduiComponent.Picker ||
        this is SduiComponent.DatePicker || this is SduiComponent.Slider

/** 入力の読み上げの名前（評価済みの `props` の `accessibilityLabel`）。無ければ `null`。読めない値の報告は、ノードの側で出す。 */
internal fun Map<String, JsonValue>.inputName(type: String): String? = SduiAccessibility.resolve(this, "", null).applied(type).label

/**
 * 入力の名前 [name] を読む。[value] は、名前を付けると読まれなくなる、中に出ている値（空なら足さない）。名前が無ければ何も足さない
 * （中の文字を名前として読む）。
 */
internal fun Modifier.sduiInputName(name: String?, value: String? = null): Modifier = if (name == null) {
    this
} else {
    semantics {
        contentDescription = name
        if (!value.isNullOrEmpty()) stateDescription = value
    }
}

/**
 * 子が 2 つ以上ある並べ方（`column`・`row`・`stack`）の中を、続けて読む（仕様 12.1 節「読む順番」）。付けないと TalkBack は画面の上から
 * 1 行ずつ読むので、横に並んだ 2 つのかたまりの中身が交互に出る（見出し・見出し・値・値）。
 */
internal fun Modifier.sduiReadTogether(component: SduiComponent, node: SduiNode): Modifier = when (component) {
    is SduiComponent.Column, is SduiComponent.Row, is SduiComponent.Stack ->
        if (node.children.size > 1 || "template" in node.slots) semantics { isTraversalGroup = true } else this
    else -> this
}
