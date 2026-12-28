package io.github.flockstead.sdui.core.document

import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.SduiIssue
import io.github.flockstead.sdui.core.SduiIssueReporter
import io.github.flockstead.sdui.core.expression.SduiBinding
import io.github.flockstead.sdui.core.expression.SduiScope
import io.github.flockstead.sdui.core.expression.SduiTemplate
import io.github.flockstead.sdui.core.nonEmptyString
import io.github.flockstead.sdui.core.style.SduiAppearance
import io.github.flockstead.sdui.core.style.SduiColor
import io.github.flockstead.sdui.core.style.SduiToken

/**
 * アプリの骨格のドキュメント（仕様 18 節）。下のタブの並び・名前・アイコン・各タブの最初の画面・バッジを、画面ドキュメントとは
 * 別の JSON で決める（アプリを出し直さずにタブを変えるため）。
 *
 * ```json
 * { "version": 1, "initialTab": "home", "tabs": [
 *   { "id": "home", "label": "ホーム", "icon": "house", "route": "home" },
 *   { "id": "inbox", "label": "通知", "icon": "bell", "route": "inbox", "badge": "${'$'}{env.unread}" } ] }
 * ```
 *
 * 描くのは `sdui-json-native-compose-navigation` の `SduiTabHost`（SwiftUI は `SduiTabHost`）。ここでは JSON を読み、ラベルとバッジの式を
 * 評価した値（[SduiAppTab]）を出すだけにする。Swift の `SduiAppDocument` と同じ。
 */
