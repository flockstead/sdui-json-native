package io.github.flockstead.sdui.compose.navigation

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.text.input.InputTransformation
import androidx.compose.foundation.text.input.TextFieldBuffer
import androidx.compose.foundation.text.input.TextFieldState
import androidx.compose.foundation.text.input.clearText
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.SearchBarDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.unit.dp
import io.github.flockstead.sdui.compose.SduiNavigationBarState
import io.github.flockstead.sdui.core.component.SduiComponent
import io.github.flockstead.sdui.core.document.SduiNavigationBar
import java.util.UUID

/** 欄の文字を [text] に置き換える。カーソルは、`textField` と同じく前と同じ文字の間に残す（コアの `TextField.caret`。仕様 13.1 節）。 */
private fun TextFieldBuffer.rewrite(text: String) {
    val caret = SduiComponent.TextField.caret(selection.end, toString(), text)
    replace(0, length, text)
    placeCursorBeforeCharAt(caret)
}

/**
 * バーの検索欄（仕様 1.4 節の `search`）。Material 3 の検索欄（`SearchBarDefaults.InputField` を、たたんだ `SearchBar` と同じ
 * 形・色の面に置く）を、タイトルの行の下にいつも出す（iOS の `navigationBarDrawer(displayMode: .always)` に当たる）。
 *
 * - 打った文字は [SduiNavigationBarState.searchInput] で `bind` に書く（`onChange`）。欄は自分の表示を持ち、`bind` の値が外から
 *   変わったときだけ合わせる（打っている途中の変換を壊さない）。
 * - 欄を選んでいる間は、頭のアイコンが ←（打ち消し）になる。押すと欄を空にして選択とキーボードを外し、`onCancel`
 *   （[SduiNavigationBarState.searchCancel]。iOS のキャンセルと同じ）。
 * - 欄を選んでいて文字がある間は、末尾に ×（消す）を出す。押すと欄を空にする（`onChange`。選択はそのまま。iOS の欄の × と同じ）。
 * - 確定キー（検索）は `onSubmit`（[SduiNavigationBarState.searchSubmit]）。キーボードは下げ、選択は残す（← で打ち消せる。iOS と同じ）。
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun SduiTopAppBarSearch(
    state: SduiNavigationBarState,
    search: SduiNavigationBar.Search,
    background: Color,
) {
    // 作り直し（端末の回転など）の前に使っていた欄なら、選択と打ち消しのボタンを引き継いで選び直す（iOS は回転で欄を作り直さない）。
    val memory = rememberSearchFieldMemory()
    val before = remember { memory.take() }
    val field = remember {
        val text = state.searchText() ?: search.text
        TextFieldState(text, before?.selection ?: TextRange(text.length))
    }
    // bind の値が外から変わったら（ほかのアクションが空にしたなど）表示を合わせる。比べるのは Store の今の値（評価し直した
    // search.text は描き直しの後に届くので、その間に打った文字を戻さない）。
    // `onChange` が打つ前と同じ値に書き戻すと search.text は変わらないので、欄の文字が変わるたびにも合わせる。
    // 取り消し（Ctrl+Z）の文字は、描き直しより先に走る下の snapshotFlow が書いているので、ここでは戻らない（`SduiBarSearchTest` が見る）。
    LaunchedEffect(search.text, field.text.toString()) {
        val now = state.searchText() ?: search.text
        if (now != field.text.toString()) field.edit { rewrite(now) }
    }
    // 欄の取り消し・やり直し（物理キーボードの Ctrl+Z）は inputTransformation を通らないので、欄の文字の変化も見て書く。
    // told は、もう画面に渡した文字（書けない bind で、同じ入力を 2 回渡さない）。
    val told = remember { arrayOf(field.text.toString()) }
    LaunchedEffect(state, field) {
        snapshotFlow { field.text.toString() }.collect { text ->
            if (text == told[0] || text == (state.searchText() ?: text)) return@collect
            told[0] = text
            state.searchInput(text)
            val now = state.searchText() ?: text
            if (now != text) field.edit { rewrite(now) }
        }
    }
    var active by remember { mutableStateOf(before != null) }
    val refocus = remember { FocusRequester() }
    LaunchedEffect(Unit) { if (before?.focused == true) refocus.requestFocus() }
    // 描いたときの選択を覚える（作り直しで選択が外れると、欄は選択をたたむ）。
    val selection = field.selection
    SideEffect { memory.save = { focused -> if (active) SearchFieldMemory.Kept(selection, focused) else null } }
    val focus = LocalFocusManager.current
    val keyboard = LocalSoftwareKeyboardController.current
    val cancel = {
        field.clearText()
        active = false
        focus.clearFocus()
        keyboard?.hide()
        state.searchCancel()
    }
    // 横向きの切り欠き・ナビゲーションバーの分を空ける（背景は端まで塗る。タイトルの行は Material のバーが空ける）。
    val sides = WindowInsets.safeDrawing.only(WindowInsetsSides.Horizontal)
    Box(Modifier.fillMaxWidth().background(background).windowInsetsPadding(sides).padding(start = 16.dp, end = 16.dp, bottom = 8.dp)) {
        Surface(
            shape = SearchBarDefaults.inputFieldShape,
            color = SearchBarDefaults.colors().containerColor,
            tonalElevation = SearchBarDefaults.TonalElevation,
        ) {
            SearchBarDefaults.InputField(
                state = field,
                inputTransformation = remember(state) {
                    InputTransformation {
                        val typed = asCharSequence().toString()
                        // 選択だけの変化では書かない。
                        if (typed != originalText.toString()) {
                            told[0] = typed
                            state.searchInput(typed)
                            // onChange がその場で書き戻した（前後の空白を除いたなど）なら、その値に合わせる。
                            val now = state.searchText() ?: typed
                            if (now != typed) rewrite(now)
                        }
                    }
                },
                onSearch = {
                    keyboard?.hide()
                    state.searchSubmit()
                },
                expanded = active,
                onExpandedChange = { active = it },
                modifier = Modifier.fillMaxWidth().focusRequester(refocus).onFocusChanged { memory.focusChanged(it.isFocused) },
                placeholder = if (search.placeholder.isEmpty()) null else ({ Text(search.placeholder, maxLines = 1) }),
                leadingIcon = {
                    if (active) {
                        IconButton(onClick = cancel) {
                            Icon(painterResource(R.drawable.sdui_ic_arrow_back), contentDescription = stringResource(R.string.sdui_search_cancel))
                        }
                    } else {
                        Icon(painterResource(R.drawable.sdui_ic_search), contentDescription = null)
                    }
                },
                // × は欄を選んでいる間だけ（iOS の欄と同じ）。
                trailingIcon = if (!active || field.text.isEmpty()) {
                    null
                } else {
                    {
                        IconButton(onClick = {
                            field.clearText()
                            state.searchInput("")
                        }) {
                            Icon(painterResource(R.drawable.sdui_ic_close), contentDescription = stringResource(R.string.sdui_search_clear))
                        }
                    }
                },
            )
        }
    }
}

/** Activity を作り直す間だけ、使っている検索欄の様子を [keeper] に預ける。別の画面へ行って戻ったときは覚えていない。 */
internal class SearchFieldMemory(private val key: String, private val keeper: SduiNavigationKeeper?) {
    /** 使っていた欄。[focused] は、選ばれて（キーボードが出て）いたか。 */
    class Kept(val selection: TextRange, val focused: Boolean)

    var save: (focused: Boolean) -> Kept? = { null }
    var recreating: () -> Boolean = { false }
    private var focused = false

    fun take(): Kept? = keeper?.takeSearchField(key)

    /** 作り直しで外れるのは、欄を離れたのではない。 */
    fun focusChanged(now: Boolean) {
        if (now || !recreating()) focused = now
    }

    fun keep() {
        if (recreating()) save(focused)?.let { keeper?.keepSearchField(key, it) }
    }
}

@Composable
private fun rememberSearchFieldMemory(): SearchFieldMemory {
    val key = rememberSaveable { UUID.randomUUID().toString() }
    val keeper = rememberNavigationKeeper()
    val activity = LocalContext.current.findActivity()
    val memory = remember(key, keeper) { SearchFieldMemory(key, keeper) }
    memory.recreating = { activity?.isChangingConfigurations == true }
    DisposableEffect(memory) { onDispose { memory.keep() } }
    return memory
}
