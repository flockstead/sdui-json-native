package io.github.flockstead.sdui.core.testing

import io.github.flockstead.sdui.core.JsonPath
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.SduiStore
import io.github.flockstead.sdui.core.component.SduiAsyncPhase
import io.github.flockstead.sdui.core.component.SduiComponent
import io.github.flockstead.sdui.core.component.SduiSwipeDeck
import io.github.flockstead.sdui.core.component.parseStatePath
import io.github.flockstead.sdui.core.document.SduiActionList
import io.github.flockstead.sdui.core.document.SduiNavigation
import io.github.flockstead.sdui.core.document.SduiNode
import io.github.flockstead.sdui.core.expression.SduiBinding
import io.github.flockstead.sdui.core.expression.SduiScope
import io.github.flockstead.sdui.core.valueAt

/**
 * テストが指す先（仕様 `docs/spec/screen-tests.md` の「ノードの指し方」）。本文のノード（項目の中なら [indices] に外側から順の項目の番号）か、
 * ナビゲーションのバーのボタン・検索欄（[Bar]）。
 */
internal sealed interface ScreenTestTarget {
    class Node(val found: ScreenTestFoundNode, val indices: List<Int>) : ScreenTestTarget {
        /** 出ていれば一時スコープを、出ていない（visible が偽・項目が無い）なら `null`。 */
        fun locals(scope: SduiScope, ignoreVisible: Boolean = false): Map<String, JsonValue>? = found.locals(scope, indices, ignoreVisible)

        /** 評価した props（出ていなくても評価する）。項目が無ければ `null`。 */
        fun props(scope: SduiScope): Map<String, JsonValue>? =
            (locals(scope) ?: locals(scope, ignoreVisible = true))?.let { found.node.propsBinding.evaluate(scope.adding(it), null).objectValue.orEmpty() }
    }

    /**
     * バーは、`navigation.bar` が `hidden` でなければいつも出ていて押せる（[shown]）。[events] はボタンの `onTap`、
     * 検索欄の `onChange`・`onSubmit`・`onCancel`。
     */
    class Bar(
        val location: String,
        val events: Map<String, SduiActionList>,
        val bind: JsonPath?,
        val label: SduiBinding?,
        val shown: Boolean,
    ) : ScreenTestTarget
}

/**
 * 木の中のノードと、その場所・ルートからの道（ルートから自分まで）。[viaSlot] は [path] の各ノードを親のどのスロットから辿ったか
 * （子・ルートは `null`）。
 */
internal class ScreenTestFoundNode(val node: SduiNode, val location: String, val path: List<SduiNode>, val viaSlot: List<String?>) {
    /** [path] の各ノードが親の `template` か。 */
    val viaTemplate: List<Boolean> = viaSlot.map { it == "template" }

    /** 自分を囲む項目（`template`）の段の数。 */
    val templateDepth: Int = viaTemplate.count { it }

    /**
     * ルートから自分まで `visible` を見て、出ていれば自分の中の一時スコープ（部品の `args`、項目の `item`・`index`）を返す。どこかが偽なら `null`。
     * 描画と同じく、`async` のスロットは `data.<source>` で選ばれたものだけ、並び（`list`・`grid`・`pager`・`swipeCards`）の `empty` は
     * 項目が無いとき（`swipeCards` は `bind` の番号で払い終えたときも）だけ、`panel` の中身は `bind` が `true` の間だけ出ているとみなす
     * （[ignoreVisible] では見ない）。
     * 部品を使うノードは、`visible` を使う側のスコープで見てから、中を `args` だけのスコープにする（描画と同じ。仕様 1.6 節）。
     * 項目の中では、持ち主の `items` の [indices] 番目（外側から順）を `item` にする。`items` が配列でない・番号の項目が無いなら
     * （[ignoreVisible] でも）`null`。
     */
    fun locals(
        scope: SduiScope,
        indices: List<Int>,
        ignoreVisible: Boolean = false,
        ownArgs: Boolean = true,
        upTo: Int = path.size,
        lets: ScreenTestLet? = null,
    ): Map<String, JsonValue>? {
        var locals = emptyMap<String, JsonValue>()
        var level = 0
        // upTo は道の先頭から何個のノードまで見るか（行の持ち主の list のスコープを取るときは、行の手前まで）。
        for ((i, n) in path.take(upTo).withIndex()) {
            if (viaTemplate[i]) {
                val owner = path[i - 1]
                val here = if (locals.isEmpty()) scope else scope.adding(locals)
                val index = indices.getOrNull(level++) ?: return null
                // row・column・stack が並べるのは 100 個まで（仕様 13 節）。
                if (owner.repeatsTemplate && index >= SduiComponent.Row.MAX_ITEMS) return null
                val item = owner.propsBinding.evaluate(here, null)["items"]?.arrayValue?.getOrNull(index) ?: return null
                locals = locals + mapOf("item" to item, "index" to JsonValue.Number(index.toDouble()))
            }
            val here = if (locals.isEmpty()) scope else scope.adding(locals)
            if (!ignoreVisible && i > 0 && !slotShown(path[i - 1], viaSlot[i], here)) return null
            if (!ignoreVisible && n.visible?.evaluate(here, null)?.isTruthy == false) return null
            // ownArgs が偽なら、自分（部品を使うノード）の args は入れない（使う側に書いた swipeActions は使う側のスコープで評価する）。
            if (ownArgs || i < path.size - 1) {
                lets?.enter(n, locals)
                locals = n.innerLocals(scope, locals, null)
            }
        }
        return locals
    }
}

