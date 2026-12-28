package io.github.flockstead.sdui.core.testing

import io.github.flockstead.sdui.core.JsonPath
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.SduiIssue
import io.github.flockstead.sdui.core.SduiStore
import io.github.flockstead.sdui.core.component.SduiEnteredValue
import io.github.flockstead.sdui.core.component.SduiSwipeDeck
import io.github.flockstead.sdui.core.component.parseStatePath
import io.github.flockstead.sdui.core.component.shownInputValue
import io.github.flockstead.sdui.core.document.SduiDataSource
import io.github.flockstead.sdui.core.document.SduiNavigation
import io.github.flockstead.sdui.core.expression.SduiScope

/** 状態をたどる検査（[SduiScreenExplorer]）の手のうち、ノードの `props`・バー・データソースと今の値から組み立てるもの。 */
internal object ExploreHands {
    /** 候補を少数しか試さない入力部品。 */
    val FREE_INPUT_TYPES = setOf("textField", "slider", "datePicker", "calendar")

    /** swipeCards を払う向きのイベント（左 → 右）。 */
    val SWIPE_EVENTS = listOf("onSwipeLeft", "onSwipeRight")

    /** 入力の手・データの応答の手の `event`。 */
    const val INPUT = "input"
    const val DATA = "data"

    /** 探索の状態（Store の値）に足す、`bind` の無い `swipeCards` の場所 → 払った数。Store には戻さない。 */
    const val DECKS = "explore.decks"

    /** ナビゲーションのバーの検索欄の場所。 */
    const val SEARCH = "navigation.search"

    /**
     * 入力部品に値を入れる手。onChange を単独では起こさず、値を入れる手として起こす
     * （今の表示と同じ値なら何も起きないので除く。描画と同じ判定）。
     */
    fun inputs(
        entry: ExploreNode,
        input: ExploreInputs.Input,
        props: Map<String, JsonValue>,
        locals: Map<String, JsonValue>,
        store: SduiStore,
    ): List<Operation> {
        val shown = if (input.bind == null) shownInputValue(entry.node.type, props) ?: JsonValue.Null else null
        val current = input.bind?.let(store::value) ?: shown ?: JsonValue.Null
        val onChange = entry.node.events["onChange"]
        // value を映す入力は、onChange が無ければ見るだけで入れられない（仕様 13.1 節）。
        val onlyShows = shown != null && onChange?.isEmpty != false
        if (onlyShows) return emptyList()
        val writable = input.values.filter { ScreenTestInput.of(entry.node.type, props, entry.location, it, current) == ScreenTestInput.Write }
        return writable.map { value ->
            Operation(entry, INPUT, onChange, if (shown != null) locals + (SduiEnteredValue.SCOPE to value) else locals, value = value, bind = input.bind, free = entry.node.type in FREE_INPUT_TYPES)
        }
    }

    /** イベントの列を起こす手（カードを払う手を含む）。 */
    fun events(
        entry: ExploreNode,
        props: Map<String, JsonValue>,
        locals: Map<String, JsonValue>,
        store: SduiStore,
        snapshot: JsonValue,
    ): List<Operation> {
        val out = mutableListOf<Operation>()
        for (event in entry.node.events.keys.sorted()) {
            // 入力部品の onChange は値を入れる手としてだけ起こす（入れる候補の無い部品でも単独では起こさない）。
            if (entry.node.type in ExploreInputs.INPUT_TYPES && event == "onChange") continue
            // 表の onChange は見出しの並べ替えの後に走る。並べ替えは手にしないので、単独でも起こさない（screen-explore.md）。
            if (entry.node.type == "table" && event == "onChange") continue
            // 並べ替えは、行を動かす手としてだけ起こす（[reorder]）。
            if (entry.node.type == "list" && event == "onReorder") continue
            // menu を持つノードを押すとメニューが開き、onTap・onLongPress は走らない（screen-tests.md と同じ）。
            if (entry.node.menu.isNotEmpty() && (event == "onTap" || event == "onLongPress")) continue
            // 枠を押せない部品の onTap など、描画では走らないイベントは手にしない（screen-tests.md と同じ）。
            if (ScreenTestEvents.isSilent(event, entry.node.type, props)) continue
            // 文字の入力の確定（onSubmit）と欄を離れたとき（onBlur）も、入れた文字から state を書く。
            val free = entry.node.type in FREE_INPUT_TYPES && (event == "onSubmit" || event == "onBlur")
            if (entry.node.type == "swipeCards" && event in SWIPE_EVENTS) {
                deckSwipe(entry, event, props, locals, store, snapshot)?.let { out += it }
                continue
            }
            // 地図のピン・表の行は、番号がいちばん小さいものを押す（無ければ手にしない）。
            val picked = ScreenTestEvents.picked(event, entry.node.type, props, null) ?: continue
            out += Operation(entry, event, entry.node.events.getValue(event), locals + picked, free = free, element = picked["index"])
        }
        // bind のある swipeCards は、払う向きのイベントが無くても払えば番号が進むので、その向きも払う手にする。
        if (entry.node.type == "swipeCards" && props["bind"].let { it != null && it != JsonValue.Null }) {
            for (event in SWIPE_EVENTS) if (event !in entry.node.events) deckSwipe(entry, event, props, locals, store, snapshot)?.let { out += it }
        }
        return out
    }

