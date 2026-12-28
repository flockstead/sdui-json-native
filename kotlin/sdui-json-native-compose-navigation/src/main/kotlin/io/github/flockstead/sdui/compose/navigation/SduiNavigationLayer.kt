package io.github.flockstead.sdui.compose.navigation

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.State
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshots.Snapshot
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.takeOrElse
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.changedToDown
import androidx.compose.ui.input.pointer.pointerInput
import androidx.lifecycle.Lifecycle
import androidx.navigation3.runtime.NavEntry
import androidx.navigation3.ui.NavDisplay
import io.github.flockstead.sdui.compose.LocalSduiNavigationBarState
import io.github.flockstead.sdui.compose.LocalSduiNavigationResults
import io.github.flockstead.sdui.compose.LocalSduiScreenCover
import io.github.flockstead.sdui.compose.LocalSduiScreenVisibility
import io.github.flockstead.sdui.compose.SduiConfiguration
import io.github.flockstead.sdui.compose.SduiNavigationResults
import io.github.flockstead.sdui.compose.SduiScreenCover
import io.github.flockstead.sdui.compose.SduiScreenVisibility
import io.github.flockstead.sdui.compose.rememberSduiNavigationBarState
import io.github.flockstead.sdui.core.action.SduiActionHandler
import io.github.flockstead.sdui.core.action.SduiActionResult
import io.github.flockstead.sdui.core.document.SduiNavigationStack
import io.github.flockstead.sdui.core.document.SduiPresentation

/** 外側のホストの画面の [SduiScreenCover] のうち、Activity の作り直しをまたいで同じものが引き継がれるもの。 */
internal val LocalKeptCover = staticCompositionLocalOf<SduiScreenCover?> { null }

/** [NavigationLayer] に渡す、履歴全体で同じもの。 */
internal class LayerContext(
    val stackOf: () -> SduiNavigationStack,
    val navigator: SduiNavigator,
    val topBar: SduiNavigationTopBar,
    val screen: @Composable (entry: SduiNavigationStack.Entry, navigator: SduiNavigator) -> Unit,
    /** シートを出すか（選んでいないタブでは出さない）。 */
    val showSheets: Boolean,
    val covers: ScreenCovers,
)

/**
 * 画面ごとの [SduiScreenCover]。すぐ上がモーダルの間は、下の画面を消えたことにしない（iOS は描いたまま。仕様 1.1 節）。
 * シートの下の画面は描いたままなので、ノードが外れたら本当に消えている（覆われているとみなさない）。
 * ホストごと外れたら、覆われた画面も消えたことにする。Activity を作り直すだけのときは [SduiNavigationKeeper] に預けて引き継ぐ。
 */
internal class ScreenCovers(
    val outer: SduiScreenCover?,
    /** Activity の作り直しをまたいで引き継ぐか。 */
    val kept: Boolean = true,
) {
    /** 今の履歴（描くたびに、今のホストのものに替える）。 */
    var stackOf: (() -> SduiNavigationStack)? = null

    /** 履歴の 1 項目から送ったアクションを受けるもの（描くたびに、今のホストのものに替える）。 */
    var handlerOf: ((Long) -> SduiActionHandler)? = null

    private val covers = HashMap<Long, SduiScreenCover>()

    /** 離れる前の確認。 */
    val guard = LeaveGuard { stackOf?.invoke() }

    /** ホストごと外れた・選んでいないタブで見えていない（覆われているだけとはみなさない）。 */
    var away = false

    fun of(id: Long): SduiScreenCover = covers.getOrPut(id) {
        SduiScreenCover(outer) {
            if (away) return@SduiScreenCover false
            val entries = Snapshot.withoutReadObservation { stackOf?.invoke() }?.entries.orEmpty()
            val at = entries.indexOfFirst { it.id == id }
            at >= 0 && entries.getOrNull(at + 1)?.presentation is SduiPresentation.Modal
        }
    }

    /**
     * 履歴から消えた画面を片づける（覆われて外れたままの画面の `onDisappear` を走らせる）。モーダルを閉じてすぐ `push` した画面の
     * 下は、出直さないまま隠れるので、ここで消えたことにする（残すと、戻ったときに `onAppear` が走らない）。
     */
    fun keep(entries: List<SduiNavigationStack.Entry>, onClosed: (SduiScreenCover) -> Unit) {
        guard.keep(entries.map { it.id }.toSet())
        for (id in covers.keys - entries.map { it.id }.toSet()) {
            val cover = covers.remove(id) ?: continue
            cover.close()
            onClosed(cover)
        }
        entries.zipWithNext { below, above ->
            if (above.presentation is SduiPresentation.Push && below.id !in drawn) covers[below.id]?.leave()
        }
    }

    /** 今コンポジションにある画面。 */
    val drawn = HashSet<Long>()

    val all: Collection<SduiScreenCover> get() = covers.values

    /** 作り直した Activity のホストが引き継いだ。覆われたままの画面に、新しい Activity の前面・裏を見させる。 */
    fun follow(lifecycle: Lifecycle) = covers.values.forEach { it.follow(lifecycle) }

    /** ホストごと外れた・見えなくなった。預かった画面を消えたことにする（`state` は残る）。 */
    fun leave() {
        away = true
        covers.values.forEach { it.leave() }
    }
}

