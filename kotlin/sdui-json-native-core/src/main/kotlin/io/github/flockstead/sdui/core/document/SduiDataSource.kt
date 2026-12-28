package io.github.flockstead.sdui.core.document

import io.github.flockstead.sdui.core.JsonNumberFormat
import io.github.flockstead.sdui.core.JsonPath
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.SduiIssue
import io.github.flockstead.sdui.core.SduiRendererApi
import io.github.flockstead.sdui.core.expression.SduiTemplate
import io.github.flockstead.sdui.core.valueAt

/** データソースの宣言。 */
@SduiRendererApi
@ConsistentCopyVisibility
public data class SduiDataSource internal constructor(
    /** アプリの Fetcher に渡すリクエストの記述。中身はライブラリでは解釈しない（`${}` は評価してから渡す）。 */
    val request: JsonValue,
    val load: Load,
    /** 変わったら取得し直す、Store のパス（`state.reviewSort`）。 */
    val reloadOn: List<JsonPath>,
    /** 取得前の値。 */
    val initial: JsonValue?,
    /** 続きのページを足す取り方（`loadMore`）。書いていなければ `null`（仕様 11.2 節）。 */
    val paging: Paging? = null,
    /**
     * 表示中に、前の取得が終わってからこの秒数ごとに取得し直す（仕様 11.3 節）。書いていなければ `null`。
     * 読んだ値は [MIN_REFRESH_INTERVAL]〜[MAX_REFRESH_INTERVAL] に収めてある。
     */
    val refreshInterval: Double? = null,
    /** 購読型の取得で値が届いたときの扱い（仕様 11.4 節）。既定は差し替え。 */
    val mode: Mode = Mode.REPLACE,
    /** [Mode.APPEND] で残す項目の数・コードポイントの数（1〜[MAX_APPEND_LIMIT]）。 */
    val limit: Int = DEFAULT_APPEND_LIMIT,
    /**
     * `refreshInterval` に `${式}` を書いたときの式（そのときの [refreshInterval] は `null`）。取得が終わるたびと、
     * 時が来たときに評価し直し、[resolveRefreshInterval] で秒にする（`null`・0 以下なら止める。仕様 11.3 節）。
     */
    val refreshIntervalExpression: JsonValue? = null,
) {
    /** 購読で届いた値の扱い。 */
    public enum class Mode(public val rawValue: String) {
        /** 差し替える（既定）。 */
        REPLACE("replace"),

        /** 今の値に足す（配列は後ろにつなぎ、文字列は連結する）。 */
        APPEND("append"),
    }

    /**
     * 続きのページを足す取り方。パスはどれも取得した値（1 ページ分の応答）の中のパス。
     *
     * `items`・`cursor`・`hasMore` には、パスの代わりに候補のパスの配列（1〜8 個）も書ける。
     * 読み方で答えの形が変わる API（同じ一覧を、絞り方によって別の欄で返す GraphQL など）のため。
     * 前から順に見て、`items` は値が配列の最初の候補、`cursor`・`hasMore` は値が `null` でない最初の候補を使う（仕様 11.2 節）。
     */
    @ConsistentCopyVisibility
    public data class Paging internal constructor(
        /** 項目の配列のパスの候補（1 つ以上）。空のパスなら値そのものが配列。 */
        val itemsCandidates: List<JsonPath>,
        /** 次のページを指す値（カーソル）のパスの候補。`request` の `${page.cursor}` に渡す。書かなければ空。 */
        val cursorCandidates: List<JsonPath> = emptyList(),
        /** 続きがあるかの真偽のパスの候補。書かなければ空で、最後のページが空になるまで続きがあるとみなす。 */
        val hasMoreCandidates: List<JsonPath> = emptyList(),
        /** 続きのページを足す向き。既定は後ろ（[Direction.APPEND]）。 */
        val direction: Direction = Direction.APPEND,
    ) {
        /** 項目の配列のパス（候補の最初）。 */
        public val items: JsonPath get() = itemsCandidates.firstOrNull() ?: JsonPath.ROOT

        /** カーソルのパス（候補の最初。書いていなければ `null`）。 */
        public val cursor: JsonPath? get() = cursorCandidates.firstOrNull()

        /** 続きがあるかのパス（候補の最初。書いていなければ `null`）。 */
        public val hasMore: JsonPath? get() = hasMoreCandidates.firstOrNull()

        /** [value] の中で項目の配列を指すパス。値が配列の最初の候補、どれも配列でなければ最初の候補。 */
        public fun itemsPath(value: JsonValue): JsonPath = itemsCandidates.firstOrNull { value.valueAt(it) is JsonValue.Array } ?: items

        /** [value] の中の項目の配列（どの候補も配列でなければ `null`）。 */
        public fun items(value: JsonValue): List<JsonValue>? = (value.valueAt(itemsPath(value)) as? JsonValue.Array)?.items

        /** [value] の中のカーソル（`null` でない最初の候補の値。無ければ `null`）。 */
        public fun cursor(value: JsonValue): JsonValue = firstPresent(cursorCandidates, value) ?: JsonValue.Null

        /** [value] の中の「続きがあるか」の値（`null` でない最初の候補の値）。`hasMore` を書いていなければ `null`。 */
        public fun hasMore(value: JsonValue): JsonValue? = if (hasMoreCandidates.isEmpty()) null else firstPresent(hasMoreCandidates, value) ?: JsonValue.Null

        private fun firstPresent(paths: List<JsonPath>, value: JsonValue): JsonValue? = paths.firstNotNullOfOrNull { path -> value.valueAt(path)?.takeIf { it != JsonValue.Null } }

        /** 続きのページを、今の項目のどちら側に足すか（仕様 11.2 節）。 */
        public enum class Direction(public val rawValue: String) {
            /** 後ろに足す（新しいものが下に増える一覧。既定）。 */
            APPEND("append"),

            /** 前に足す（チャットの古いメッセージのように、上へ読み返す一覧）。 */
            PREPEND("prepend"),
        }

        internal companion object {
            /** パスの候補の数の上限。 */
            const val MAX_PATH_CANDIDATES: Int = 8

            private val KEYS = setOf("items", "cursor", "hasMore", "direction")

            internal fun parse(value: JsonValue, location: String, issues: MutableList<SduiIssue>): Paging? {
                fun invalid(at: String, message: String) {
                    issues += SduiIssue(SduiIssue.Code.INVALID_DATA_SOURCE, at, message)
                }
                val f = value.objectValue ?: run {
                    invalid(location, "paging must be an object")
                    return null
                }

                // 読めなければ報告して null。無い・null は空の並び。空文字は allowRoot のときだけ値そのもの。
                // 配列なら候補のパスの並び（1〜MAX_PATH_CANDIDATES 個。どれか 1 つでも読めなければ全体を読めないものとする）。
                fun paths(key: String, allowRoot: Boolean): List<JsonPath>? {
                    val raw = f[key]?.takeIf { it != JsonValue.Null } ?: return emptyList()
                    fun one(entry: JsonValue): JsonPath? {
                        val s = entry.stringValue
                        if (allowRoot && s == "") return JsonPath.ROOT
                        return s?.let { JsonPath.parse(it) }
                    }
                    val entries = (raw as? JsonValue.Array)?.items
                    if (entries != null) {
                        val found = entries.mapNotNull(::one)
                        if (entries.isNotEmpty() && entries.size <= MAX_PATH_CANDIDATES && found.size == entries.size) return found
                    } else {
                        one(raw)?.let { return listOf(it) }
                    }
                    invalid("$location.$key", "$key must be a dot path in the response, or an array of 1 to $MAX_PATH_CANDIDATES of them")
                    return null
                }
                for (key in f.keys.sorted()) {
                    if (key !in KEYS) invalid("$location.$key", "unknown paging key '$key'")
                }
                val items = paths("items", allowRoot = true)
                val cursor = paths("cursor", allowRoot = false).orEmpty()
                val hasMore = paths("hasMore", allowRoot = false).orEmpty()
                val rawDirection = f["direction"]?.takeIf { it != JsonValue.Null }
                val direction = if (rawDirection == null) {
                    Direction.APPEND
                } else {
                    Direction.entries.firstOrNull { it.rawValue == rawDirection.stringValue } ?: run {
                        invalid("$location.direction", "direction must be 'append' or 'prepend'")
                        Direction.APPEND
                    }
                }
                // 読めない items は paths() が報告済み。
                if (items == null) return null
                if (items.isEmpty()) {
                    invalid("$location.items", "paging needs 'items'")
                    return null
                }
                return Paging(items, cursor, hasMore, direction)
            }
        }
    }

    public enum class Load(public val rawValue: String) {
        /** ノード（画面）が表示されたときに読む（既定）。 */
        ON_APPEAR("onAppear"),

        /** `reload` アクションで初めて読む。 */
        MANUAL("manual"),
    }

    public companion object {
        /** `refreshInterval` の下限（秒）。これより短い値は下限にして報告する（サーバへの負荷を抑えるため）。 */
        public const val MIN_REFRESH_INTERVAL: Double = 5.0

        /** `refreshInterval` の上限（秒。1 日）。 */
        public const val MAX_REFRESH_INTERVAL: Double = 86400.0

        /** `limit` の既定。 */
        public const val DEFAULT_APPEND_LIMIT: Int = 1000

        /** `limit` の上限（`list` の項目の上限と同じ）。 */
        public const val MAX_APPEND_LIMIT: Int = 10_000

        internal fun parseTable(value: JsonValue?, location: String, issues: MutableList<SduiIssue>): Map<String, SduiDataSource> {
            if (value == null || value == JsonValue.Null) return emptyMap()
            val table = value.objectValue ?: run {
                issues += SduiIssue(SduiIssue.Code.INVALID_DATA_SOURCE, location, "data must be an object")
                return emptyMap()
            }
            val out = linkedMapOf<String, SduiDataSource>()
            for (key in table.keys.sorted()) {
                parse(table.getValue(key), "$location.$key", issues)?.let { out[key] = it }
            }
            return out
        }

        internal fun parse(value: JsonValue, location: String, issues: MutableList<SduiIssue>): SduiDataSource? {
            fun invalid(at: String, message: String) {
                issues += SduiIssue(SduiIssue.Code.INVALID_DATA_SOURCE, at, message)
            }
            val f = value.objectValue ?: run {
                invalid(location, "data source must be an object")
                return null
            }
            val request = f["request"]?.takeIf { it != JsonValue.Null } ?: run {
                invalid(location, "data source needs 'request'")
                return null
            }
            var load = Load.ON_APPEAR
            f["load"]?.let { l ->
                val parsed = Load.entries.firstOrNull { it.rawValue == l.stringValue }
                if (parsed != null) load = parsed else invalid("$location.load", "load must be 'onAppear' or 'manual'")
            }
            val reloadOn = mutableListOf<JsonPath>()
            f["reloadOn"]?.let { r ->
                if (r is JsonValue.Array) {
                    r.items.forEachIndexed { i, item ->
                        // data.* を許すと、取得の結果がまた取得を呼んで止まらなくなるので、state と env だけにする。
                        val path = item.stringValue?.let { JsonPath.parse(it) }
                            ?.takeIf { it.segments.firstOrNull() == "state" || it.segments.firstOrNull() == "env" }
                        if (path == null) {
                            invalid("$location.reloadOn.$i", "reloadOn entries must be state.* or env.* paths")
                        } else if (path !in reloadOn) {
                            reloadOn += path
                        }
                    }
                } else {
                    invalid("$location.reloadOn", "reloadOn must be an array")
                }
            }
            val paging = f["paging"]?.takeIf { it != JsonValue.Null }?.let { Paging.parse(it, "$location.paging", issues) }
            var refreshIntervalExpression: JsonValue? = null
            val refreshInterval = f["refreshInterval"]?.takeIf { it != JsonValue.Null }?.let {
                if (it is JsonValue.Str && SduiTemplate.hasMarker(it.value)) {
                    refreshIntervalExpression = it
                    null
                } else {
                    parseRefreshInterval(it, "$location.refreshInterval", issues)
                }
            }
            var mode = SduiDataSource.Mode.REPLACE
            f["mode"]?.takeIf { it != JsonValue.Null }?.let { m ->
                val parsed = Mode.entries.firstOrNull { it.rawValue == m.stringValue }
                if (parsed != null) mode = parsed else invalid("$location.mode", "mode must be 'replace' or 'append'")
            }
            if (mode == Mode.APPEND && paging != null) {
                invalid("$location.mode", "mode 'append' cannot be used with paging")
                mode = Mode.REPLACE
            }
            var limit = DEFAULT_APPEND_LIMIT
            f["limit"]?.takeIf { it != JsonValue.Null }?.let { l ->
                val n = (l as? JsonValue.Number)?.value?.takeIf { it.isFinite() && it == Math.floor(it) }
                if (n == null) {
                    invalid("$location.limit", "limit must be an integer")
                } else {
                    limit = n.coerceIn(1.0, MAX_APPEND_LIMIT.toDouble()).toInt()
                    if (limit.toDouble() != n) invalid("$location.limit", "limit must be between 1 and $MAX_APPEND_LIMIT")
                }
            }
            return SduiDataSource(request, load, reloadOn, f["initial"], paging, refreshInterval, mode, limit, refreshIntervalExpression)
        }

        /**
         * 式の `refreshInterval` を評価した値を秒にする（仕様 11.3 節）。`null`・0 以下の数は止める（`null`、報告しない）。
         * 0 より大きい数は [MIN_REFRESH_INTERVAL]〜[MAX_REFRESH_INTERVAL] に収め、外なら報告する。数でも `null` でもなければ報告して止める。
         */
        internal fun resolveRefreshInterval(value: JsonValue, location: String, issues: MutableList<SduiIssue>): Double? {
            if (value == JsonValue.Null) return null
            val n = (value as? JsonValue.Number)?.value?.takeIf { it.isFinite() } ?: run {
                issues += SduiIssue(SduiIssue.Code.INVALID_DATA_SOURCE, location, "refreshInterval must evaluate to a number of seconds or null")
                return null
            }
            if (n <= 0) return null
            return parseRefreshInterval(value, location, issues)
        }

        /** `refreshInterval` を読む。数でなければ報告して `null`。範囲の外なら範囲に収めて報告する。 */
        internal fun parseRefreshInterval(value: JsonValue, location: String, issues: MutableList<SduiIssue>): Double? {
            val n = (value as? JsonValue.Number)?.value?.takeIf { it.isFinite() } ?: run {
                issues += SduiIssue(SduiIssue.Code.INVALID_DATA_SOURCE, location, "refreshInterval must be a number of seconds")
                return null
            }
            val clamped = n.coerceIn(MIN_REFRESH_INTERVAL, MAX_REFRESH_INTERVAL)
            if (clamped != n) {
                val min = JsonNumberFormat.canonical(MIN_REFRESH_INTERVAL)
                val max = JsonNumberFormat.canonical(MAX_REFRESH_INTERVAL)
                issues += SduiIssue(SduiIssue.Code.INVALID_DATA_SOURCE, location, "refreshInterval must be between $min and $max seconds")
            }
            return clamped
        }
    }
}