/**
 * 親 [owner] のスロット [slot]（子なら `null`）が今描かれているか（`async` の選ぶスロット、並びの `empty`、`panel` の中身）。
 * ほかの子・スロットはいつも描かれている。
 */
private fun slotShown(owner: SduiNode, slot: String?, scope: SduiScope): Boolean = when {
    // panel の中身は bind が true の間だけ描く（13 節。null・bool 以外は閉じている）。
    owner.type == "panel" && slot == null -> {
        val bind = owner.propsBinding.evaluate(scope, null).objectValue?.get("bind")?.stringValue?.let(::parseStatePath)
        bind != null && scope.values[SduiStore.STATE_SCOPE]?.valueAt(bind) == JsonValue.Bool(true)
    }
    // template を繰り返す row・column・stack は、子を描かない（仕様 13 節）。
    slot == null -> !owner.repeatsTemplate
    owner.type == "async" && slot in ASYNC_SLOTS -> {
        val source = owner.fields["source"]?.stringValue
        val published = source?.let { scope.values[SduiStore.DATA_SCOPE]?.objectValue?.get(it) }
        SduiAsyncPhase.of(published).rawValue == slot
    }
    owner.type in COLLECTIONS && slot == "empty" -> {
        val props = owner.propsBinding.evaluate(scope, null).objectValue.orEmpty()
        val count = props["items"]?.arrayValue?.size ?: 0
        // swipeCards は bind の番号が項目の数に届けば払い終え（14.4 節）。bind の無い払い終えは実行器の中の番号なので見ない。
        val bind = props["bind"]?.stringValue?.let(::parseStatePath)
        val swiped = owner.type == "swipeCards" && bind != null && count > 0 &&
            SduiSwipeDeck.top(scope.values[SduiStore.STATE_SCOPE]?.valueAt(bind) ?: JsonValue.Null, count, "", null) >= count
        count == 0 || swiped
    }
    else -> true
}

private val ASYNC_SLOTS = setOf("content", "loading", "error")
private val COLLECTIONS = setOf("list", "grid", "pager", "swipeCards")

/** `id` で指す先を引く。本文のノードと、ナビゲーションのバー（ボタンの `id`・検索欄の `navigation.search`）。 */
internal class ScreenTestNodeIndex(root: SduiNode, navigation: SduiNavigation?) {
    sealed interface Hit {
        class Found(val target: ScreenTestTarget) : Hit

        class Failed(val message: String) : Hit
    }

    private sealed interface Entry {
        class One(val value: Any) : Entry

        data object Duplicate : Entry
    }

    private val byId = HashMap<String, Entry>()

    init {
        visit(root, "body", emptyList(), listOf(null), emptyList(), 0)
        // `bar: hidden` の画面はバーを描かない（仕様 1.4 節）ので、ボタン・検索欄は出ていないとみなす。
        val shown = navigation?.bar != SduiNavigation.Bar.HIDDEN
        navigation?.buttons?.forEach { action ->
            add(action.id, ScreenTestTarget.Bar(action.location, mapOf("onTap" to action.onTap), null, action.label, shown))
        }
        navigation?.search?.let { search ->
            val events = mapOf("onChange" to search.onChange, "onSubmit" to search.onSubmit, "onCancel" to search.onCancel)
            add(SEARCH, ScreenTestTarget.Bar(SEARCH, events, search.bind, null, shown))
        }
    }

