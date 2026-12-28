package io.github.flockstead.sdui.compose.navigation

import android.os.Handler
import android.os.Looper
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.LocalSaveableStateRegistry
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.navigation3.ui.NavDisplay
import io.github.flockstead.sdui.compose.LocalSduiScreenCover
import io.github.flockstead.sdui.compose.LocalSduiScreenVisibility
import io.github.flockstead.sdui.compose.SduiConfiguration
import io.github.flockstead.sdui.compose.SduiFixedAppearance
import io.github.flockstead.sdui.compose.SduiNavigationBarState
import io.github.flockstead.sdui.compose.SduiScreenCover
import io.github.flockstead.sdui.compose.SduiScreenVisibility
import io.github.flockstead.sdui.compose.currentSduiActionHandler
import io.github.flockstead.sdui.compose.currentSduiTheme
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.action.SduiActionHandler
import io.github.flockstead.sdui.core.document.SduiActionList
import io.github.flockstead.sdui.core.document.SduiDeepLinks
import io.github.flockstead.sdui.core.document.SduiNavigationStack
import io.github.flockstead.sdui.core.document.SduiPresentation
import java.util.UUID

/**
 * [SduiNavigationHost] の履歴を、アプリのコード（sdui-json-native でない画面のボタンなど）から動かすもの。
 * JSON の `navigate`・`back` と同じ規則で履歴を変える（[canOpen] は見ない）。メインスレッドから呼ぶ。
 */
@Stable
public class SduiNavigator internal constructor(
    private val read: () -> SduiNavigationStack,
    private val write: (SduiNavigationStack) -> Unit,
    /** `navigate` を履歴に当てる前に見るもの（[SduiTabHost] のタブの移動）。引き受けたら `true`、引き受けなければ `null`。 */
    private val intercept: SduiNavigateIntercept? = null,
) {
    /** 今の履歴。 */
    public val stack: SduiNavigationStack get() = read()

    /**
     * `navigate` と同じ（[presentation] は開き方。シートの高さと移り方も持つ）。上限で移れなければ `false`。
     */
    public fun navigate(
        route: String,
        params: JsonValue = JsonValue.Null,
        presentation: SduiPresentation = SduiPresentation.Push(),
    ): Boolean = intercept?.invoke(route, params, presentation) ?: navigateInStack(route, params, presentation)

    /** intercept を見ずに履歴に当てる（ハンドラが先に intercept を見たあと。同じ navigate で 2 回呼ばない）。 */
    internal fun navigateInStack(
        route: String,
        params: JsonValue,
        presentation: SduiPresentation,
        onResult: SduiActionList = SduiActionList.EMPTY,
        from: Long? = null,
    ): Boolean = apply(read().navigate(route, params, presentation, onResult, from))

    /** 1 つ前の画面に戻る（モーダルの最初の画面ならそのモーダルを閉じる）。最初の画面だけなら `false`。 */
    public fun back(): Boolean = apply(read().back())

    /** `back` の `result` と同じ（閉じた画面を `onResult` 付きで開いた画面に [result] を返す）。最初の画面だけなら `false`。 */
    public fun back(result: JsonValue): Boolean = apply(read().back(result))

    /** いちばん上のモーダルを、中で積んだ画面ごと閉じる。モーダルが無ければ `false`。 */
    public fun dismiss(): Boolean = apply(read().dismiss())

    /** [id] の画面から上を閉じる（←・× を押したとき）。もう無い・最初の画面なら `false`（何度呼んでも下の画面は閉じない）。 */
    public fun close(id: Long): Boolean = close(id, null)

    /** [id] の画面から上を閉じ、[result] があれば開いた画面に返す（[SduiNavigationStack.close]）。 */
    internal fun close(id: Long, result: JsonValue?): Boolean = apply(read().close(id, result))

    /** [id] の画面への受け取っていない結果を受け取る（履歴から消す）。無ければ `null`。 */
    internal fun takeResult(id: Long): SduiNavigationStack.ResultDelivery? {
        val (delivery, next) = read().takeResult(id) ?: return null
        write(next)
        return delivery
    }

    /**
     * [url] を [links] で行き先にして、`navigate` と同じく開く（仕様 18.2 節）。当たる対応が無い・[canOpen] が断った・上限で
     * 移れなかったら `false`。
     */
    internal fun open(url: String, links: SduiDeepLinks, canOpen: (String) -> Boolean): Boolean {
        val target = links.match(url, canOpen) ?: return false
        return navigate(target.route, target.params, target.presentation)
    }

    private fun apply(next: SduiNavigationStack?): Boolean {
        if (next != null) write(next)
        return next != null
    }
}

