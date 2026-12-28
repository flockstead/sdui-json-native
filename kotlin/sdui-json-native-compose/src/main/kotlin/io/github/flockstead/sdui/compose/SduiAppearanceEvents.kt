package io.github.flockstead.sdui.compose

import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.data.SduiDataScope
import io.github.flockstead.sdui.core.document.SduiNode
import kotlinx.coroutines.isActive

/**
 * ノードの `onAppear`・`onDisappear`（仕様 1.1 節）。出たとき・消えたときに 1 回ずつ走らせる（visible で出し直したときも。SwiftUI の
 * `onAppear` と同じ）。書いたノードにだけ effect を作る（大きな画面では、書いていない数百のノードの effect が最初の組み立てを重くする）。
 *
 * 回転などの構成の変更でコンポジションを作り直すだけのときは、どちらも走らせない（iOS は回転でビューを作り直さないので走らない）。
 * 外れたことを画面のモデルに預け、新しいコンポジションで同じノードが出直せば `onAppear` を飛ばす。出直さなかったノード（一覧の外に
 * 出た項目など）は、モデルが作り直しの後に `onDisappear` を走らせる（[SduiScreenModel.pauseAppearance]）。
 * 上に開いたモーダルに覆われて外れたときも同じ（iOS は下の画面を描いたまま。[SduiScreenCover]）。
 */
@Composable
internal fun SduiAppearanceEvents(
    node: SduiNode,
    location: String,
    itemKeys: List<String>,
    context: SduiRenderContext,
    fire: (String) -> Unit,
) {
    val appears = node.events["onAppear"]?.isEmpty == false
    val disappears = node.events["onDisappear"]?.isEmpty == false
    if (!appears && !disappears) return
    // 残しているだけで見えていない画面（選んでいないタブ）では消えたことにする（下の effect が外れて onDisappear が走る）。
    if (LocalSduiScreenVisibility.current == SduiScreenVisibility.HIDDEN) return
    val model = context.model
    val staysShown = context.staysShown
    val latestFire by rememberUpdatedState(fire)
    // 出たと伝えたか。作り直しの前から出ていたノードなら初めから真（DisposableEffect は LaunchedEffect の本体より先に走る）。
    val shown = remember { booleanArrayOf(false) }
    DisposableEffect(Unit) {
        val owner = SduiDataScope.owner(location, itemKeys)
        shown[0] = model.resumeAppearance(owner)
        onDispose {
            // 出たと伝える前に外れた（速く流した一覧が、組んですぐ捨てた行など）なら、出なかったことにする。
            if (!shown[0]) return@onDispose
            when {
                staysShown() -> model.pauseAppearance(owner, if (disappears) ({ latestFire("onDisappear") }) else null)
                disappears -> latestFire("onDisappear")
            }
        }
    }
    LaunchedEffect(Unit) {
        // コルーチンの始め方によっては、外れて取り消された後にも本体が始まる（テストの時計など）ので、取り消しも見る。
        if (shown[0] || !isActive) return@LaunchedEffect
        shown[0] = true
        if (appears) fire("onAppear")
    }
}

/** ノードの `data` を、ノードが出ている間だけ読む（仕様 11.1 節。見えていないタブの画面では止める）。`onAppear` の列より先に始める。 */
@Composable
private fun SduiNodeDataEffect(model: SduiScreenModel, owner: String, staysShown: () -> Boolean, prepare: () -> Unit) {
    if (LocalSduiScreenVisibility.current == SduiScreenVisibility.HIDDEN) return
    val latestPrepare by rememberUpdatedState(prepare)
    DisposableEffect(model, owner) {
        // 出ていない間に捨てられていたら作り直す（見えるようになっただけなら、ノードは組み立て直されない）。
        latestPrepare()
        model.data.startNode(owner)
        onDispose { if (staysShown()) model.data.pauseNode(owner) else model.data.stopNode(owner) }
    }
}

/**
 * ノードの `data` を用意して読み始め、その段を足した [outerContext]（子孫に渡す文脈）を返す。`data` が無ければ [outerContext] のまま（仕様 11.1 節）。
 */
@Composable
internal fun enterNodeData(
    node: SduiNode,
    location: String,
    itemKeys: List<String>,
    locals: Map<String, JsonValue>,
    outerContext: SduiRenderContext,
    context: SduiRenderContext,
): SduiRenderContext {
    if (node.data.isEmpty()) return outerContext
    val owner = SduiDataScope.owner(location, itemKeys)
    val prepare = { context.model.data.prepareNode(owner, node.data, context.dataScope, locals, "$location.data", context.currentLocals) }
    prepare()
    SduiNodeDataEffect(context.model, owner, context.staysShown, prepare)
    return outerContext.entering(owner, node.data.keys)
}