@ConsistentCopyVisibility
public data class SduiAppDocument internal constructor(
    /** 読んだ版。 */
    val version: Int,
    /** タブ（1 つ以上、[MAX_TABS] まで）。 */
    val tabs: List<Tab>,
    /** 最初に選ぶタブの添字。 */
    val initialTab: Int,
    /** アプリ全体の見た目（タブのバーと画面。仕様 18 節）。`null` ならテーマの `appearance` に従う。 */
    val appearance: SduiAppearance?,
    /** 下のタブのバーの色（仕様 18 節）。`null` なら OS の既定。 */
    val tabBar: SduiAppTabBar?,
    /** パースの途中で見つかった問題。 */
    val issues: List<SduiIssue>,
    /** タブを切り替えるときの動き（仕様 18 節）。書いていなければ [SduiAppTabTransition.STANDARD]。 */
    val tabTransition: SduiAppTabTransition = SduiAppTabTransition.STANDARD,
    /** 上のバー（画面のタイトルのバー）の色（仕様 18 節）。`null` なら OS の既定。 */
    val navigationBar: SduiAppNavigationBar? = null,
    /** URL から開く画面の対応表（仕様 18.2 節）。書いていなければ [SduiDeepLinks.EMPTY]。読んだときの報告は [issues] に入る。 */
    val links: SduiDeepLinks = SduiDeepLinks.EMPTY,
    /** アプリが使うテーマの名前（仕様 18 節）。`null` ならホストの既定のテーマ。ライブラリはテーマを取りに行かない（取って渡すのはアプリ）。 */
    val theme: String? = null,
) {
    /** 1 つのタブ（評価する前）。 */
    @ConsistentCopyVisibility
    public data class Tab internal constructor(
        /** アプリの中で一意の名前。 */
        val id: String,
        internal val label: SduiBinding,
        /** アイコンの名前（`house`・`bell`）。`null` なら文字だけ。 */
        val icon: String?,
        /** 選んでいるときのアイコンの名前。`null` ならレンダラが決める（`icon` + `.fill` が組み込みにあればそれ、無ければ `icon`）。 */
        val selectedIcon: String?,
        /** タブの最初の画面の `route`。 */
        val route: String,
        /** 最初の画面の `params`（無ければ `null`）。 */
        val params: JsonValue,
        internal val badge: SduiBinding?,
        /** 元の JSON の添字（報告の場所に使う）。 */
        internal val index: Int,
        /** アイコンの画像（`iconImage`）。`null` なら名前の絵だけ。 */
        val iconImage: SduiAppIconImage?,
    )

    /** `route` がタブの最初の画面の `route` であるタブの添字（いくつもあれば先のもの）。無ければ `null`。 */
    public fun tabIndex(forRoot: String): Int? = tabs.indexOfFirst { it.route == forRoot }.takeIf { it >= 0 }

    /**
     * ラベルとバッジの式を [scope] で評価して、描く値にします。描き直すたびに呼んでよいが、評価の誤りはそのたびに報告します。
     *
     * [scope] にはアプリの `env`（未読の件数など）と、アプリの関数・文言の表を入れる（画面の `state` は無い）。
     * 報告の場所は `tabs.<元の添字>.label`・`tabs.<元の添字>.badge`。
     *
     * - ラベル: 文字列・数値・bool は `${'$'}{}` の埋め込みと同じ形。`null` は空文字。配列・オブジェクトは報告して空文字。
     * - バッジ: `null`・`false`・空文字・1 未満の数・整数でない数は出さない。`true` は印だけ（[SduiAppTab.badge] が空文字）。
     *   1 以上の整数は数字（99 を超えたら `99+`）、文字列はそのまま。配列・オブジェクトは報告して出さない。
     */
    public fun resolve(
        scope: SduiScope,
        report: SduiIssueReporter? = null,
    ): List<SduiAppTab> =
        tabs.map { tab ->
            val at = "tabs.${tab.index}"
            val label = labelText(tab.label.evaluate(scope, report), at, report)
            val badge = tab.badge?.let { badgeText(it.evaluate(scope, report), at, report) }
            SduiAppTab(tab.id, label, tab.icon, tab.selectedIcon, tab.route, tab.params, badge, at, tab.iconImage)
        }

    /** 評価したラベルの値を描く文字にする。配列・オブジェクトは報告して空文字。 */
    private fun labelText(
        value: JsonValue,
        at: String,
        report: SduiIssueReporter?,
    ): String =
        when (value) {
            is JsonValue.Array, is JsonValue.Object -> {
                report?.invoke(SduiIssue(SduiIssue.Code.INVALID_APP, "$at.label", "label must be a string, number or bool"))
                ""
            }

            else -> {
                SduiTemplate.embed(value)
            }
        }

    /** 評価したバッジの値を描く文字にする（`null` は出さない、空文字は印だけ）。配列・オブジェクトは報告して出さない。 */
    private fun badgeText(
        value: JsonValue,
        at: String,
        report: SduiIssueReporter?,
    ): String? =
        SduiBadge.text(value) {
            report?.invoke(SduiIssue(SduiIssue.Code.INVALID_APP, "$at.badge", SduiBadge.MESSAGE))
        }

    public companion object {
        /** 読めるスキーマの版。 */
        public const val SUPPORTED_VERSION: Int = 1

        /** タブの数の上限（iOS の `TabView` が「その他」にまとめずに並べられる数、Material のナビゲーションバーの推奨の上限）。 */
        public const val MAX_TABS: Int = 5

        private val ROOT_KEYS = setOf("version", "tabs", "initialTab", "appearance", "theme", "tabBar", "navigationBar", "tabTransition", "links")
        private val TAB_BAR_KEYS = setOf("tint", "background")
        private val NAVIGATION_BAR_KEYS = setOf("background", "tint", "title")
        private val TAB_KEYS = setOf("id", "label", "icon", "selectedIcon", "iconImage", "route", "params", "badge")

        /** JSON の文字列からパースします。 */
        public fun parse(json: String): SduiAppDocument = parse(JsonValue.parse(json))

        /** JSON のバイト列（UTF-8）からパースします。 */
        public fun parse(bytes: ByteArray): SduiAppDocument = parse(JsonValue.parse(bytes))

        /** JSON として不正・ルートがオブジェクトでない・使えるタブが 1 つも無いときだけ [SduiAppDocumentException] を投げます。 */
        public fun parse(json: JsonValue): SduiAppDocument {
            val root = json.objectValue ?: throw SduiAppDocumentException.RootIsNotAnObject
            val issues = mutableListOf<SduiIssue>()
            for (key in root.keys.sorted()) if (key !in ROOT_KEYS) issues += invalidApp(key, "unknown key '$key'")
            // 報告はキーの順（version → tabs → … → tabTransition）に並ぶ。
            // 骨格の `version` は `null` を無いのと同じに読む（画面と部品の束は報告する）。
            val version = parseVersion(root["version"]?.takeIf { it != JsonValue.Null }, SUPPORTED_VERSION, issues)
            val tabs = parseTabs(root["tabs"], issues)
            val initial = parseInitialTab(root["initialTab"], tabs, issues)
            val appearance = parseAppearance(root["appearance"], issues)
            val theme = parseTheme(root["theme"], issues)
            val tabBar = parseTabBar(root["tabBar"], issues)
            val navigationBar = parseNavigationBar(root["navigationBar"], issues)
            val tabTransition = parseTabTransition(root["tabTransition"], issues)
            val links = SduiDeepLinks.parseLinks(root["links"], issues)
            if (tabs.isEmpty()) throw SduiAppDocumentException.NoTabs(issues.toList())
            return SduiAppDocument(
                version, tabs, initial, appearance, tabBar, issues.toList(), tabTransition, navigationBar, SduiDeepLinks(links, emptyList()), theme,
            )
        }

        private fun invalidApp(
            location: String,
            message: String,
        ): SduiIssue = SduiIssue(SduiIssue.Code.INVALID_APP, location, message)

        /** `tabs`。読めないタブと、[MAX_TABS] を超えた分は報告して読み飛ばす。 */
        private fun parseTabs(
            value: JsonValue?,
            issues: MutableList<SduiIssue>,
        ): List<Tab> {
            when (value) {
                is JsonValue.Array -> {
                    val tabs = mutableListOf<Tab>()
                    val seen = mutableSetOf<String>()
                    value.items.forEachIndexed { i, item ->
                        val tab = parseTab(item, i, seen, issues) ?: return@forEachIndexed
                        // 上限を超えた分は読み飛ばす（形の誤りは上限より先に、その場所に報告する）。
                        if (tabs.size >= MAX_TABS) {
                            issues += invalidApp("tabs.$i", "an app can have at most $MAX_TABS tabs")
                            return@forEachIndexed
                        }
                        tabs += tab
                        seen += tab.id
                    }
                    return tabs.toList()
                }

                null, JsonValue.Null -> {
                    issues += invalidApp("tabs", "an app needs 'tabs'")
                }

                else -> {
                    issues += invalidApp("tabs", "tabs must be an array")
                }
            }
            return emptyList()
        }

        /** `initialTab`（タブの id）の添字。無い・読めない・その id のタブが無いなら最初のタブ（読めない・無いときは報告する）。 */
        private fun parseInitialTab(
            value: JsonValue?,
            tabs: List<Tab>,
            issues: MutableList<SduiIssue>,
        ): Int {
            when (value) {
                null, JsonValue.Null -> {
                    return 0
                }

                is JsonValue.Str -> {
                    val i = tabs.indexOfFirst { it.id == value.value }
                    if (i >= 0) return i
                    issues += invalidApp("initialTab", "no tab has the id '${value.value}'")
                }

                else -> {
                    issues += invalidApp("initialTab", "initialTab must be a tab id")
                }
            }
            return 0
        }

        /** `theme`。無い・`null` なら `null`。空でない文字列でなければ報告して `null`。 */
        private fun parseTheme(
            value: JsonValue?,
            issues: MutableList<SduiIssue>,
        ): String? {
            if (value == null || value == JsonValue.Null) return null
            val name = value.stringValue
            if (name.isNullOrEmpty()) {
                issues += invalidApp("theme", "theme must be a non-empty theme name")
                return null
            }
            return name
        }

        /** `appearance`。無い・`null`・知らない値なら `null`（知らない値は報告する）。 */
        private fun parseAppearance(
            value: JsonValue?,
            issues: MutableList<SduiIssue>,
        ): SduiAppearance? {
            if (value == null || value == JsonValue.Null) return null
            val appearance = SduiAppearance.entries.firstOrNull { it.rawValue == value.stringValue }
            if (appearance == null) issues += invalidApp("appearance", "appearance must be one of system, light, dark")
            return appearance
        }

        /** `tabBar`。色が 1 つも読めなければ `null`（OS の既定）。 */
        private fun parseTabBar(
            value: JsonValue?,
            issues: MutableList<SduiIssue>,
        ): SduiAppTabBar? {
            val bar = barObject(value, "tabBar", TAB_BAR_KEYS, issues) ?: return null
            val (tint, tintToken) = barColor(bar, "tabBar", "tint", issues)
            val (background, backgroundToken) = barColor(bar, "tabBar", "background", issues)
            if (listOf(tint, tintToken, background, backgroundToken).all { it == null }) return null
            return SduiAppTabBar(tint, background, tintToken, backgroundToken)
        }

        /** `navigationBar`。色が読めなければ `null`（OS の既定）。 */
        private fun parseNavigationBar(
            value: JsonValue?,
            issues: MutableList<SduiIssue>,
        ): SduiAppNavigationBar? {
            val bar = barObject(value, "navigationBar", NAVIGATION_BAR_KEYS, issues) ?: return null
            val (background, backgroundToken) = barColor(bar, "navigationBar", "background", issues)
            val (tint, tintToken) = barColor(bar, "navigationBar", "tint", issues)
            val (title, titleToken) = barColor(bar, "navigationBar", "title", issues)
            if (listOf(background, backgroundToken, tint, tintToken, title, titleToken).all { it == null }) return null
            return SduiAppNavigationBar(background, backgroundToken, tint, tintToken, title, titleToken)
        }

        /** バーの設定のオブジェクト（無い・`null` なら `null`、オブジェクトでなければ報告して `null`）。知らないキーは報告する。 */
        private fun barObject(
            value: JsonValue?,
            prefix: String,
            keys: Set<String>,
            issues: MutableList<SduiIssue>,
        ): JsonValue.Object? =
            when (value) {
                null, JsonValue.Null -> {
                    null
                }

                is JsonValue.Object -> {
                    for (key in value.fields.keys.sorted()) if (key !in keys) issues += invalidApp("$prefix.$key", "unknown key '$key'")
                    value
                }

                else -> {
                    issues += invalidApp(prefix, "$prefix must be an object")
                    null
                }
            }

        /** バーの色: 色か、テーマの `@color/<名前>`（名前を残し、描くときにテーマで引く）。読めなければ報告して両方 `null`。 */
        private fun barColor(
            bar: JsonValue.Object,
            prefix: String,
            key: String,
            issues: MutableList<SduiIssue>,
        ): Pair<SduiColor?, String?> {
            val c = bar.fields[key] ?: return null to null
            if (c == JsonValue.Null) return null to null
            SduiToken.parse(c)?.takeIf { it.group == SduiToken.Group.COLOR }?.let { return null to it.name }
            val parsed = c.stringValue?.let(SduiColor::parse)
            if (parsed == null) issues += invalidApp("$prefix.$key", "$key must be a color like #RRGGBB or a @color/ token")
            return parsed to null
        }

        /** `tabTransition`。無い・`null` なら標準。 */
        private fun parseTabTransition(
            value: JsonValue?,
            issues: MutableList<SduiIssue>,
        ): SduiAppTabTransition {
            if (value == null || value == JsonValue.Null) return SduiAppTabTransition.STANDARD
            // 大文字小文字を区別する。知らない値は、新しい版で増える動きを古いアプリが OS の標準で出せるように、標準にする。
            val known = SduiAppTabTransition.entries.firstOrNull { it.rawValue == value.stringValue }
            if (known == null) issues += invalidApp("tabTransition", "tabTransition must be one of standard, none")
            return known ?: SduiAppTabTransition.STANDARD
        }

        private fun parseTab(
            item: JsonValue,
            index: Int,
            seen: Set<String>,
            issues: MutableList<SduiIssue>,
        ): Tab? {
            val at = "tabs.$index"

            fun invalid(
                location: String,
                message: String,
            ): Tab? {
                issues += SduiIssue(SduiIssue.Code.INVALID_APP, location, message)
                return null
            }
            val f = item.objectValue ?: return invalid(at, "a tab must be an object")
            for (key in f.keys.sorted()) if (key !in TAB_KEYS) invalid("$at.$key", "unknown key '$key'")
            val id = f["id"]?.stringValue
            if (id.isNullOrEmpty()) return invalid("$at.id", "a tab needs a non-empty string 'id'")
            val l =
                f["label"]?.takeIf { it is JsonValue.Str || it is JsonValue.Number || it is JsonValue.Bool }
                    ?: return invalid("$at.label", "a tab needs a 'label' (string, number or bool)")
            val route = f["route"]?.stringValue
            if (route.isNullOrEmpty()) return invalid("$at.route", "a tab needs a non-empty string 'route'")
            // 同じ id は先のものを使う（正規化せず、UTF-16 の並びで比べる）。
            if (id in seen) return invalid("$at.id", "duplicate tab id '$id'")
            val icon = parseIcon(f["icon"], "$at.icon", issues)
            val selectedIcon = parseIcon(f["selectedIcon"], "$at.selectedIcon", issues)
            val iconImage = parseIconImage(f["iconImage"], "$at.iconImage", issues)
            val badge = when (val b = f["badge"]) {
                null, JsonValue.Null -> null
                is JsonValue.Str, is JsonValue.Number, is JsonValue.Bool -> SduiBinding.compile(b, "$at.badge") { issues += it }
                else -> {
                    invalid("$at.badge", SduiBadge.MESSAGE)
                    null
                }
            }
            val label = SduiBinding.compile(l, "$at.label") { issues += it }
            return Tab(id, label, icon, selectedIcon, route, f["params"] ?: JsonValue.Null, badge, index, iconImage)
        }

        private val ICON_IMAGE_KEYS = setOf("url", "selectedUrl")

        /** `iconImage`。無い・`null` なら `null`。形が違う・`url` が読めないときは報告して `null`（名前の絵で描く）。 */
        private fun parseIconImage(
            value: JsonValue?,
            location: String,
            issues: MutableList<SduiIssue>,
        ): SduiAppIconImage? {
            fun invalid(
                at: String,
                message: String,
            ) {
                issues += SduiIssue(SduiIssue.Code.INVALID_APP, at, message)
            }
            if (value == null || value == JsonValue.Null) return null
            val f = (value as? JsonValue.Object)?.fields
            if (f == null) {
                invalid(location, "iconImage must be an object with 'url'")
                return null
            }
            for (key in f.keys.sorted()) if (key !in ICON_IMAGE_KEYS) invalid("$location.$key", "unknown key '$key'")
            val url = f["url"]?.stringValue
            if (url.isNullOrEmpty()) {
                invalid("$location.url", "iconImage needs a non-empty string 'url'")
                return null
            }
            val selected = f["selectedUrl"]
            if (selected == null || selected == JsonValue.Null) return SduiAppIconImage(url)
            val selectedUrl = selected.nonEmptyString
            if (selectedUrl == null) invalid("$location.selectedUrl", "selectedUrl must be a non-empty string")
            return SduiAppIconImage(url, selectedUrl)
        }

        private fun parseIcon(
            value: JsonValue?,
            location: String,
            issues: MutableList<SduiIssue>,
        ): String? {
            if (value == null || value == JsonValue.Null) return null
            val s = value.stringValue
            if (s != null && SduiNavigation.isIconName(s)) return s
            issues += SduiIssue(SduiIssue.Code.INVALID_APP, location, "icon must be an icon name like 'house' or 'bell.fill'")
            return null
        }
    }
}

/** [SduiAppDocument.parse] の失敗。 */
public sealed class SduiAppDocumentException(
    message: String,
) : Exception(message) {
    /** ルートが JSON のオブジェクトでない。 */
    public data object RootIsNotAnObject : SduiAppDocumentException("rootIsNotAnObject") {
        private fun readResolve(): Any = RootIsNotAnObject
    }

    /** 使えるタブが 1 つも無い。[issues] はそれまでに見つかった問題（どのタブがなぜ読めなかったか）。 */
    public class NoTabs(
        public val issues: List<SduiIssue>,
    ) : SduiAppDocumentException("noTabs")
}