/**
 * 履歴の 1 項目の上のバー。既定は [SduiTopAppBar]。色を画面ごとに変える・自前のバーにするときに渡す。
 *
 * [state] は画面の `navigation`、[icon] は左上のボタン（履歴の位置で決めたもの）、[onIcon] は押したとき（1 つ戻る・閉じる）。
 */
public typealias SduiNavigationTopBar = @Composable (
    entry: SduiNavigationStack.Entry,
    state: SduiNavigationBarState,
    icon: SduiNavigationIcon,
    onIcon: () -> Unit,
) -> Unit

/**
 * ライブラリ標準の画面の遷移（仕様 1.5 節）。`navigate`・`back` を受けて、Navigation 3 の `NavDisplay` で画面を移る
 * （積む・戻るは Material の標準のアニメーションと予測型の戻るジェスチャー、`presentation: "modal"` は下から出して下へ閉じる。
 * `presentation: "sheet"` は Material 3 の `ModalBottomSheet` で、`detents` の高さで止める）。
 *
 * ```kotlin
 * SduiConfiguration(actionHandler = MyHandler(), dataFetcher = fetcher) {
 *     SduiNavigationHost(root = "home", canOpen = { it in screens }) { entry, navigator ->
 *         // SduiView(document, env = …) で描く。env の route に entry.params を入れるとよい
 *         MyScreen(entry.route)
 *     }
 * }
 * ```
 *
 * - `navigate` の `route` が文字列で [canOpen] が `true` なら、ここで移る（積む・モーダル・`root` で入れ替え）。
 *   それ以外の `navigate` と、最初の画面での `back` は、外側の [SduiConfiguration] で渡したハンドラに回す（無ければ `actionNotHandled`）。
 *   画面が上限（[SduiNavigationStack.MAX_ENTRIES]）まで積んであれば、移らずに失敗にする。
 * - 画面ごとに上のバー（[topBar]。既定は [SduiTopAppBar]）を出し、中の `SduiView` の `navigation`（1.4 節）を描く。
 *   左上は、積んだ画面なら ←、モーダルの最初の画面なら ×、最初の画面なら無し。
 * - 履歴は回転・プロセスの作り直しの後も戻す（画面の `state` は `SduiView` が戻す）。戻る・閉じるで消えた画面の状態は捨てる。
 * - `navigate` の `onResult` を付けて開いた画面が `back` の `result` で値を返すと、開いた画面の中の `SduiView` が
 *   `onResult` を実行する（仕様 1.5 節）。下に払う・OS の戻る操作・×・`result` の無い `back` で閉じたときは実行しない。
 *   結果を待つことは、回転などで Activity を作り直しても続く。プロセスの作り直しの後は続かない（値を返しても `onResult` は走らない）。
 * - 画面の端（切り欠き・ナビゲーションバー・キーボード）は、アプリが空けていない分だけホストが空ける（`SduiView` を描く画面だけ。
 *   アプリが自分で描く画面は端まで置くので、余白はその画面が受け持つ）。
 *   シートは別のウィンドウなので、下と左右の余白はシートが付ける。
 * - [root]・[params] は最初の 1 回だけ読む（履歴を作り直すなら `key(...)` で包み直す）。
 * - [screen] の中で `actionHandler` を渡した [SduiConfiguration] を置くと、その中の `navigate`・`back` はここに届かない。
 * - [link] に URL を入れると（最初に出たときを含む）、[links]（骨格の `links`。仕様 18.2 節）で行き先を決め、JSON の `navigate` と
 *   同じく開く。終わったら [onLink] に URL と開けたかを渡す（当たる対応が無い・[canOpen] が断った・上限で移れなかったら `false`）。
 *   同じ値のままでは 2 回開かない（描き直し・ほかの引数の変化・回転などで保存から戻ったときも）。[link] を `null` に戻すと、次に
 *   同じ URL が来たら開く。アプリは [onLink] で [link] を `null` に戻す。最後に入れた値が勝ち、開く前に別の値・`null` に変わった
 *   URL は開かず、[onLink] も呼ばない。開いていない URL は保存しない。
 *
 * @param root 最初の画面の `route`。
 * @param params 最初の画面の `params`。
 * @param canOpen `navigate` の `route` をここで開くか。`false` ならアプリのハンドラに回す（外部のブラウザで開くなど）。[link] の
 *   行き先にも使う。
 * @param links URL から開く画面の表（`SduiDeepLinks.parse(…)` か、骨格の [io.github.flockstead.sdui.core.document.SduiAppDocument.links]）。
 * @param link 開く URL（OS から届いたディープリンク）。`null` なら何もしない。
 * @param onLink [link] を開き終えたとき（URL・開けたか）。
 * @param topBar 画面ごとの上のバー。
 * @param screen 履歴の 1 項目の画面。アプリのコードから移るときは [SduiNavigator] を使う。
 */
