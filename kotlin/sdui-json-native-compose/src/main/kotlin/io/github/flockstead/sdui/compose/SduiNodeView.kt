package io.github.flockstead.sdui.compose

import androidx.compose.foundation.layout.height
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.geometry.Rect
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.SduiIssue
import io.github.flockstead.sdui.core.SduiIssueReporter
import io.github.flockstead.sdui.core.component.SduiComponent
import io.github.flockstead.sdui.core.component.layoutStyle
import io.github.flockstead.sdui.core.data.SduiDataScope
import io.github.flockstead.sdui.core.document.SduiNode
import io.github.flockstead.sdui.core.expression.SduiScope
import io.github.flockstead.sdui.core.style.SduiStyle
import io.github.flockstead.sdui.core.style.SduiTextScaling
import io.github.flockstead.sdui.core.style.SduiTextStyle

/** 描いているノード 1 つの、読んだもの。枠（[nodeFrame]）と中身（[NodeContent]）を描く所へまとめて渡す。 */
internal class SduiNodeDrawing(
    val node: SduiNode,
    val component: SduiComponent,
    val props: Map<String, JsonValue>,
    /** 動きの行き先のスタイル。 */
    val targetStyle: SduiStyle,
    /** 動かす途中の値にしたスタイル。これで描く。 */
    val style: SduiStyle,
    val location: String,
    val locals: Map<String, JsonValue>,
    val itemKeys: List<String>,
    /** 自分の式を評価するスコープ（[context] に [locals] を足したもの）。 */
    val scope: SduiScope,
    /** 自分の評価とイベントに使う文脈。 */
    val context: SduiRenderContext,
    /** 子に渡す文脈。 */
    val inner: SduiRenderContext,
    val slot: SduiChildSlot,
    /** 引数のないイベントを走らせる。 */
    val fire: (String) -> Unit,
) {
    val propsLocation: String get() = "$location.props"
    val report: SduiIssueReporter? get() = context.report

    /** このノードが子の visible・sticky を評価するときの文脈（state を差し替えたもの。data があれば entering が Store の今の値で作る）。 */
    val innerFresh: SduiRenderContext get() = if (node.data.isEmpty()) context else inner

    /** 子の visible・sticky を評価するスコープ。 */
    val childScope: SduiScope get() = if (locals.isEmpty()) innerFresh.scope else innerFresh.scope.adding(locals)

    /** 画面の中でこのノードを見分ける名前。 */
    val owner: String get() = SduiDataScope.owner(location, itemKeys)

    /** 値 [extra] を足した一時スコープでイベントを走らせる。 */
    fun fire(event: String, extra: Map<String, JsonValue>): Unit = fireEvent(node, event, location, itemKeys, locals + extra, context)

    /** 文字の見た目。[report] を渡したときだけ、読めない値を報告する。 */
    fun textStyle(report: SduiIssueReporter? = null): SduiTextStyle = SduiTextStyle.resolve(props, propsLocation, context.theme, report)

    /** 子 [child] が出ているか。 */
    fun shows(child: SduiNode): Boolean = child.visible?.evaluate(childScope, innerFresh.report)?.isTruthy ?: true
}

/**
 * ノード 1 つを描く。`props` を評価して `SduiComponent`・`SduiStyle`・`SduiTextStyle` に読み、Compose に写す。
 *
 * 読み方（何を報告し、何を既定値にするか）はコアが決める。ここは写すだけにする（SwiftUI の `SduiNodeView` と同じ）。
 *
 * @param location ノードの場所（`body.children.0`）。報告とイベントの場所に使う。
 * @param locals 一時スコープ（繰り返しの `item`・`index`）。
 * @param itemKeys 囲む `list` / `grid` の項目のキー（外側から順）。同じテンプレートの項目どうしでイベントのゲートを分ける。
 * @param transitioning `visible` を外側で見た（親が `transition` の出入りを動かしている・部品を使う所で見た）ので、ここでは見ない。
 *   出入りの動きの途中なら、消える途中も描く。
 * @param textScaled `textScaling` を文字の大きさの設定に当てた中に入ったところ。
 * @param enteredComponent 部品を展開したノード・`let` を書いたノード（[SduiNode.changesLocals]）の中に入ったところ（[locals] は [SduiNode.innerLocals]）。
 */