/**
 * シートごとの並び（[SduiNavigationStack.sheetLayers]。最初の並びが [layers] の先頭）の画面。先頭の並びを `NavDisplay` で描き、
 * 残りがあれば、その先頭（シートの始まり）から上を `ModalBottomSheet` の中に描く（シートの中で積んだ画面・開いたモーダルは、
 * そのシートの中に出す。次のシートは上に重ねる）。
 */
@Composable
internal fun NavigationLayer(layers: List<List<SduiNavigationStack.Entry>>, modifier: Modifier, context: LayerContext) {
    val base = layers.first()
    val navigator = context.navigator
    // 前の履歴からの動きを、NavDisplay が動きを決める前（この関数の中）に覚える。積む・戻るのどちらでも、動かす画面
    // （コアの movingEntry。まとめて閉じたら、閉じた画面のうちいちばん下）の移り方で動かす（iOS と同じ）。
    val motion = remember { NavigationMotion(context.stackOf()) }
    motion.update(context.stackOf())
    NavDisplay(
        backStack = base,
        modifier = modifier,
        // OS の戻る操作は、いちばん上の画面を閉じる（シートは戻る操作を自分で受け取るので、ふつうはこの並びの上にシートは無い）。
        // 戻るジェスチャーの途中で確認が要るようになったら、LeaveBackHandler でなくここに届くので、ここでも確かめる。
        onBack = {
            val top = layers.last().last().id
            if (!context.covers.guard.asks(top)) navigator.close(top)
        },
        entryProvider = { entry ->
            NavEntry(entry, contentKey = CONTENT_KEY_PREFIX + entry.id, metadata = motion.metadata(entry)) {
                EntryContent(entry, context)
            }
        },
    )
    SheetLayer(layers.drop(1).takeIf { it.isNotEmpty() }, context)
}