@Composable
public fun SduiNavigationHost(
    root: String,
    modifier: Modifier = Modifier,
    params: JsonValue = JsonValue.Null,
    canOpen: (route: String) -> Boolean = { true },
    links: SduiDeepLinks = SduiDeepLinks.EMPTY,
    link: String? = null,
    onLink: (url: String, opened: Boolean) -> Unit = { _, _ -> },
    topBar: SduiNavigationTopBar = { _, state, icon, onIcon -> SduiTopAppBar(state, navigationIcon = icon, onNavigationIcon = onIcon) },
    screen: @Composable (entry: SduiNavigationStack.Entry, navigator: SduiNavigator) -> Unit,
) {
    var stack by rememberSaveable(stateSaver = rememberKeptSaver(rememberNavigationKeeper(), STACK_SAVER)) { mutableStateOf(SduiNavigationStack(root, params)) }
    val navigator = remember { SduiNavigator({ stack }, { stack = it }) }
    val outer = currentSduiActionHandler()
    val latestOuter by rememberUpdatedState(outer)
    val latestCanOpen by rememberUpdatedState(canOpen)
    SduiLinkOpener(link) { url -> onLink(url, navigator.open(url, links, latestCanOpen)) }
    // いちばん上の画面（navigation.appearance。仕様 1.4 節）かテーマで見た目を固定したら、バー・背景・状態バーの文字を含めた
    // 画面全体をその見た目にする（仕様 15.3 節）。
    val screenAppearance = remember { SduiScreenAppearance() }
    val appearance = screenAppearance.fixed ?: currentSduiTheme()?.appearance
    SduiStatusBarAppearance(screenAppearance.fixed)
    SduiFixedAppearance(appearance) {
        FixedMaterialTheme(appearance) {
            CompositionLocalProvider(LocalSduiScreenAppearance provides screenAppearance) {
                NavigationHostContent({ stack }, navigator, modifier, topBar, screen, { latestCanOpen }, { latestOuter })
            }
        }
    }
}

/**
 * 1 本の履歴の画面。[SduiNavigationHost] と、タブごとの履歴（[SduiTabHost]）が使う。
 * [intercept] は `navigate` を履歴に当てる前に見るもの（タブの移動。`null` を返せば、いつもどおり履歴に当てる）。
 */