@Composable
internal fun SduiNodeView(
    node: SduiNode,
    location: String,
    locals: Map<String, JsonValue>,
    itemKeys: List<String>,
    outerContext: SduiRenderContext,
    slot: SduiChildSlot = SduiChildSlot.NONE,
    transitioning: Boolean = false,
    enteredComponent: Boolean = false,
    textScaled: Boolean = false,
) {
    // env.now・state・画面の data を読むノードは、それが変わったときに自分だけ描き直す（画面全体は描き直さない。仕様 2.2・5.4 節。
    // SwiftUI と同じ）。
    // 差し替えた文脈は自分の評価だけに使い、子には描き始めの文脈（outerContext）をそのまま渡す。子は読むキーが変わったときだけ
    // 自分で描き直す（親が描き直しても、引数が同じ子は Compose が飛ばす）。
    val context = outerContext.refreshing(outerContext.model.document.readsNow && node.readsNow, node.stateReads, node.dataReads, node.envReads)
    val scope = if (locals.isEmpty()) context.scope else context.scope.adding(locals)
    val report = context.report
    if (!transitioning) {
        val visible = node.visible?.evaluate(scope, report)?.isTruthy ?: true
        if (!visible) return
    }
    if (node.changesLocals && !enteredComponent) {
        // 部品の中は使う側のスコープで評価した args だけを一時スコープにし（仕様 1.6 節）、let の名前を足して描く（1.1 節）。visible は上で見た。
        val named = remember(outerContext, node, locals) { outerContext.naming(node, locals) }
        SduiNodeView(node, location, node.innerLocals(context.scope, locals, report), itemKeys, named, slot, transitioning = true, enteredComponent = true)
        return
    }
    val propsLocation = "$location.props"
    // 名前付きのスタイル（props.style）をテーマから重ねてから読む（仕様 15.1 節）。
    val props = node.resolvedProps(scope, propsLocation, context.theme, report)
    // textScaling を書いたノードは、文字の大きさの設定を替えた中で描き直す（書いていないノードは何も足さない。仕様 12 節）。
    if (!textScaled && writesTextScaling(node, props, context.theme)) {
        SduiTextScalingProvider(SduiTextScaling.parse(props[SduiTextScaling.KEY])) {
            SduiNodeView(node, location, locals, itemKeys, outerContext, slot, transitioning = true, enteredComponent = enteredComponent, textScaled = true)
        }
        return
    }
    val component = SduiComponent.resolve(
        node.type, props, propsLocation, context.theme,
        entrySlot = context.model.listEntries.slot(node, location, itemKeys),
        report = report,
    )
    // 登録の無い未知の type は何も描かず、onAppear も実行しない。登録が無いことを type の場所に報告する
    // （同じ報告は画面ごとに 1 回。仕様 13.3 節）。
    val custom = (component as? SduiComponent.Unknown)?.let { context.components.builder(it.type) }
    if (component is SduiComponent.Unknown && custom == null) {
        report?.invoke(SduiIssue(SduiIssue.Code.INVALID_NODE, "$location.type", "no component is registered for this type"))
        return
    }
    // スタイルの値が変わったときの動き（仕様 12 節）。動かす途中の値にしたスタイルで描く。
    // wrap の row は width が無ければ fill（仕様 13 節「折り返しの並び」）。
    val targetStyle = component.layoutStyle(SduiStyle.resolve(props, propsLocation, context.theme, report))
    val style = animatedStyle(targetStyle)
    // width / height の種類が変わったときの外枠の動きの覚え（animation のあるノードだけ。[sduiSizeKindAnimation]）。
    // 種類が変わると親の並べ方ごと作り直されることがあるので、画面のモデルに場所ごとに持つ。
    // 大きさを測るだけの写し（firstFit）は動かさない（描くものと同じ場所なので、覚えを書き換え合う）。
    val sizeMemory = if (targetStyle.animation != null && !LocalSduiMeasureOnly.current) context.model.sizeMemory(SduiDataScope.owner(location, itemKeys)) else null
    val fire: (String) -> Unit = { event -> fireEvent(node, event, location, itemKeys, locals, context) }
    // パネルは置いた場所で何も並べず、開いている間だけ窓に重ねて描く（onAppear・data は開くたびに始める。仕様 13 節）。
    if (component is SduiComponent.Panel) {
        // 配置の検査には、パネルがあることだけを残す（中身は別の窓に描くので、枠は持たない）。
        LocalSduiLayoutRecorder.current?.let { recorder ->
            DisposableEffect(recorder, location, itemKeys) {
                recorder.record(SduiLayoutRecorder.Frame(location, itemKeys, node.type, node.id, Rect.Zero, Rect.Zero, null, null))
                onDispose { recorder.forget(location, itemKeys) }
            }
        }
        SduiPanelNode(node, component, style, location, propsLocation, locals, itemKeys, outerContext, context)
        return
    }
    // ノードの data: 初めて描くときに作り、出たら読む（onAppear の列より先）。子孫にはその段を足して渡す（仕様 11.1 節）。
    // 自分の props・イベント・async の source は外側の範囲のまま。
    val inner = enterNodeData(node, location, itemKeys, locals, outerContext, context)
    // 出たとき・消えたときに 1 回（回転などの作り直しでは走らない。仕様 1.1 節）。書いたノードだけ。
    SduiAppearanceEvents(node, location, itemKeys, context, fire)
    // 締め切りに達したら onExpire を 1 回だけ実行する（仕様 1.1 節）。
    SduiExpiryWatch(node, location, itemKeys, scope, context, fire)
    val drawing = SduiNodeDrawing(node, component, props, targetStyle, style, location, locals, itemKeys, scope, context, inner, slot, fire)
    val press = rememberNodePress(drawing)
    val frame = nodeFrame(drawing, press, sizeMemory)
    if (press.menuOpen != null) MenuNode(drawing, press, press.menuOpen, frame) else NodeContent(drawing, press, frame)
}
