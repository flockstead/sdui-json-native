package io.github.flockstead.sdui.compose

import androidx.compose.runtime.Composable
import androidx.compose.runtime.NonRestartableComposable
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.TextStyle
import io.github.flockstead.sdui.core.JsonPath
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.SduiIssue
import io.github.flockstead.sdui.core.component.SduiComponent
import io.github.flockstead.sdui.core.component.SduiEnteredValue
import io.github.flockstead.sdui.core.component.SduiTableSort
import io.github.flockstead.sdui.core.component.sorted
import io.github.flockstead.sdui.core.document.SduiAction
import io.github.flockstead.sdui.core.document.SduiActionList
import io.github.flockstead.sdui.core.document.SduiNode
import kotlinx.coroutines.launch

/*
 * 入力系（textField・toggle・datePicker・slider・picker）を描く。どれも `SduiNodeView` の一部として描き直す
 * （自分だけの描き直しの範囲を持たない。@NonRestartableComposable）。
 */

/** 入力を `bind` に書き、その後で `onChange` を実行する（仕様 13.1 節）。 */
internal fun write(
    node: SduiNode,
    value: JsonValue,
    path: JsonPath?,
    location: String,
    propsLocation: String,
    itemKeys: List<String>,
    locals: Map<String, JsonValue>,
    context: SduiRenderContext,
) {
    path ?: return
    context.model.commitInput(
        value, path, node.events["onChange"], location, gateKey(location, itemKeys, "onChange"),
        propsLocation, { context.starting(locals) }, context.runner, context.report,
    )
}

/** 入力が読む値と、入れたときの書き方。`bind` なら Store を読み書きし、`value` なら入れた値を `onChange` に渡す（仕様 13.1 節）。 */
internal class SduiInputValue(
    /** いま出す値。 */
    val current: JsonValue,
    /** 値の報告の場所（`<ノード>.props.bind`・`.value`）。 */
    val at: String,
    /** 描き直しを待たずに読む今の値。 */
    val latest: () -> JsonValue,
    /** 値を入れて `onChange` を実行する。 */
    val commit: (JsonValue) -> Unit,
    /** slider を指で動かしている間の値（`onChange` は実行しない）。 */
    val move: (JsonValue) -> Unit = {},
    /** slider を元の値に戻して離した。 */
    val release: () -> Unit = {},
)

/**
 * `value` を映す入力（仕様 13.1 節「サーバの値を映す」）の値。[given] は評価した `value`。入れた値は `onChange` の列が終わるまで
 * 見せ、終わったら式の値に戻す（判定はコアの [SduiEnteredValue]）。終わりは引っ張って更新と同じく、ゲートが空くのを待つ。
 */
@Composable
private fun rememberShownValue(
    given: JsonValue,
    node: SduiNode,
    location: String,
    propsLocation: String,
    itemKeys: List<String>,
    locals: Map<String, JsonValue>,
    context: SduiRenderContext,
): SduiInputValue {
    val entered = remember { mutableStateOf(SduiEnteredValue()) }
    val currentGiven = rememberUpdatedState(given)
    val scope = rememberCoroutineScope()
    val key = gateKey(location, itemKeys, "onChange")
    return SduiInputValue(
        current = entered.value.shown ?: given,
        at = "$propsLocation.value",
        latest = { entered.value.shown ?: currentGiven.value },
        commit = commit@{ value ->
            val list = node.events["onChange"]?.takeIf { !it.isEmpty } ?: return@commit
            val accepted = context.model.events.triggerAccepted(list, "$location.onChange", key, context.starting(locals) + (SduiEnteredValue.SCOPE to value), context.runner)
            entered.value = entered.value.entered(value, accepted)
            if (accepted) {
                scope.launch {
                    context.model.events.awaitRefresh(key)
                    entered.value = entered.value.settled()
                }
            }
        },
        move = { entered.value = entered.value.moved(it) },
        release = { entered.value = entered.value.released() },
    )
}

/** `bind` か `value`（[showsValue]）の入力の値。 */
@Composable
private fun rememberInputValue(
    bind: JsonPath?,
    showsValue: Boolean,
    given: JsonValue?,
    node: SduiNode,
    location: String,
    propsLocation: String,
    itemKeys: List<String>,
    locals: Map<String, JsonValue>,
    context: SduiRenderContext,
): SduiInputValue {
    if (showsValue) return rememberShownValue(given ?: JsonValue.Null, node, location, propsLocation, itemKeys, locals, context)
    val read = { bind?.let { context.model.store.value(it) } ?: JsonValue.Null }
    return SduiInputValue(read(), "$propsLocation.bind", read, commit = { write(node, it, bind, location, propsLocation, itemKeys, locals, context) })
}

/** `value` を映すだけ（`onChange` が無い）の入力か。押せない見た目で出す。 */
private fun SduiNode.onlyShows(showsValue: Boolean): Boolean = showsValue && events["onChange"]?.isEmpty != false