    /** ナビゲーションのバーのボタンと検索欄（いつも出ていて押せる）を起こす手。 */
    fun bar(nav: SduiNavigation, store: SduiStore, compared: Collection<String>): List<Operation> {
        val out = mutableListOf<Operation>()
        for (action in nav.buttons) {
            out += Operation(null, "onTap", action.onTap, emptyMap(), place = action.location, placeId = action.id)
        }
        nav.search?.let { search ->
            val current = store.value(search.bind)
            for (text in ExploreInputs.texts(compared)) {
                val value = JsonValue.Str(text)
                if (ScreenTestInput.search(value, current) != ScreenTestInput.Write) continue
                out += Operation(null, INPUT, search.onChange, emptyMap(), value = value, bind = search.bind, place = SEARCH, free = true)
            }
            out += Operation(null, "onCancel", search.onCancel, emptyMap(), place = SEARCH)
            out += Operation(null, "onSubmit", search.onSubmit, emptyMap(), place = SEARCH, free = true)
        }
        return out
    }

    /**
     * データソース [source] の応答（読み込み中・[failures]・見本の成功 [successes]）を届ける手。今と同じ値になるものは除く。
     */
    fun data(
        source: String,
        paging: SduiDataSource.Paging?,
        successes: List<JsonValue>,
        failures: List<JsonValue>,
        store: SduiStore,
    ): List<Operation> {
        val current = store.value(JsonPath.of(SduiStore.DATA_SCOPE, source))
        val value = current["value"] ?: JsonValue.Null
        // 今の値（ページ送りの loadingMore・hasMore・moreError を含む）を土台に、status・value・error だけを替える。
        val base = current.objectValue.orEmpty()
        // paging のあるデータソースは、続きの読み込み中・続きの失敗・続きのページも届ける（ExplorePaging）。
        val candidates = listOf(
            published(base, "loading", value, JsonValue.Null),
        ) + failures.map { published(base, "error", value, it) } +
            successes.map { if (paging == null) published(base, "success", it, JsonValue.Null) else ExplorePaging.firstPage(base, it, paging) } +
            (if (paging == null) emptyList() else ExplorePaging.more(current, successes, paging, DEFAULT_FAILURE))
        return candidates.filterNot { it.strictlyEquals(current) }.map { Operation(null, DATA, null, emptyMap(), value = it, source = source) }
    }

    /**
     * `list` の 1 行目を 2 行目の後ろへ動かす手（画面のユニットテストの `reorder` と同じ。もう一度起こすと並びは元に戻るので、並びの状態は 2 倍までしか
     * 増えない）。動かせなければ `null`。ほかの並びはたどらないので、書く `state` は `neverOperable` で確かめられない値とみなす。
     */
    fun reorder(entry: ExploreNode, props: Map<String, JsonValue>, locals: Map<String, JsonValue>, store: SduiStore): Operation? {
        val moved = ScreenTestReorder.of(entry.node.type, props, 0, 1, store::value) as? ScreenTestReorder.Write ?: return null
        val list = entry.node.events["onReorder"]
        return Operation(entry, "onReorder", list, locals + moved.locals, value = moved.value, bind = moved.bind, free = true, reorders = true)
    }