/** 履歴の 1 項目の画面（上のバーと中身）。 */
@Composable
private fun EntryContent(entry: SduiNavigationStack.Entry, context: LayerContext) {
    val navigator = context.navigator
    // 左上のボタンは、画面が履歴にある間は変わらない（下の画面は変わらない）ので、初めに決める
    // （閉じるアニメーションの間に、履歴から消えた画面の ← が消えないように。履歴の変化で描き直さないように）。
    val icon = remember(entry.id) {
        val now = Snapshot.withoutReadObservation { context.stackOf() }
        when (now.leading(now.entries.indexOfFirst { it.id == entry.id })) {
            SduiNavigationStack.Leading.BACK -> SduiNavigationIcon.BACK
            SduiNavigationStack.Leading.CLOSE -> SduiNavigationIcon.CLOSE
            SduiNavigationStack.Leading.NONE -> SduiNavigationIcon.NONE
        }
    }
    val barState = rememberSduiNavigationBarState()
    val guard = context.covers.guard
    val confirm = barState.bar?.confirmLeave
    // 画面を読み込んでいる間（中身がまだ無い）は、保存から戻した確認を消さない。
    val loaded = barState.contentId != null
    SideEffect { if (loaded) guard.update(entry.id, confirm) }
    // いつも中身より先に登録する（画面の中の戻る操作（アプリの BackHandler・入れ子のホスト）を、書いた後に追い越さないように）。
    LeaveBackHandler(entry.id, guard) { context.stackOf().entries.last().id == entry.id }
    // この画面の back と ←・× は、この画面から上を閉じる（閉じるアニメーションの間に押しても、下の画面は閉じない）。
    val covers = context.covers
    val entryHandler = remember(entry.id, covers) {
        // 今のホストのもので動かす（作り直しの間も覆われている画面の列が、前の Activity のハンドラ・履歴に送らないように）。
        SduiActionHandler { action -> covers.handlerOf?.invoke(entry.id)?.handle(action) ?: SduiActionResult.NotHandled }
    }
    // この画面が開いた画面から返った結果は、中の SduiView が受け取る（仕様 1.5 節）。
    val results = remember(entry.id) {
        object : SduiNavigationResults {
            override val hasPending: Boolean get() = context.stackOf().pendingResult?.entryId == entry.id

            override fun take(): SduiNavigationStack.ResultDelivery? = navigator.takeResult(entry.id)
        }
    }
    val cover = remember(entry.id) { context.covers.of(entry.id) }
    DisposableEffect(covers, entry.id) {
        covers.drawn += entry.id
        onDispose { covers.drawn -= entry.id }
    }
    // 画面の navigation.appearance（仕様 1.4 節）。下の層のいちばん上の画面なら、ホストに伝える（ホストがバー・タブのバー・
    // 状態バーを含めた全体をその見た目にする。シートの中・選んでいないタブでは伝えない。画面の中身は SduiView が自分で固定する）。
    val sink = LocalSduiScreenAppearance.current
    if (sink != null) {
        val top = context.stackOf().sheetLayers.first().lastOrNull()?.id == entry.id
        val appearance = barState.bar?.appearance
        if (top) SideEffect { sink.value = appearance }
    }
    // 不透明な背景を敷く（遷移の途中で下の画面が透けないように）。シートの中はシートの面と同じ色（中の画面の JSON を
    // 取得している間も、取っ手・バーとの間に継ぎ目を出さない）。
    BarAndContent(
        barState,
        Modifier.fillMaxSize().ignoringDoubleTap(entry.id, context).background(LocalSheetGround.current.takeOrElse { MaterialTheme.colorScheme.background }),
        bar = { context.topBar(entry, barState, icon) { if (!guard.asks(entry.id)) navigator.close(entry.id) } },
    ) {
        SduiConfiguration(actionHandler = entryHandler) {
            CompositionLocalProvider(LocalSduiNavigationBarState provides barState, LocalSduiNavigationResults provides results, LocalSduiScreenCover provides cover, LocalKeptCover provides cover.takeIf { covers.kept }) {
                EntryVisibility(entry.id, context) { context.screen(entry, navigator) }
            }
        }
    }
}

/**
 * 画面が移り始めてから [DOUBLE_TAP_NANOS] の間と、移っていく画面は、押しても受けない。すばやく 2 回押したときに、同じ画面を 2 枚
 * 開いたり、× の下から出てきた画面の ← まで押したりしない。スクロールは動く。
 */
@Composable
private fun Modifier.ignoringDoubleTap(id: Long, context: LayerContext): Modifier {
    val ready by rememberPastDoubleTap(context.stackOf().entries.last().id == id)
    return pointerInput(id, context) {
        awaitPointerEventScope {
            while (true) {
                val event = awaitPointerEvent(PointerEventPass.Initial)
                // ready が変わるのは次の描画なので、履歴も見る。
                if (!ready || context.stackOf().entries.last().id != id) event.changes.forEach { if (it.changedToDown()) it.consume() }
            }
        }
    }
}

/** [key] が変わってから [DOUBLE_TAP_NANOS] が過ぎたか。 */
@Composable
internal fun rememberPastDoubleTap(key: Any): State<Boolean> {
    val past = remember { mutableStateOf(false) }
    LaunchedEffect(key) {
        past.value = false
        val start = withFrameNanos { it }
        while (withFrameNanos { it } - start < DOUBLE_TAP_NANOS) Unit
        past.value = true
    }
    return past
}

private const val DOUBLE_TAP_NANOS = 300_000_000L

/** 上にシートが乗っている画面に、それを伝える（後ろに見えているので動かし続け、動画だけを止める）。 */
@Composable
private fun EntryVisibility(id: Long, context: LayerContext, content: @Composable () -> Unit) {
    val outer = LocalSduiScreenVisibility.current
    val overlaid by remember(id, context) {
        derivedStateOf {
            val entries = context.stackOf().entries
            val at = entries.indexOfFirst { it.id == id }
            at >= 0 && entries.drop(at + 1).any { it.modal }
        }
    }
    val visibility = if (overlaid && outer == SduiScreenVisibility.SHOWN) SduiScreenVisibility.OVERLAID else outer
    CompositionLocalProvider(LocalSduiScreenVisibility provides visibility, content = content)
}

/** 履歴の項目の状態の鍵の頭（アプリの鍵とぶつけない）。 */
private const val CONTENT_KEY_PREFIX = "io.github.flockstead.sdui.navigation:"