    /** 同じ id が 2 つ以上あれば指せない（項目の中も外も、バーも同じ）。 */
    private fun add(id: String, value: Any) {
        byId[id] = if (byId.containsKey(id)) Entry.Duplicate else Entry.One(value)
    }

    /**
     * [uses] は自分を囲む部品の使う側（`componentArgs` を持つノード）の `id` を外側から順に（`id` の無い使う側は飛ばす）。
     * 部品の中のノードは、そのままの `id` と、[uses] と自分の `id` を `/` でつないだ名前の両方で引ける（同じ部品を 2 回使う画面のため）。
     */
    private fun visit(node: SduiNode, location: String, ancestors: List<SduiNode>, via: List<String?>, uses: List<String>, depth: Int) {
        if (depth > MAX_DEPTH) return
        val path = ancestors + node
        node.id?.let { id ->
            val found = ScreenTestFoundNode(node, location, path, via)
            add(id, found)
            if (uses.isNotEmpty()) add((uses + id).joinToString(SCOPE), found)
        }
        val inner = if (node.componentArgs != null && node.id != null) uses + node.id else uses
        node.children.forEachIndexed { i, child -> visit(child, "$location.children.$i", path, via + null, inner, depth + 1) }
        for ((key, slot) in node.slots) visit(slot, "$location.$key", path, via + key, inner, depth + 1)
    }

    /**
     * [target] を引く。そのままの id が無ければ、末尾の `[番号]`（項目の番号。入れ子なら外側から `[i][j]`）を外した id の
     * 項目の中のノードとして引く。番号の数は、そのノードを囲む項目の段の数と同じでなければならない。
     */
    fun find(target: String): Hit {
        when (val entry = byId[target]) {
            Entry.Duplicate -> return Hit.Failed("id が $target のものが 2 つ以上ある")
            is Entry.One -> return when (val value = entry.value) {
                is ScreenTestFoundNode -> if (value.templateDepth == 0) {
                    Hit.Found(ScreenTestTarget.Node(value, emptyList()))
                } else {
                    Hit.Failed("$target は項目（template）の中にある。$target${"[0]".repeat(value.templateDepth)} のように項目の番号を付けて指す")
                }
                else -> Hit.Found(value as ScreenTestTarget)
            }
            null -> Unit
        }
        val match = INDEXED.matchEntire(target) ?: return Hit.Failed(missing(target, target))
        val base = match.groupValues[1]
        // Int に収まらない番号は、どの items にも無い項目（出ていない）とみなす（Swift と同じ）。
        val indices = INDEX.findAll(match.groupValues[2]).map { it.groupValues[1].toIntOrNull() ?: Int.MAX_VALUE }.toList()
        return when (val entry = byId[base]) {
            null -> Hit.Failed(missing(target, base))
            Entry.Duplicate -> Hit.Failed("id が $base のものが 2 つ以上ある")
            is Entry.One -> {
                val node = entry.value as? ScreenTestFoundNode
                if (node == null || node.templateDepth != indices.size) {
                    Hit.Failed("$base を囲む項目は ${node?.templateDepth ?: 0} 段で、番号の数 ${indices.size} と合わない")
                } else {
                    Hit.Found(ScreenTestTarget.Node(node, indices))
                }
            }
        }
    }

    /** 無い id の報告。近い id を 3 つまで添える（TS・Swift の実行器と同じ）。 */
    private fun missing(target: String, base: String): String {
        val near = screenTestNearIds(base, byId.keys)
        return "id が $target のものが無い" + if (near.isEmpty()) "" else "（近い id: ${near.joinToString("・")}）"
    }

    companion object {
        /** 検索欄を指す id。 */
        const val SEARCH = "navigation.search"

        /** 部品の使う側の `id` と中の `id` をつなぐ文字。 */
        private const val SCOPE = "/"

        /** 壊れた入力でも止まる深さ（パースの入れ子の上限と同じ桁）。 */
        private const val MAX_DEPTH = 512
        private val INDEXED = Regex("""^(.*?)((?:\[(?:0|[1-9][0-9]*)\])+)$""", RegexOption.DOT_MATCHES_ALL)
        private val INDEX = Regex("""\[([0-9]+)\]""")
    }
}