    /**
     * `swipeCards` のいちばん上のカードを [event] の向きに払う手（画面のユニットテストの `swipe` と同じ。仕様 14.4 節）。
     * いちばん上の番号は `bind`（`SduiSwipeDeck.top`）から、`bind` が無い・読めないなら探索の状態に持つ払った数（[DECKS]。画面の
     * ユニットテストの実行器が中で数えるのと同じ）から。
     * 残りのカードが無ければ `null`。手は、`bind` に次の番号を書いてから、イベントをそのカードの `item`・`index` で実行する。
     */
    private fun deckSwipe(
        entry: ExploreNode,
        event: String,
        props: Map<String, JsonValue>,
        locals: Map<String, JsonValue>,
        store: SduiStore,
        snapshot: JsonValue,
    ): Operation? {
        val items = props["items"]?.arrayValue.orEmpty()
        val bindValue = props["bind"]?.takeIf { it != JsonValue.Null }
        val bindAt = "${entry.location}.props.bind"
        val bind = bindValue?.stringValue?.let(::parseStatePath)?.let { JsonPath(listOf(SduiStore.STATE_SCOPE) + it.segments) }
        val issues = mutableListOf<SduiIssue>()
        // 読めない bind は報告して、無いときと同じく扱う（画面のユニットテストの実行器と同じ）。
        if (bindValue != null && bind == null) issues += SduiIssue(SduiIssue.Code.INVALID_PROP, bindAt, "cannot read the swipeCards bind")
        val top = if (bind != null) {
            SduiSwipeDeck.top(store.value(bind), items.size, bindAt) { issues += it }
        } else {
            snapshot[DECKS]?.get(entry.location)?.numberValue?.toInt() ?: 0
        }
        if (top >= items.size) return null
        val cardLocals = locals + mapOf("item" to items[top], "index" to JsonValue.Number(top.toDouble()))
        return Operation(
            entry, event, entry.node.events[event], cardLocals,
            value = JsonValue.Number((top + 1).toDouble()), bind = bind, deck = DeckSwipe(issues, bound = bind != null),
        )
    }

    /**
     * 縦の `list` の行（`template` のルート）の `swipeActions` を押す手（仕様 14.1 節。先頭側 → 末尾側、それぞれ書いた順）。
     * `list` の `axis` は `list` 自身のスコープで評価し、ボタンは行のスコープ（部品を使う行でも args は入れない）で実行する。
     */
    fun swipeActions(entry: ExploreNode, scope: SduiScope): List<Operation> {
        val actions = entry.node.swipeActions ?: return emptyList()
        val owner = entry.path.getOrNull(entry.path.size - 2)
        // sectionHeader のルートも項目の中として評価するが、払えるのは template のルート（行）だけ。
        if (!entry.location.endsWith(".template") || owner?.type != "list") return emptyList()
        val ownerLocals = entry.locals(scope, upTo = entry.path.size - 1) ?: return emptyList()
        val ownerScope = if (ownerLocals.isEmpty()) scope else scope.adding(ownerLocals)
        if (owner.propsBinding.evaluate(ownerScope, null)["axis"]?.stringValue == "horizontal") return emptyList()
        val rowLocals = entry.locals(scope, ownArgs = false) ?: return emptyList()
        return listOf("leading" to actions.leading, "trailing" to actions.trailing).flatMap { (side, buttons) ->
            buttons.mapIndexed { i, button -> Operation(entry, "swipeActions.$side.$i.onTap", button.onTap, rowLocals, pick = i, side = side) }
        }
    }

    /** データソースの値（`data.<名前>` で読める形。仕様 11 節）。[base] のほかのキーは残す。 */
    private fun published(base: Map<String, JsonValue>, status: String, value: JsonValue, error: JsonValue): JsonValue =
        JsonValue.Object(LinkedHashMap(base).apply { put("status", JsonValue.Str(status)); put("value", value); put("error", error) })
}
