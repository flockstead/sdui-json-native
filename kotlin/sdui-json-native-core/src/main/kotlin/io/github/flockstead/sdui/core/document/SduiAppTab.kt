package io.github.flockstead.sdui.core.document

import io.github.flockstead.sdui.core.JsonValue

/**
 * [SduiAppDocument] のタブの式を評価した、描く値。Swift の `SduiAppTab` と同じ。
 *
 * 項目が増えてもバイナリの互換を保てるよう、作るのはコアだけにする（構築子と `copy` は internal）。
 */
@ConsistentCopyVisibility
public data class SduiAppTab internal constructor(
    /** アプリの中で一意の名前。 */
    val id: String,
    /** タブの名前。アイコンで描くときも読み上げに使う。 */
    val label: String,
    /** アイコンの名前。`null` なら文字だけ。 */
    val icon: String?,
    /** 選んでいるときのアイコンの名前（書いていなければ `null`）。 */
    val selectedIcon: String?,
    /** タブの最初の画面の `route`。 */
    val route: String,
    /** 最初の画面の `params`。 */
    val params: JsonValue,
    /** バッジ。`null` は出さない、空文字は印（点）だけ、それ以外はその文字。 */
    val badge: String?,
    /** 骨格の中の場所（`tabs.<元の添字>`）。画像を取れなかったときの報告に使う。 */
    val location: String,
    /** アイコンの画像（書いていなければ `null`）。 */
    val iconImage: SduiAppIconImage?,
) {
    /**
     * 描く画像の URL（仕様 18 節）。選んでいるときは `selectedUrl`、無い・まだ読めていないなら `url`。選んでいないときは `url`。
     * 読めている画像が無ければ `null`（[iconName] の絵で描く）。[loaded] は、その URL の画像を読めているか。
     */
    public fun iconImageUrl(
        selected: Boolean,
        loaded: (String) -> Boolean,
    ): String? {
        val image = iconImage ?: return null
        val selectedUrl = image.selectedUrl
        if (selected && selectedUrl != null && loaded(selectedUrl)) return selectedUrl
        return image.url.takeIf(loaded)
    }

    /**
     * 描くアイコンの名前（仕様 18 節）。選んでいるときは [selectedIcon]、無ければ [icon] + `.fill`（[exists] がその絵を
     * 持つと言えば）、無ければ [icon]。選んでいないときは [icon]。`null` なら文字だけ。
     * [exists] は、アプリが登録した絵か組み込みにその名前があるか。
     */
    public fun iconName(
        selected: Boolean,
        exists: (String) -> Boolean,
    ): String? {
        if (!selected) return icon
        if (selectedIcon != null) return selectedIcon
        val base = icon ?: return null
        val filled = "$base.fill"
        return if (exists(filled)) filled else base
    }
}

/**
 * 下のタブのアイコンの画像（仕様 18 節の `iconImage`）。絵の形だけを使い、名前のアイコンと同じ色で塗る。
 * Swift の `SduiAppIconImage` と同じ。
 */
public class SduiAppIconImage(
    /** 画像の URL。 */
    public val url: String,
    /** 選んでいるときの画像の URL。`null` なら [url]。 */
    public val selectedUrl: String? = null,
) {
    /** 取る画像の URL（同じものは 1 つにまとめる）。 */
    public val urls: List<String> get() = listOfNotNull(url, selectedUrl).distinct()

    override fun equals(other: Any?): Boolean = other is SduiAppIconImage && url == other.url && selectedUrl == other.selectedUrl

    override fun hashCode(): Int = 31 * url.hashCode() + selectedUrl.hashCode()

    override fun toString(): String = "SduiAppIconImage(url=$url, selectedUrl=$selectedUrl)"
}

/**
 * タブを切り替えるときの動き（仕様 18 節）。Swift の `SduiAppTabTransition` と同じ。
 */
public enum class SduiAppTabTransition(
    /** JSON での書き方。 */
    public val rawValue: String,
) {
    /**
     * その OS の標準（既定）。Android は Material の「フェードスルー」（前の画面が薄れて消えてから、次の画面が少し小さい所から
     * 浮かび上がる）。iOS は `TabView` の標準どおり、すぐ切り替える。
     */
    STANDARD("standard"),

    /** 動かさず、すぐ切り替える。 */
    NONE("none"),
}