/** 文字を打つ欄。 */
@Composable
@NonRestartableComposable
internal fun TextFieldNode(
    component: SduiComponent.TextField,
    props: Map<String, JsonValue>,
    node: SduiNode,
    location: String,
    propsLocation: String,
    itemKeys: List<String>,
    locals: Map<String, JsonValue>,
    context: SduiRenderContext,
    textStyle: @Composable () -> TextStyle,
    modifier: Modifier,
    fire: (String) -> Unit,
) {
    val store = context.model.store
    val bind = component.bind
    val value = bind?.let { store.value(it) } ?: JsonValue.Null
    SduiTextFieldView(
        name = props.inputName(node.type),
        field = component,
        current = SduiComponent.TextField.text(value, "$propsLocation.bind", context.report),
        // 報告は描画の方で出すので、ここでは出さない。
        latest = { SduiComponent.TextField.text(bind?.let { store.value(it) } ?: JsonValue.Null, "", null) },
        textStyle = textStyle(),
        modifier = modifier,
        // template の中の欄は、どの項目も同じ id なので id では選ばない（外すときだけ見る。仕様 9 節）。
        focus = SduiFocusSlot(node.id.takeIf { itemKeys.isEmpty() }, node.scopedId, context.model.focusTargets),
        commit = { write(node, JsonValue.Str(it), bind, location, propsLocation, itemKeys, locals, context) },
        submit = { fire("onSubmit") },
        blur = { fire("onBlur") },
        origin = SduiInputOrigin(context.model.activity, gateKey(location, itemKeys, "onChange"), bind),
        keepsKeyboard = node.events["onSubmit"]?.movesFocus() == true,
    )
}

/** オン・オフの切り替え。 */
@Composable
@NonRestartableComposable
internal fun ToggleNode(
    component: SduiComponent.Toggle,
    props: Map<String, JsonValue>,
    node: SduiNode,
    location: String,
    propsLocation: String,
    itemKeys: List<String>,
    locals: Map<String, JsonValue>,
    context: SduiRenderContext,
    textStyle: @Composable () -> TextStyle,
    hugs: Boolean,
    modifier: Modifier,
) {
    val input = rememberInputValue(component.bind, component.showsValue, props["value"], node, location, propsLocation, itemKeys, locals, context)
    SduiToggleView(
        name = props.inputName(node.type),
        toggle = if (node.onlyShows(component.showsValue)) component.copy(disabled = true) else component,
        isOn = SduiComponent.Toggle.isOn(input.current, input.at, context.report),
        latest = { SduiComponent.Toggle.isOn(input.latest(), "", null) },
        textStyle = textStyle(),
        hugs = hugs,
        modifier = modifier,
        commit = { input.commit(JsonValue.Bool(it)) },
    )
}

/** 日付・時刻を選ぶ欄。 */
@Composable
@NonRestartableComposable
internal fun DatePickerNode(
    component: SduiComponent.DatePicker,
    props: Map<String, JsonValue>,
    node: SduiNode,
    location: String,
    propsLocation: String,
    itemKeys: List<String>,
    locals: Map<String, JsonValue>,
    context: SduiRenderContext,
    textStyle: @Composable () -> TextStyle,
    hugs: Boolean,
    modifier: Modifier,
) {
    val input = rememberInputValue(component.bind, component.showsValue, props["value"], node, location, propsLocation, itemKeys, locals, context)
    SduiDatePickerView(
        name = props.inputName(node.type),
        picker = if (node.onlyShows(component.showsValue)) component.copy(disabled = true) else component,
        date = SduiComponent.DatePicker.date(input.current, input.at, context.report),
        latest = input.latest,
        textStyle = textStyle(),
        hugs = hugs,
        modifier = modifier,
        report = context.report,
        location = location,
        commit = { input.commit(JsonValue.Str(it)) },
    )
}

/** その場に出す月のカレンダー（仕様 13.1 節）。 */
@Composable
@NonRestartableComposable
internal fun CalendarNode(
    component: SduiComponent.Calendar,
    node: SduiNode,
    location: String,
    propsLocation: String,
    itemKeys: List<String>,
    locals: Map<String, JsonValue>,
    context: SduiRenderContext,
    modifier: Modifier,
) {
    val store = context.model.store
    val bind = component.bind
    val value = bind?.let { store.value(it) } ?: JsonValue.Null
    SduiCalendarView(
        calendar = component,
        selection = component.selection(value, "$propsLocation.bind", context.report),
        latest = { bind?.let { store.value(it) } ?: JsonValue.Null },
        // 文字の見た目（12 節）は読まない（升目の文字は OS の部品に合わせる。iOS と同じ）。
        textStyle = TextStyle.Default,
        modifier = modifier,
        commit = { write(node, it, bind, location, propsLocation, itemKeys, locals, context) },
    )
}

/**
 * 表。`bind` があれば並べ替えの状態を読んで行を並べ替え、`sortable` の列の見出しを押すと次の状態を書いて `onChange` を実行する
 * （仕様 13 節「表」）。データの行を押すと、その行の item・index（並べ替える前の位置）で `onRowTap`。
 */
