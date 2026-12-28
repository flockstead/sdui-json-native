package io.github.flockstead.sdui.core.document

import io.github.flockstead.sdui.core.JsonNumberFormat
import io.github.flockstead.sdui.core.JsonPath
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.SduiIssue
import io.github.flockstead.sdui.core.SduiRendererApi
import io.github.flockstead.sdui.core.style.SduiColor
import io.github.flockstead.sdui.core.style.SduiColorScheme
import io.github.flockstead.sdui.core.style.SduiStyle
import io.github.flockstead.sdui.core.style.SduiTheme

/**
 * 画面ドキュメント（スキーマ v1 のルート）。
 *
 * ```json
 * { "version": 1, "state": {…}, "data": {…}, "actions": {…}, "navigation": {…}, "components": {…}, "body": { "type": "column", … } }
 * ```
 *
 * `components` の部品（仕様 1.6 節）は、パースのときに使う場所へ展開します（展開したノードは [SduiNode.componentArgs] を持つ）。
 *
 * ノード単体の JSON（`{"type": "column", …}`）も、`body` だけを持つドキュメントとして読みます。
 */
@ConsistentCopyVisibility
public data class SduiDocument internal constructor(
    val version: Int,
    /** `state` の初期値（オブジェクト）。 */
    val state: JsonValue,
    /** 画面のルートで宣言したデータソース。 */
    @SduiRendererApi val data: Map<String, SduiDataSource>,
    /** 名前付きアクション（`call` で呼ぶ）。 */
    val actions: Map<String, SduiActionList>,
    @SduiRendererApi val body: SduiNode,
    /** パースの途中で見つかった問題。描画はこれがあっても続けられます。 */
    val issues: List<SduiIssue>,
    /** 画面のタイトルとナビゲーションバー（1.4 節）。書いていなければ `null`。 */
    val navigation: SduiNavigation? = null,
    /** 式が `env.now`（今の時刻）を読むか（[SduiNowClock.reads]）。読む画面だけ、レンダラが `env.now` を進めて描き直す。 */
    val readsNow: Boolean = false,
) {
    /**
     * 画面のいちばん外のノードの背景の色。アプリが、バーや余白を画面の地の色に合わせるときに使います（仕様 15 節）。
     *
     * テーマの既定のスタイルと `props.style` も重ねて読みます。見た目は、画面の `appearance` → テーマの `appearance` →
     * [scheme]（端末の今の見た目）の順に決めます。式で書いた背景は評価せず、グラデーションは 1 色に決まらないので、どちらも `null` です。
     */
    public fun rootBackground(theme: SduiTheme?, scheme: SduiColorScheme): SduiColor? {
        val shown = navigation?.appearance?.fixedScheme ?: theme?.colorScheme(scheme) ?: scheme
        val resolved = theme?.resolved(shown)
        // 読めない値は、描くときにレンダラが報告する。ここで報告すると二重になる。
        val props = SduiStyle.expand(body.props.objectValue.orEmpty(), body.type, "body.props", resolved, report = null)
        return SduiStyle.resolve(props, "body.props", resolved, report = null).background
    }

    /**
     * パースの結果を 1 行ずつの文字列にしたもの。共有のテスト表（`schema/samples/parse`）で、
     * Swift と Kotlin のパース結果が同じかを比べるために使います。形式は Swift 側の `outline()` と同じです。
     */
    internal fun outline(): List<String> {
        val lines = mutableListOf("version $version", "state ${state.canonicalJson}")
        outlineData(data, "data", lines)
        for (key in actions.keys.sorted()) lines += "actions.$key ${outlineList(actions.getValue(key))}"
        outlineNode(body, "body", lines)
        return lines
    }

    public companion object {
        /** このライブラリが読めるスキーマの版。 */
        public const val SUPPORTED_VERSION: Int = 1

        /**
         * JSON 文字列からパースします。
         *
         * @throws io.github.flockstead.sdui.core.JsonValueParseException JSON として不正。
         * @throws SduiDocumentException ルートが読めない形。
         */
        public fun parse(json: String): SduiDocument = parse(JsonValue.parse(json))

        /** JSON のバイト列（UTF-8）からパースします。 */
        public fun parse(bytes: ByteArray): SduiDocument = parse(JsonValue.parse(bytes))

        public fun parse(json: JsonValue): SduiDocument = parse(json, SduiComponentLibrary.EMPTY)

        /**
         * 部品の束（[SduiComponentLibrary]。画面とは別に配った部品）を使ってパースします。画面の `components` に無い名前の
         * `@component/名前` は、束の部品を展開します（仕様 1.6 節）。
         */
        public fun parse(json: String, componentLibrary: SduiComponentLibrary): SduiDocument = parse(JsonValue.parse(json), componentLibrary)

        /** JSON のバイト列（UTF-8）から、部品の束を使ってパースします。 */
        public fun parse(bytes: ByteArray, componentLibrary: SduiComponentLibrary): SduiDocument = parse(JsonValue.parse(bytes), componentLibrary)

        /** 読んだ JSON の値から、部品の束を使ってパースします。 */
        public fun parse(json: JsonValue, componentLibrary: SduiComponentLibrary): SduiDocument {
            val root = json.objectValue ?: throw SduiDocumentException.RootIsNotAnObject
            // ノード単体（旧形式）: ルートに type があり body が無い。
            if (root["body"] == null && root["type"] != null) return parseSingleNode(json, componentLibrary)

            val issues = mutableListOf<SduiIssue>()
            val version = parseVersion(root["version"], SUPPORTED_VERSION, issues)
            val state = parseState(root["state"], issues)
            val data = SduiDataSource.parseTable(root["data"], "data", issues)

            val actions = parseActions(root["actions"], issues)

            val navigation = SduiNavigation.parse(root["navigation"], "navigation", issues)

            val table = SduiComponentTable.parse(root["components"], issues, componentLibrary.tableEntries)
            val bodyValue = root["body"] ?: throw SduiDocumentException.InvalidBody
            val body = SduiNode.parse(bodyValue, "body", issues, table) ?: throw SduiDocumentException.InvalidBody
            issues += table.expansionIssues
            return SduiDocument(version, state, data, actions, body, issues, navigation, SduiNowClock.reads(json) || table.libraryReadsNow)
        }

        /** ノード単体（旧形式）のルートを、state・data・actions の無い画面として読む。 */
        private fun parseSingleNode(json: JsonValue, componentLibrary: SduiComponentLibrary): SduiDocument {
            val issues = mutableListOf<SduiIssue>()
            val table = SduiComponentTable().also { it.library = componentLibrary.tableEntries }
            val body = SduiNode.parse(json, "body", issues, table) ?: throw SduiDocumentException.InvalidBody
            issues += table.expansionIssues
            return SduiDocument(
                SUPPORTED_VERSION,
                JsonValue.Object(emptyMap()),
                emptyMap(),
                emptyMap(),
                body,
                issues,
                readsNow = SduiNowClock.reads(json) || table.libraryReadsNow,
            )
        }

        /** `state`。無い・`null` なら空のオブジェクト。オブジェクトでなければ報告して空のオブジェクト。 */
        private fun parseState(value: JsonValue?, issues: MutableList<SduiIssue>): JsonValue {
            if (value == null || value == JsonValue.Null) return JsonValue.Object(emptyMap())
            if (value !is JsonValue.Object) {
                issues += SduiIssue(SduiIssue.Code.INVALID_STATE, "state", "state must be an object")
                return JsonValue.Object(emptyMap())
            }
            return value
        }

        /** `actions`（名前の付いたアクション列の表）。キーは UTF-16 の順に読む（報告の順を決めるため）。オブジェクトでなければ報告して空。 */
        private fun parseActions(value: JsonValue?, issues: MutableList<SduiIssue>): Map<String, SduiActionList> {
            if (value == null || value == JsonValue.Null) return emptyMap()
            if (value !is JsonValue.Object) {
                issues += SduiIssue(SduiIssue.Code.INVALID_ACTION, "actions", "actions must be an object")
                return emptyMap()
            }
            val actions = mutableMapOf<String, SduiActionList>()
            for (key in value.fields.keys.sorted()) {
                actions[key] = SduiActionList.parse(value.fields[key], "actions.$key", issues)
            }
            return actions
        }

        internal fun outlineList(list: SduiActionList): String {
            var s = list.steps.joinToString(",") { it.typeName }
            if (list.finally.isNotEmpty()) s += " | finally " + list.finally.joinToString(",") { it.typeName }
            return s
        }

        private fun outlineData(data: Map<String, SduiDataSource>, location: String, lines: MutableList<String>) {
            for (key in data.keys.sorted()) {
                val source = data.getValue(key)
                var line = "$location.$key ${source.load.rawValue} reloadOn=${source.reloadOn.joinToString(",")}"
                source.paging?.let { p ->
                    // 値そのもの（空のパス）は "." と書く。
                    // 候補が複数なら "|" でつなぐ。
                    fun show(paths: List<JsonPath>): String = paths.joinToString("|") { if (it.isRoot) "." else it.toString() }
                    line += " paging=${show(p.itemsCandidates)},${show(p.cursorCandidates)},${show(p.hasMoreCandidates)}"
                    if (p.direction == SduiDataSource.Paging.Direction.PREPEND) line += ",prepend"
                }
                source.refreshInterval?.let { line += " refresh=${JsonNumberFormat.canonical(it)}" }
                if (source.refreshIntervalExpression != null) line += " refresh=expr"
                lines += line
            }
        }

        private fun outlineNode(node: SduiNode, location: String, lines: MutableList<String>) {
            var line = "$location ${node.type}"
            node.id?.let { line += " #$it" }
            if (node.visible != null) line += " visible"
            node.transition?.let { t ->
                line += " transition=${t.kind.rawValue}/${t.edge.rawValue}/${JsonValue.Number(t.animation.duration).canonicalJson}/${t.animation.curve.rawValue}"
            }
            node.appear?.let { a ->
                line += " appear=${a.kind.rawValue}/${a.edge.rawValue}/${JsonValue.Number(a.animation.duration).canonicalJson}/${a.animation.curve.rawValue}"
            }
            if (node.sticky != null) line += " sticky"
            node.scrollEffect?.let { e ->
                val parts = listOfNotNull(
                    "stretch".takeIf { e.stretch },
                    "parallax:${JsonValue.Number(e.parallax).canonicalJson}".takeIf { e.parallax > 0 },
                    "fade".takeIf { e.fade },
                )
                line += " scrollEffect=${parts.joinToString(",")}"
            }
            node.componentArgs?.let { line += " component=${it.name}" }
            node.letBinding?.let { line += " let=${SduiLet.names(it).joinToString(",")}" }
            lines += line
            outlineData(node.data, "$location.data", lines)
            for (key in node.events.keys.sorted()) lines += "$location.$key ${outlineList(node.events.getValue(key))}"
            node.menu.forEachIndexed { i, item ->
                lines += "$location.menu.$i ${item.role.rawValue}" + (item.icon?.let { " icon=$it" } ?: "")
                if (!item.onTap.isEmpty) lines += "$location.menu.$i.onTap ${outlineList(item.onTap)}"
            }
            node.swipeActions?.let { swipe ->
                lines += "$location.swipeActions" + if (swipe.fullSwipe) " fullSwipe" else ""
                for ((edge, items) in listOf("leading" to swipe.leading, "trailing" to swipe.trailing)) {
                    items.forEachIndexed { i, item ->
                        val at = "$location.swipeActions.$edge.$i"
                        lines += "$at ${item.role.rawValue}" + (item.icon?.let { " icon=$it" } ?: "")
                        if (!item.onTap.isEmpty) lines += "$at.onTap ${outlineList(item.onTap)}"
                    }
                }
            }
            node.children.forEachIndexed { i, child -> outlineNode(child, "$location.children.$i", lines) }
            for (key in node.slots.keys.sorted()) outlineNode(node.slots.getValue(key), "$location.$key", lines)
        }
    }
}

public sealed class SduiDocumentException(message: String) : Exception(message) {
    /** ルートが JSON のオブジェクトでない。 */
    public data object RootIsNotAnObject : SduiDocumentException("rootIsNotAnObject") {
        private fun readResolve(): Any = RootIsNotAnObject
    }

    /** `body`（またはノード単体のルート）が読めない。 */
    public data object InvalidBody : SduiDocumentException("invalidBody") {
        private fun readResolve(): Any = InvalidBody
    }
}
