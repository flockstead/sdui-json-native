package io.github.flockstead.sdui.compose.navigation

import androidx.compose.foundation.background
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.isImeVisible
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.SheetState
import androidx.compose.material3.SheetValue
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.navigation3.ui.NavDisplay
import io.github.flockstead.sdui.compose.SduiFixedAppearance
import io.github.flockstead.sdui.core.document.SduiNavigationStack
import io.github.flockstead.sdui.core.document.SduiSheet
import io.github.flockstead.sdui.core.style.SduiAppearance
import kotlinx.coroutines.launch

/**
 * シートの層（[layers] はシートごとの並びで、最初の並びの先頭がシートの始まり。`null` ならシートは無い）。
 * Material 3 の `ModalBottomSheet` で出す。
 *
 * - 高さ: `medium` と `large` なら半分で開き、引き上げると全体。`large` だけなら全体。`medium` だけなら半分の高さのシート。
 * - 下に払う・外を押す・OS の戻る操作は、シートを中で積んだ画面ごと閉じる（iOS のシートを下に払ったときと同じ）。
 * - 履歴からシートが消えたら（`back`・× など）、閉じるアニメーションの間は最後の並びを描き続ける。
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun SheetLayer(layers: List<List<SduiNavigationStack.Entry>>?, context: LayerContext) {
    var closing by remember { mutableStateOf<List<List<SduiNavigationStack.Entry>>?>(null) }
    if (layers != null) SideEffect { closing = layers }
    val shown = layers ?: closing
    if (shown != null) {
        val start = shown.first().first()
        val sheet = start.sheet ?: SduiSheet.STANDARD
        // 止まれる高さも鍵に入れる。アプリが終わった後は、閉じている途中だったシートの id が次のシートに使われることがあり、半分で
        // 止まれないシートが「半分」の覚えを読むと、Material 3 が例外を投げる（enum のハッシュはアプリの起動ごとに違うので、文字にする）。
        key(start.id, sheet.detents.joinToString { it.rawValue }) {
            val halfOnly = sheet.detents == listOf(SduiSheet.Detent.MEDIUM)
            // 半分で止まれるのは medium と large の両方があるときだけ（medium だけのシートは、半分の高さを広げきった形で出す）。
            // 関数は同じものを渡し続ける（替わると、Material 3 がシートの状態を作り直し、出ているシートが出直す）。
            val guard = context.covers.guard
            // 開くボタンをすばやく 2 回押したとき、2 回目がシートの外に当たっても閉じない。
            val ready = rememberPastDoubleTap(start.id)
            val confirmValueChange = remember(guard, start.id) {
                { value: SheetValue ->
                    val open = context.stackOf().entries.any { it.id == start.id }
                    value != SheetValue.Hidden || !open || (ready.value && !guard.asks(start.id))
                }
            }
            val state = rememberModalBottomSheetState(
                skipPartiallyExpanded = sheet.detents != SduiSheet.STANDARD.detents,
                // 確認の要る画面があれば、払っても・外を押しても閉じずに確かめる。もう履歴から消えていれば、確かめずに閉じる動きをする。
                confirmValueChange = confirmValueChange,
            )
            if (layers == null) {
                LaunchedEffect(Unit) {
                    // 閉じるアニメーションの途中でシートを掴まれて止まっても、消えた画面を描き続けない。
                    try {
                        state.hide()
                    } finally {
                        closing = null
                    }
                }
            }
            if (context.showSheets) SheetWindow(start, shown, halfOnly, state, context) { closing = null }
        }
    }
}

/** シートのウィンドウ（[SheetLayer] の中身）。[onDismissed] は利用者が閉じたとき。 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun SheetWindow(
    start: SduiNavigationStack.Entry,
    shown: List<List<SduiNavigationStack.Entry>>,
    halfOnly: Boolean,
    state: SheetState,
    context: LayerContext,
    onDismissed: () -> Unit,
) {
    // シートの窓の中の Compose は端末の構成（uiMode）に戻るので、開いた所の見た目（ライト・ダークの固定）を読んでおき、中で掛け直す。
    val appearance = if (isSystemInDarkTheme()) SduiAppearance.DARK else SduiAppearance.LIGHT
    val ground = topAppBarContainer(Color.Unspecified, LocalSduiAppBarBackground.current, MaterialTheme.colorScheme.background)
    ModalBottomSheet(
        onDismissRequest = {
            // OS の戻る操作は、閉じるのを止めてもここに来る。
            if (!context.covers.guard.asks(start.id)) {
                context.navigator.close(start.id)
                onDismissed()
            }
        },
        // 広げきってもシートの上端を状態バーの下で止める（取っ手・中身を状態バーに重ねない）。
        // 余白はシートの面の外側（色の無い所）に付くので、シートの面は状態バーの下から始まる。
        modifier = Modifier.windowInsetsPadding(WindowInsets.statusBars.only(WindowInsetsSides.Top)),
        sheetState = state,
        // シートの面（取っ手の帯と、下の余白）は、中の画面のバーと同じ色にする（骨格の navigationBar の背景、無ければテーマの背景。
        // テーマの背景のままだと、骨格で白いバーを書いたアプリで、取っ手の帯だけ色が違って 2 段に見える）。
        containerColor = ground,
        // 中の画面のバーに、状態バーの分の余白を付けない（シートは上の余白で状態バーに届かない）。
        contentWindowInsets = { WindowInsets.safeDrawing.only(WindowInsetsSides.Bottom + WindowInsetsSides.Horizontal) },
    ) {
        LeaveSheetBackHandler(start.id, context.covers.guard)
        ExpandForKeyboard(state)
        SduiFixedAppearance(appearance) {
            Box(
                Modifier
                    .fillMaxWidth()
                    .fillMaxHeight(if (halfOnly) HALF else 1f)
                    .consumeWindowInsets(WindowInsets.statusBars),
            ) {
                // OS の戻る操作はシートだけが受け取り、シートを中の画面ごと閉じる（中の NavDisplay には渡さない。
                // ホストによって、シートの中で 1 枚だけ戻ったり、シートごと閉じたりしないように）。
                TabBackScope(enabled = false) {
                    // シートの中の画面は、シートの中だけを自分の見た目にする（状態バー・下の画面は変えない）。
                    CompositionLocalProvider(LocalSduiScreenAppearance provides null, LocalSheetGround provides ground) {
                        NavigationLayer(shown, Modifier.fillMaxSize(), context)
                    }
                }
            }
        }
    }
}

/**
 * 半分で止まっているシートは、キーボードが出たら広げきる。半分のままだと、中身の下の方がキーボードの裏に出たままになり、
 * 押したときに見えていた入力欄が隠れる（iOS は OS が入力欄を見える所まで上げる）。キーボードを閉じても半分には戻さない
 * （中身のスクロールで閉じることがあり、読んでいる途中で縮めないように）。
 */
@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
private fun ExpandForKeyboard(state: SheetState) {
    val typing = WindowInsets.isImeVisible
    val scope = rememberCoroutineScope()
    LaunchedEffect(typing) {
        // キーボードがすぐ消えても、途中の高さで止めない。
        if (typing && state.targetValue == SheetValue.PartiallyExpanded) scope.launch { state.expand() }
    }
}

/** シートの中の画面に敷く地の色（シートの面の色）。シートの外では [Color.Unspecified]（テーマの背景を敷く）。 */
internal val LocalSheetGround = compositionLocalOf { Color.Unspecified }

/** `medium` だけのシートの高さ（シートの出せる高さに対する割合）。 */
private const val HALF = 0.5f