@Composable
@NonRestartableComposable
internal fun TableNode(
    component: SduiComponent.Table,
    node: SduiNode,
    location: String,
    propsLocation: String,
    itemKeys: List<String>,
    locals: Map<String, JsonValue>,
    context: SduiRenderContext,
    textStyle: TextStyle,
    modifier: Modifier,
) {
    val store = context.model.store
    val bind = component.bind
    val read = SduiTableSort.read(bind?.let { store.value(it) } ?: JsonValue.Null, component.columns)
    read.problem?.let { context.report?.invoke(SduiIssue(SduiIssue.Code.INVALID_PROP, "$propsLocation.bind", it)) }
    // 並べ替えは 500 行まで比べ直すので、表と状態が同じなら描き直しで使い回す。
    val shown = remember(component, read.sort) { component.sorted(read.sort) }
    SduiTableView(
        shown,
        textStyle,
        modifier,
        propsLocation,
        context.report,
        // 並べ替えたあとの行の番号から、その行の出どころ（書いた位置の item・index）を引く。
        tapRow = node.events["onRowTap"]?.takeIf { !it.isEmpty }?.let {
            { row: Int ->
                shown.locals(row)?.let { extra -> fireEvent(node, "onRowTap", location, itemKeys, locals + extra, context) }
            }
        },
        sort = read.sort,
        tapHeader = bind?.let {
            { column: Int ->
                // 押した時点の値から次を決める（描いた後に state が変わっていても、今の向きを裏返す）。
                val current = SduiTableSort.read(store.value(bind), component.columns).sort
                write(node, SduiTableSort.next(current, column), bind, location, propsLocation, itemKeys, locals, context)
            }
        },
    )
}

/** スライダー。動かしている間は書くだけで、指を離したときに onChange を実行する（仕様 13.1 節）。 */
@Composable
@NonRestartableComposable
internal fun SliderNode(
    component: SduiComponent.Slider,
    props: Map<String, JsonValue>,
    node: SduiNode,
    location: String,
    propsLocation: String,
    itemKeys: List<String>,
    locals: Map<String, JsonValue>,
    context: SduiRenderContext,
    modifier: Modifier,
    fire: (String) -> Unit,
) {
    val bind = component.bind
    val input = rememberInputValue(bind, component.showsValue, props["value"], node, location, propsLocation, itemKeys, locals, context)
    val value = input.current
    val at = input.at
    SduiSliderView(
        name = props.inputName(node.type),
        slider = component,
        shown = if (component.isRange) component.bounds(value, at, context.report) else component.min..component.value(value, at, context.report),
        enabled = !node.onlyShows(component.showsValue),
        latest = input.latest,
        modifier = modifier,
        // 動かしている間は書くだけで、onChange は指を離したときに実行する（仕様 13.1 節）。
        write = {
            if (bind == null) input.move(it) else context.model.commitInput(it, bind, null, location, "", propsLocation, { locals }, context.runner, context.report)
        },
        finish = { if (component.showsValue) input.commit(input.latest()) else fire("onChange") },
        release = input.release,
    )
}

/** 選択肢から 1 つ選ぶ欄。 */
@Composable
@NonRestartableComposable
internal fun PickerNode(
    component: SduiComponent.Picker,
    props: Map<String, JsonValue>,
    node: SduiNode,
    location: String,
    propsLocation: String,
    itemKeys: List<String>,
    locals: Map<String, JsonValue>,
    context: SduiRenderContext,
    textStyle: @Composable () -> TextStyle,
    hugs: Boolean,
    modifier: Modifier,
) {
    val input = rememberInputValue(component.bind, component.showsValue, props["value"], node, location, propsLocation, itemKeys, locals, context)
    SduiPickerView(
        name = props.inputName(node.type),
        picker = if (node.onlyShows(component.showsValue)) component.copy(disabled = true) else component,
        selected = SduiComponent.Picker.selectedIndex(input.current, component.options, input.at, context.report),
        latest = input.latest,
        textStyle = textStyle(),
        hugs = hugs,
        modifier = modifier,
        commit = input.commit,
    )
}

/**
 * 列が、ほかの欄へフォーカスを移す `focus`（`target` が `null` でないもの）を持つか。`if` の枝・`request` と `custom` の
 * `onSuccess`・`onFailure`・`finally` の中も見る（確定キーでキーボードを下げずに移すかを決める。仕様 13.1 節）。
 * 後で人が押す `alert` のボタン・戻ってきたときの `onResult` は見ない。
 */
internal fun SduiActionList.movesFocus(): Boolean = (steps + finally).any { it.movesFocus() }

private fun SduiAction.movesFocus(): Boolean = when (this) {
    is SduiAction.Focus -> target != JsonValue.Null
    is SduiAction.If -> then.movesFocus() || otherwise.movesFocus()
    is SduiAction.Request -> onSuccess.movesFocus() || onFailure.movesFocus()
    is SduiAction.Custom -> onSuccess.movesFocus() || onFailure.movesFocus()
    else -> false
}
