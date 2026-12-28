package io.github.flockstead.sdui.core.document

import io.github.flockstead.sdui.core.SduiIssue
import io.github.flockstead.sdui.core.SduiIssueReporter
import io.github.flockstead.sdui.core.style.SduiColor
import io.github.flockstead.sdui.core.style.SduiColorScheme
import io.github.flockstead.sdui.core.style.SduiTheme

/**
 * 下のタブのバーの色（仕様 18 節）。どちらも `null` なら OS の既定（iOS の `TabView`、Android の Material 3 の `NavigationBar`）。
 * 色はテーマの `@color/<名前>` でも書ける。そのときは名前を [tintToken]・[backgroundToken] に残し、描くときに [resolved] でテーマから引く。
 * Swift の `SduiAppTabBar` と同じ。
 */
public data class SduiAppTabBar(
    /** 選んでいるタブのアイコンと文字の色。 */
    val tint: SduiColor?,
    /** バーの背景の色。 */
    val background: SduiColor?,
    /** `tint` を `@color/<名前>` で書いたときの名前（そのとき [tint] は `null`）。 */
    val tintToken: String? = null,
    /** `background` を `@color/<名前>` で書いたときの名前（そのとき [background] は `null`）。 */
    val backgroundToken: String? = null,
) {
    /**
     * テーマの色を引いた、描く色（トークンは無くなる）。[theme] の [scheme] の見た目の色（ダークなら `darkColors` が勝つ。仕様 15.3 節）で引く。
     * テーマが無い・その名前の色が無ければ、その色は `null`（OS の既定）にして、`invalidApp@tabBar.<キー>` を [report] に流す。
     */
    public fun resolved(theme: SduiTheme?, scheme: SduiColorScheme, report: SduiIssueReporter? = null): SduiAppTabBar {
        if (tintToken == null && backgroundToken == null) return this
        val colors = theme?.resolved(scheme)?.colors.orEmpty()
        fun look(token: String?, literal: SduiColor?, key: String): SduiColor? {
            if (token == null) return literal
            return colors[token]
                ?: null.also { report?.invoke(SduiIssue(SduiIssue.Code.INVALID_APP, "tabBar.$key", "@color/$token is not in the theme")) }
        }
        return SduiAppTabBar(look(tintToken, tint, "tint"), look(backgroundToken, background, "background"))
    }
}

/**
 * 上のバー（画面のタイトルのバー。iOS の `NavigationStack` のバー、Android の Material 3 の `TopAppBar`）の色（仕様 18 節）。
 * `null` なら OS の既定。色はテーマの `@color/<名前>` でも書ける。そのときは名前を [backgroundToken]・[tintToken]・[titleToken] に残し、
 * 描くときに [resolved] でテーマから引く。[tint] はバーのボタン（戻る・閉じる・`actions`）の色、[title] は題の文字の色で、書かなければ
 * 見た目の向き（ライト・ダーク）に合った OS の色。iOS は `tint` をバーにだけ掛け、画面の中のボタンには伝えない。
 * Swift の `SduiAppNavigationBar` と同じ。
 */
public data class SduiAppNavigationBar(
    /** バーの背景の色。 */
    val background: SduiColor?,
    /** `background` を `@color/<名前>` で書いたときの名前（そのとき [background] は `null`）。 */
    val backgroundToken: String? = null,
    /** バーのボタン（戻る・閉じる・`actions`）の色。 */
    val tint: SduiColor? = null,
    /** `tint` を `@color/<名前>` で書いたときの名前（そのとき [tint] は `null`）。 */
    val tintToken: String? = null,
    /** 題の文字の色。 */
    val title: SduiColor? = null,
    /** `title` を `@color/<名前>` で書いたときの名前（そのとき [title] は `null`）。 */
    val titleToken: String? = null,
) {
    /**
     * テーマの色を引いた、描く色（トークンは無くなる）。引き方は [SduiAppTabBar.resolved] と同じ。
     * その名前の色が無ければその色は `null`（OS の既定）にして、`invalidApp@navigationBar.<キー>` を [report] に流す。
     */
    public fun resolved(theme: SduiTheme?, scheme: SduiColorScheme, report: SduiIssueReporter? = null): SduiAppNavigationBar {
        if (backgroundToken == null && tintToken == null && titleToken == null) return this
        val colors = theme?.resolved(scheme)?.colors.orEmpty()
        fun look(token: String?, literal: SduiColor?, key: String): SduiColor? {
            if (token == null) return literal
            return colors[token]
                ?: null.also { report?.invoke(SduiIssue(SduiIssue.Code.INVALID_APP, "navigationBar.$key", "@color/$token is not in the theme")) }
        }
        return SduiAppNavigationBar(
            background = look(backgroundToken, background, "background"),
            tint = look(tintToken, tint, "tint"),
            title = look(titleToken, title, "title"),
        )
    }
}
