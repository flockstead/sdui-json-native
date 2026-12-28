package io.github.flockstead.sdui.compose

import io.github.flockstead.sdui.core.JsonPath
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.SduiIssueReporter
import io.github.flockstead.sdui.core.SduiStore
import io.github.flockstead.sdui.core.action.SduiActionRunner
import io.github.flockstead.sdui.core.data.SduiDataScope
import io.github.flockstead.sdui.core.document.SduiNode
import io.github.flockstead.sdui.core.document.SduiStateReads
import io.github.flockstead.sdui.core.expression.SduiScope
import io.github.flockstead.sdui.core.style.SduiTheme

/** 1 回の描画で全ノードが共有するもの。 */
internal class SduiRenderContext(
    val model: SduiScreenModel,
    /** この場所の範囲で `reload` を引くランナー。 */
    val runner: SduiActionRunner,
    /** 描画を始めた時点の `state`・`data`・`env`（`data` はこの場所から見えるもの）。`state`・`env`・画面の `data` を読むノードは [refreshing] で今の値にしてから評価する。 */
    val scope: SduiScope,
    val theme: SduiTheme?,
    val report: SduiIssueReporter?,
    val imageProvider: SduiImageProvider?,
    val asyncPlaceholder: SduiAsyncPlaceholder?,
    /** アプリが登録したコンポーネント（仕様 13.3 節）。 */
    val components: SduiComponents,
    /** この場所から見えるノードの `data`（仕様 11.1 節）。 */
    val dataScope: SduiDataScope,
    /** 式を評価するスコープを作る（`data` の範囲ごと）。 */
    val makeScope: (SduiDataScope) -> SduiScope,
    /** その範囲で `reload` を引くランナーを作る。 */
    val makeRunner: (SduiDataScope) -> SduiActionRunner,
    /** コンポジションから外れても出ているとみなすか（回転などの作り直し・上に開いたモーダル。ノードの data を止めず、`onDisappear` も走らせない）。 */
    val staysShown: () -> Boolean,
    /** この場所から見える `let` の今の値（ノードの `data` を取得するときに読む。仕様 11.1 節）。`let` が無ければ `null`。 */
    val currentLocals: ((Map<String, JsonValue>) -> Map<String, JsonValue>)? = null,
) {
    /**
     * `env`・`state`・画面の `data` を読むノードが描くときの文脈（仕様 2.2・5.4 節）: [now] なら [SduiScreenModel.nowRevision] を、
     * [env]・[state]・[data] が空でなければ [SduiScreenModel.envRevisions]・[SduiScreenModel.stateRevisions]・
     * [SduiScreenModel.dataRevisions] のその範囲の合図を読み（変わると、このノードだけ描き直す）、[scope] の `env`・`state`・`data`
     * （この場所から見えるノードの `data` を重ねたもの）を Store の今の値にしたもの。入れ替える物が無ければそのまま返す。
     */
    fun refreshing(
        now: Boolean,
        state: SduiStateReads,
        data: SduiStateReads = SduiStateReads.NONE,
        env: SduiStateReads = SduiStateReads.NONE,
    ): SduiRenderContext {
        val readsEnv = !env.isEmpty
        val readsState = !state.isEmpty
        val readsData = !data.isEmpty
        if (!now && !readsEnv && !readsState && !readsData) return this
        var values = scope.values
        if (now || readsEnv) {
            if (now) model.nowRevision
            if (readsEnv) model.envRevisions.read(env)
            val env = model.store.value(JsonPath.of(SduiStore.ENV_SCOPE))
            if (values[SduiStore.ENV_SCOPE] != env) values = values + (SduiStore.ENV_SCOPE to env)
        }
        if (readsState) {
            model.stateRevisions.read(state)
            val current = model.store.value(JsonPath.of(SduiStore.STATE_SCOPE))
            // 同じ物かだけを見る（大きな state を、描くノードごとに中まで比べない）。
            if (values[SduiStore.STATE_SCOPE] !== current) values = values + (SduiStore.STATE_SCOPE to current)
        }
        if (readsData) {
            model.dataRevisions.read(data)
            // 画面の data に、この場所から見えるノードの data を重ねる（描き始めたときと同じ作り方。仕様 11.1 節）。
            val current = makeScope(dataScope).values[SduiStore.DATA_SCOPE] ?: JsonValue.Null
            // 同じ物かだけを見る（大きな data を、描くノードごとに中まで比べない）。
            if (values[SduiStore.DATA_SCOPE] !== current) values = values + (SduiStore.DATA_SCOPE to current)
        }
        if (values === scope.values) return this
        val fresh = SduiScope(values, scope.functions, scope.maxSteps, scope.strings)
        return SduiRenderContext(
            model, runner, fresh, theme, report, imageProvider, asyncPlaceholder, components,
            dataScope, makeScope, makeRunner, staysShown, currentLocals,
        )
    }

    /** [owner] のノードの `data`（名前 [names]）に入った、子孫に渡すもの。 */
    fun entering(owner: String, names: Iterable<String>): SduiRenderContext {
        val inner = dataScope.entering(owner, names)
        return SduiRenderContext(
            model, makeRunner(inner), makeScope(inner), theme, report, imageProvider, asyncPlaceholder, components,
            inner, makeScope, makeRunner, staysShown, currentLocals,
        )
    }

    /** 列を始めるときの一時スコープ。描いたときの [locals] の `args`・`let` を、今の `state` で評価し直す（仕様 1.1 節）。 */
    fun starting(locals: Map<String, JsonValue>): Map<String, JsonValue> = currentLocals?.invoke(locals) ?: locals

    /** `let` を書いたか部品を使う [node] の中に入った、子孫に渡すもの。[locals] は [node] の外側の一時スコープ。 */
    fun naming(node: SduiNode, locals: Map<String, JsonValue>): SduiRenderContext {
        val outer = currentLocals
        val current = { given: Map<String, JsonValue> -> node.currentLocals(given, makeScope(dataScope), outer?.invoke(locals) ?: locals) }
        return SduiRenderContext(
            model, runner, scope, theme, report, imageProvider, asyncPlaceholder, components,
            dataScope, makeScope, makeRunner, staysShown, current,
        )
    }
}
