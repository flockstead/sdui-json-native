package io.github.flockstead.sdui.core.testing

import io.github.flockstead.sdui.core.JsonPath
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.SduiIssue
import io.github.flockstead.sdui.core.SduiStore
import io.github.flockstead.sdui.core.action.SduiActionRunner
import io.github.flockstead.sdui.core.component.SduiEnteredValue
import io.github.flockstead.sdui.core.component.SduiSwipeDeck
import io.github.flockstead.sdui.core.component.parseStatePath
import io.github.flockstead.sdui.core.component.shownInputValue
import io.github.flockstead.sdui.core.expression.SduiFunctions
import io.github.flockstead.sdui.core.expression.SduiScope
import io.github.flockstead.sdui.core.expression.SduiStrings

/** 1 つのテストの実行中に使うもの。 */
internal class ScreenTestContext(
    val store: SduiStore,
    val runner: SduiActionRunner,
    val nodes: ScreenTestNodeIndex,
    val functions: SduiFunctions,
    val strings: SduiStrings,
    val issues: MutableList<SduiIssue>,
    val reach: ScreenTestDataReach,
) {
    fun scope(): SduiScope = store.scope(functions = functions, strings = strings)

    /** 手順 [kind]（`expect` を除く）を、書いてある [value] で 1 つ進める。読めない書き方は手順の失敗。 */
    suspend fun perform(kind: String, value: JsonValue, fail: ScreenTestFail) {
        val malformed = { message: String -> fail(SduiScreenTestFailure.Check.STEP, "", message) }
        val id = value["id"]?.stringValue
        when (kind) {
            "tap" -> value.stringValue?.let { fire(it, "onTap", fail) } ?: malformed("tap はノードの id（文字列）で書く")
            "event" -> {
                val name = value["name"]?.stringValue
                if (id == null || name == null) malformed("event は {id, name} で書く") else fire(id, name, fail, value["item"])
            }
            "input" -> {
                val entered = value["value"]
                if (id == null || entered == null) malformed("input は {id, value} で書く") else input(id, entered, fail)
            }
            "swipe" -> {
                val event = when (value["direction"]?.stringValue) {
                    "left" -> "onSwipeLeft"
                    "right" -> "onSwipeRight"
                    else -> null
                }
                if (id == null || event == null) malformed("swipe は {id, direction: left か right} で書く") else swipe(id, event, fail)
            }
            "menu" -> {
                val item = itemIndex(value["item"])
                if (id == null || item == null) malformed("menu は {id, item: 0 からの番号} で書く") else menu(id, item, fail)
            }
            "swipeAction" -> {
                val side = value["side"]?.stringValue?.takeIf { it == "leading" || it == "trailing" }
                val item = itemIndex(value["item"])
                if (id == null || side == null || item == null) {
                    malformed("swipeAction は {id, side: leading か trailing, item: 0 からの番号} で書く")
                } else {
                    swipeAction(id, side, item, fail)
                }
            }
            "reorder" -> {
                val from = itemIndex(value["from"])
                val to = itemIndex(value["to"])
                if (id == null || from == null || to == null) malformed("reorder は {id, from: 0 からの番号, to: 0 からの番号} で書く") else reorder(id, from, to, fail)
            }
            "data" -> {
                val data = value.objectValue ?: return malformed("data はデータソースの名前 → 値 のオブジェクトで書く")
                reach.screen += data.keys
                for ((source, published) in data) store.setData(published, source)
            }
            "env" -> if (value is JsonValue.Object) store.updateEnv(value) else malformed("env はオブジェクトで書く")
        }
    }

    /** 手順の `item`（0 以上の整数。32 ビットに収まるもの）。ほかは `null`。 */
    private fun itemIndex(value: JsonValue?): Int? {
        val n = (value as? JsonValue.Number)?.value ?: return null
        return if (n >= 0 && n <= Int.MAX_VALUE && n == kotlin.math.floor(n)) n.toInt() else null
    }

    /** 最後に [operable] が引いたノードの `let`（`bind` に書いた後のイベントで評価し直す）。 */
    private var lets = ScreenTestLet()

    /** 押せる・イベントを起こせるノードを引く。無い・2 つある・出ていない・押せないなら [fail] に書いて `null`。バーはいつも押せる。 */
    private fun operable(id: String, event: String, fail: ScreenTestFail): Pair<ScreenTestTarget, Map<String, JsonValue>>? {
        lets = ScreenTestLet()
        val target = lookup(id, SduiScreenTestFailure.Check.STEP, fail) ?: return null
        if (target is ScreenTestTarget.Bar) {
            if (target.shown) return target to emptyMap()
            fail(SduiScreenTestFailure.Check.STEP, id, "$id はバーにあり、バーを出さない画面（bar: hidden）")
            return null
        }
        val node = target as? ScreenTestTarget.Node ?: return null
        val found = node.found
        val scope = scope()
        val locals = found.locals(scope, node.indices, lets = lets)
        if (locals == null) {
            fail(SduiScreenTestFailure.Check.STEP, id, "$id が出ていない（visible が偽か、番号の項目が無い）")
            return null
        }
        val props = found.node.propsBinding.evaluate(scope.adding(locals), null).objectValue.orEmpty()
        // 行を払うボタンは行の disabled を見ない（描画と同じ）。
        if (props["disabled"] == JsonValue.Bool(true) && event != "swipeAction") {
            fail(SduiScreenTestFailure.Check.STEP, id, "$id は disabled")
            return null
        }
        if (found.node.menu.isNotEmpty() && (event == "onTap" || event == "onLongPress")) {
            fail(SduiScreenTestFailure.Check.STEP, id, "$id は menu を持つので押すとメニューが開く（$event は走らない）")
            return null
        }
        return target to locals
    }

    /** [id] の指す先を引く。無い・2 つある・項目の番号が合わないなら [check] の失敗。 */
    fun lookup(id: String, check: SduiScreenTestFailure.Check, fail: ScreenTestFail): ScreenTestTarget? = when (val hit = nodes.find(id)) {
        is ScreenTestNodeIndex.Hit.Failed -> null.also { fail(check, id, hit.message) }
        is ScreenTestNodeIndex.Hit.Found -> hit.target.also { reach.path = (it as? ScreenTestTarget.Node)?.found?.path.orEmpty() }
    }

    private fun ScreenTestTarget.Node.props(locals: Map<String, JsonValue>) = found.node.propsBinding.evaluate(scope().adding(locals), null).objectValue.orEmpty()

    /** 描画でも [event] が走るノードか（枠を押せない部品の `onTap` などは走らない）。 */
    private fun ScreenTestTarget.Node.canRun(event: String, locals: Map<String, JsonValue>): Boolean = !ScreenTestEvents.isSilent(event, found.node.type, props(locals))

    private fun ScreenTestTarget.picked(event: String, locals: Map<String, JsonValue>, item: JsonValue?): Map<String, JsonValue>? =
        ScreenTestEvents.picked(event, (this as? ScreenTestTarget.Node)?.found?.node?.type.orEmpty(), (this as? ScreenTestTarget.Node)?.props(locals).orEmpty(), item)

    suspend fun fire(id: String, event: String, fail: ScreenTestFail, item: JsonValue? = null) {
        val (target, locals) = operable(id, event, fail) ?: return
        val (list, location) = when (target) {
            is ScreenTestTarget.Node -> target.found.node.events[event] to target.found.location
            is ScreenTestTarget.Bar -> target.events[event] to target.location
        }
        if (list == null) {
            fail(SduiScreenTestFailure.Check.STEP, id, "$id に $event が無い")
            return
        }
        if (target is ScreenTestTarget.Node && !target.canRun(event, locals)) {
            fail(SduiScreenTestFailure.Check.STEP, id, "$id（${target.found.node.type}）の $event は、描画では走らない")
            return
        }
        val picked = target.picked(event, locals, item) ?: return fail(SduiScreenTestFailure.Check.STEP, id, "$id の $event で押せるもの（item の番号のピン・行）が無い")
        runner.run(list, "$location.$event", locals + picked)
    }

    /** 入力部品に値を入れたのと同じ: 評価した `bind` の先に書き、`onChange` を走らせる。部品に入らない値は手順の失敗、今と同じ値は何もしない（[ScreenTestInput]）。 */
    suspend fun input(id: String, value: JsonValue, fail: ScreenTestFail) {
        var shown: JsonValue? = null
        val (target, locals) = operable(id, "onChange", fail) ?: return
        var entered: ScreenTestInput = ScreenTestInput.Write
        val (bind, location, onChange) = when (target) {
            is ScreenTestTarget.Node -> {
                val props = target.props(locals)
                val path = props["bind"]?.stringValue?.let(::parseStatePath)?.let { JsonPath(listOf(SduiStore.STATE_SCOPE) + it.segments) }
                // value を映す入力は、今の値を式から読み、書かずに onChange へ渡す（仕様 13.1 節「サーバの値を映す」）。
                shown = shownInputValue(target.found.node.type, props)
                val current = path?.let(store::value) ?: shown
                if (current != null) entered = ScreenTestInput.of(target.found.node.type, props, target.found.location, value, current)
                Triple(path, target.found.location, target.found.node.events["onChange"])
            }
            // 検索欄の bind は読んだときに `state.` から始まる Store のパスになっている。
            is ScreenTestTarget.Bar -> {
                if (target.bind != null) entered = ScreenTestInput.search(value, store.value(target.bind))
                Triple(target.bind, target.location, target.events["onChange"])
            }
        }
        if (bind == null && shown == null) {
            fail(SduiScreenTestFailure.Check.STEP, id, "$id に読める bind が無い")
            return
        }
        if (shown != null && onChange?.isEmpty != false) {
            fail(SduiScreenTestFailure.Check.STEP, id, "$id は value を映すだけ（onChange が無いので入れられない）")
            return
        }
        // 描画の部品に入らない値（選べない日 #1479、選択肢に無い値・刻みの外の数・上限より長い文字 #1845）は手順の失敗。
        when (val result = entered) {
            is ScreenTestInput.Refused -> return fail(SduiScreenTestFailure.Check.STEP, id, "$id に入れられない（${result.reason}）")
            ScreenTestInput.Unchanged -> return
            ScreenTestInput.Write -> Unit
        }
        if (bind == null) {
            onChange?.let { runner.run(it, "$location.onChange", locals + (SduiEnteredValue.SCOPE to value)) }
            return
        }
        val bindAt = if (target is ScreenTestTarget.Node) "$location.props.bind" else "$location.bind"
        if (!store.writeBound(value, bind, bindAt, "input") { issues += it }) return
        onChange?.let { runner.run(it, "$location.onChange", lets.refreshed(locals, scope())) }
    }

    /** `bind` の無い `swipeCards` の、いちばん上のカードの番号（レンダラの中で持つ番号の代わり）。ノードの場所と項目の番号ごと。 */
    private val decks = HashMap<String, Int>()

    /**
     * `swipeCards` のいちばん上のカードを払い切ったのと同じ（仕様 14.4 節）: 番号を `bind`（無ければ実行器の中の番号）から決め、
     * 次の番号を書いてから、払ったカードの `item`・`index` で [event]（`onSwipeLeft`・`onSwipeRight`）を実行する。
     * 残りのカードが無ければ手順の失敗。読めない `bind` は報告して実行器の中の番号を使い、書けなければ `invalidProp` を報告して払わなかったことにする。
     */
    suspend fun swipe(id: String, event: String, fail: ScreenTestFail) {
        val (target, locals) = operable(id, event, fail) ?: return
        val node = target as? ScreenTestTarget.Node
        if (node == null || node.found.node.type != "swipeCards") {
            fail(SduiScreenTestFailure.Check.STEP, id, "$id は swipeCards でない")
            return
        }
        val location = node.found.location
        val props = node.props(locals)
        val items = props["items"]?.arrayValue.orEmpty()
        val bindValue = props["bind"]?.takeIf { it != JsonValue.Null }
        val bindAt = "$location.props.bind"
        val bind = bindValue?.stringValue?.let(::parseStatePath)?.let { JsonPath(listOf(SduiStore.STATE_SCOPE) + it.segments) }
        // 読めない bind は報告して、無いときと同じく実行器の中の番号で払う（レンダラと同じ）。
        if (bindValue != null && bind == null) issues += SduiIssue(SduiIssue.Code.INVALID_PROP, bindAt, "cannot read the swipeCards bind")
        val deckKey = "$location${node.indices.joinToString("") { "[$it]" }}"
        val top = if (bind != null) {
            SduiSwipeDeck.top(store.value(bind), items.size, bindAt) { issues += it }
        } else {
            (decks[deckKey] ?: 0).coerceIn(0, items.size)
        }
        if (top >= items.size) {
            fail(SduiScreenTestFailure.Check.STEP, id, "$id に残りのカードが無い")
            return
        }
        val next = JsonValue.Number((top + 1).toDouble())
        if (bind != null) {
            if (!store.writeBound(next, bind, bindAt, "swipeCards index") { issues += it }) return
        } else {
            decks[deckKey] = top + 1
        }
        val list = node.found.node.events[event] ?: return
        runner.run(list, "$location.$event", lets.refreshed(locals, scope()) + mapOf("item" to items[top], "index" to JsonValue.Number(top.toDouble())))
    }

    /** `button`・`icon` の `menu`（仕様 13 節）を開いて [item] 番目（読めない項目を飛ばして詰めた番号）の項目を選んだのと同じ。 */
    suspend fun menu(id: String, item: Int, fail: ScreenTestFail) {
        val (target, locals) = operable(id, "menu", fail) ?: return
        val node = target as? ScreenTestTarget.Node
        val items = node?.found?.node?.menu.orEmpty()
        if (node == null || items.isEmpty()) {
            fail(SduiScreenTestFailure.Check.STEP, id, "$id に menu が無い")
            return
        }
        val chosen = items.getOrNull(item) ?: run {
            fail(SduiScreenTestFailure.Check.STEP, id, "$id の menu は ${items.size} 項目で、$item 番目が無い")
            return
        }
        runner.run(chosen.onTap, "${node.found.location}.menu.$item.onTap", locals)
    }

    /**
     * 一覧の行を払って出したボタン（`swipeActions`、仕様 14.1 節）の [side] 側の [item] 番目を押したのと同じ。
     * 効くのは縦の `list` の `template` のルート（行）だけで、ほかの所のノードは手順の失敗。
     */
    suspend fun swipeAction(id: String, side: String, item: Int, fail: ScreenTestFail) {
        val (target, locals) = operable(id, "swipeAction", fail) ?: return
        val node = target as? ScreenTestTarget.Node
        val found = node?.found
        val actions = found?.node?.swipeActions
        val owner = found?.path?.getOrNull(found.path.size - 2)
        // list の axis は list 自身のスコープ（行の item ではなく、list の外の item・部品の args）で評価する（描画と同じ）。
        val ownerLocals = found?.let { it.locals(scope(), node.indices, ignoreVisible = true, upTo = it.path.size - 1) }.orEmpty()
        val horizontal = owner?.propsBinding?.evaluate(scope().adding(ownerLocals), null)?.get("axis")?.stringValue == "horizontal"
        if (found == null || actions == null || found.viaTemplate.last() != true || owner?.type != "list" || horizontal) {
            fail(SduiScreenTestFailure.Check.STEP, id, "$id は縦の list の行（template のルート）で swipeActions を持つノードでない")
            return
        }
        val buttons = if (side == "leading") actions.leading else actions.trailing
        val chosen = buttons.getOrNull(item) ?: run {
            fail(SduiScreenTestFailure.Check.STEP, id, "$id の swipeActions.$side は ${buttons.size} 個で、$item 番目が無い")
            return
        }
        // 部品を使う行の swipeActions は使う側に書くので、行の item・index のスコープで実行する（部品の args は入れない）。
        val rowLocals = found.locals(scope(), node.indices, ownArgs = false) ?: locals
        runner.run(chosen.onTap, "${found.location}.swipeActions.$side.$item.onTap", rowLocals)
    }

    /** 縦の `list` の [from] 番の行を長押しして [to] 番の場所で離したのと同じ（仕様 14.1 節の `reorder`、[ScreenTestReorder]）。 */
    suspend fun reorder(id: String, from: Int, to: Int, fail: ScreenTestFail) {
        val (target, locals) = operable(id, "onReorder", fail) ?: return
        val node = (target as? ScreenTestTarget.Node)?.found ?: return fail(SduiScreenTestFailure.Check.STEP, id, "$id は list でない")
        val props = node.node.propsBinding.evaluate(scope().adding(locals), null).objectValue.orEmpty()
        val moved = when (val result = ScreenTestReorder.of(node.node.type, props, from, to, store::value)) {
            is ScreenTestReorder.Refused -> return fail(SduiScreenTestFailure.Check.STEP, id, "$id の行を動かせない（${result.reason}）")
            ScreenTestReorder.Unchanged -> return
            is ScreenTestReorder.Write -> result
        }
        if (!store.writeBound(moved.value, moved.bind, "${node.location}.props.reorder.bind", "reordered items") { issues += it }) return
        node.node.events["onReorder"]?.let { runner.run(it, "${node.location}.onReorder", lets.refreshed(locals, scope()) + moved.locals) }
    }
}