@Composable
internal fun NavigationHostContent(
    stackOf: () -> SduiNavigationStack,
    navigator: SduiNavigator,
    modifier: Modifier,
    topBar: SduiNavigationTopBar,
    screen: @Composable (entry: SduiNavigationStack.Entry, navigator: SduiNavigator) -> Unit,
    latestCanOpen: () -> (String) -> Boolean,
    latestOuter: () -> SduiActionHandler?,
    intercept: SduiNavigateIntercept? = null,
    showSheets: Boolean = true,
    /** 外れたとき、別の履歴に替わったのでもう戻らないか（タブの並びが変わった）。 */
    isReplaced: () -> Boolean = { false },
    /** 離れる前の確認を渡す（タブの押し直しが読む）。 */
    onGuard: (LeaveGuard) -> Unit = {},
) {
    val handler = remember { SduiNavigationHandler(navigator, latestCanOpen, latestOuter, from = null, intercept) }
    val outerCover = LocalSduiScreenCover.current
    val keeper = rememberNavigationKeeper()
    val coversKey = rememberSaveable { UUID.randomUUID().toString() }
    // 外れる前のホスト（Activity の作り直し・外側の画面の上に積んだ）が預かった画面を引き継ぐ。作り直しの間も出ているとみなすのは、
    // 履歴の画面の中に置いたホストなら、外側のホストの預かりも引き継がれるときだけ（アプリが作った外側の SduiScreenCover は、作り直すと別のものになる）。
    val keeps = keeper != null && (outerCover == null || outerCover === LocalKeptCover.current)
    val registry = LocalSaveableStateRegistry.current
    val covers = remember {
        val restored = registry?.consumeRestored("$coversKey host") as? String
        keeper?.keptCovers(coversKey)?.takeIf { it.outer === outerCover }
            ?: ScreenCovers(outerCover, keeps).also { restored?.let(it.guard::restore) }
    }
    covers.stackOf = stackOf
    SideEffect { onGuard(covers.guard) }
    covers.handlerOf = { id -> SduiNavigationHandler(navigator, latestCanOpen, latestOuter, from = id, intercept) }
    val activity = LocalContext.current.findActivity()
    val context = remember(stackOf, navigator, topBar, screen, intercept, showSheets) {
        LayerContext(stackOf, navigator, topBar, screen, showSheets, covers)
    }
    val entries = stackOf().entries
    SideEffect { covers.keep(entries) { keeper?.forgetCovers(it) } }
    // 選んでいないタブでは、覆われた画面も消えたことにする（コンポジションに無いので LocalSduiScreenVisibility が届かない）。
    // 描画の中で書く（この後に走る、ノードの外れる処理が読む）。描き直しの合図ではない、ただの印。
    val hidden = LocalSduiScreenVisibility.current == SduiScreenVisibility.HIDDEN
    covers.away = hidden
    DisposableEffect(covers, hidden) {
        if (hidden) covers.leave()
        onDispose { }
    }
    val lifecycle = ((activity as? LifecycleOwner) ?: LocalLifecycleOwner.current).lifecycle
    DisposableEffect(covers) {
        var saved = false
        val saving = registry?.registerProvider("$coversKey host") {
            saved = true
            covers.guard.save()
        }
        keeper?.adoptCovers(coversKey, covers)
        if (!covers.away) covers.follow(lifecycle)
        onDispose {
            // 回転などで作り直すだけなら、覆われた画面はまだ出ている（iOS は作り直さない。仕様 1.1 節）。選んでいないタブでも、
            // 外れている画面を後で捨てられるように引き継ぐ。
            if (keeps && activity?.isChangingConfigurations == true) {
                // 作り直しと同時に閉じた画面は、ここで捨てる（開いていないタブは、開くまで見直さない）。
                covers.keep(stackOf().entries) { keeper.forgetCovers(it) }
                keeper.keepCovers(coversKey, covers)
            } else {
                covers.leave()
            }
            // 保存されずに外れた（アプリが `if` で消したなど）ら、もう戻らない。画面を全部閉じたことにして、列を止める。
            // 保存されたかは、外れる処理がすべて終わってから分かるので、次の順番で見る。
            val replaced = isReplaced()
            MAIN.post {
                saving?.unregister()
                if (!replaced && (saved || saving == null)) return@post
                covers.keep(emptyList()) { keeper?.forgetCovers(it) }
                keeper?.dropCovers(coversKey, covers)
            }
        }
    }
    SduiConfiguration(actionHandler = handler) {
        NavigationLayer(stackOf().sheetLayers, modifier, context)
        if (showSheets) LeaveConfirmation(covers.guard) { navigator.close(it) }
    }
}

private val MAIN by lazy { Handler(Looper.getMainLooper()) }

/** ログの名前。 */
internal const val LOG_TAG = "SduiNative"
