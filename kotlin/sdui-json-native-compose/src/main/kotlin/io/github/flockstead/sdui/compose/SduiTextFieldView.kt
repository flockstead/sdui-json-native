package io.github.flockstead.sdui.compose

import android.text.InputType
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.text.BasicText
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.ExperimentalComposeUiApi
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.platform.InterceptPlatformTextInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.PlatformTextInputMethodRequest
import androidx.compose.ui.semantics.contentType
import androidx.compose.ui.semantics.password
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.text.input.VisualTransformation
import io.github.flockstead.sdui.core.JsonPath
import io.github.flockstead.sdui.core.action.SduiChainActivity
import io.github.flockstead.sdui.core.component.SduiComponent
import io.github.flockstead.sdui.core.component.autocorrects
import io.github.flockstead.sdui.core.component.capitalization

private const val PLACEHOLDER_ALPHA = 0.4f

/**
 * `textField`（仕様 13.1 節）。受け付けるかはコアの `TextField.accept` が決め、レンダラは Store に書いて `onChange` を実行する。
 *
 * 欄は自分の表示（[TextFieldValue]）を持つ。変換中（IME の未確定の文字がある間）も受け付けた入力は書き、受け付けない入力でも
 * 表示は戻さない。確定したら確かめ直し、受け付けない入力は表示を今の値に戻す。
 *
 * 変換中に値が変わったときは、ほかのアクション（送信のボタンの `setState` など）が書いたものなら表示を合わせて変換を終え、
 * その欄の入力・`onChange` が書いたものなら打っている文字を残す（[origin]。`TextField.syncsDisplay`）。
 *
 * @param name 読み上げる欄の名前（`accessibilityLabel`。無ければ placeholder を読む）。
 * @param current 今の表示（`bind` の値から `TextField.text` で作ったもの）。外から変わったら表示を合わせる。
 * @param latest 入力を確かめるときの今の値。描き直しを待たずに Store から読み直す。
 * @param origin 書いたのがこの欄の入力の流れかを見分けるもの。
 * @param blur フォーカスが外れたときに `onBlur` を実行する（仕様 13.1 節。確定キーで外れたときは [submit] の後）。
 */
@Composable
internal fun SduiTextFieldView(
    name: String?,
    field: SduiComponent.TextField,
    current: String,
    latest: () -> String,
    textStyle: TextStyle,
    modifier: Modifier,
    focus: SduiFocusSlot,
    commit: (String) -> Unit,
    submit: () -> Unit,
    origin: SduiInputOrigin,
    blur: () -> Unit = {},
    keepsKeyboard: Boolean = false,
) {
    val focusManager = LocalFocusManager.current
    // 確定キーは onSubmit を実行してキーボードを下げる。onSubmit に focus があれば、下げずに次の欄へ移す（仕様 13.1 節・9 節）。
    // KeyboardActions に onDone などを渡すと Compose の既定（キーボードを下げる）は走らないので、ここで外す。
    val confirm: () -> Unit = {
        submit()
        if (!keepsKeyboard) focusManager.clearFocus()
    }
    // 作り直し（端末の回転など）の前に選んでいた欄なら、文字の選択を引き継いで選び直す（iOS は回転で欄を作り直さない）。
    val memory = rememberSduiRecreationMemory()
    val before = remember { memory.take() }
    val refocus = remember { FocusRequester() }
    LaunchedEffect(Unit) { if (before != null) refocus.requestFocus() }
    val activity = LocalContext.current.findActivity()
    var shown by remember {
        val selection = if (before?.size == 2) TextRange(before[0], before[1]) else TextRange(current.length)
        mutableStateOf(TextFieldValue(current, selection))
    }
    // 前にフォーカスがあったか。描画では読まないので、ふつうの入れ物に置く（外れたときだけ blur を実行する）。
    val hadFocus = remember { BooleanArray(1) }
    SideEffect { memory.save = { if (hadFocus[0]) intArrayOf(shown.selection.start, shown.selection.end) else null } }
    val latestBlur by rememberUpdatedState(blur)
    // 最後に入力を書く直前の位置（その後にほかの列が書いたかを見る）。描画では読まないので、ふつうの入れ物に置く。
    val mark = remember { longArrayOf(origin.activity.mark) }
    // 入力を書いた回数。`onChange` が打つ前と同じ値に書き戻す（数字だけ残すなど）と [current] は変わらないので、書くたびにも合わせる。
    var writes by remember { mutableIntStateOf(0) }
    LaunchedEffect(current, writes) {
        // 描き直しの後に走るので、その間に打たれた文字を戻さないよう、Store から読み直した値と比べる。
        val now = latest()
        val composing = shown.composition != null
        val outside = composing && origin.outside(mark[0])
        if (SduiComponent.TextField.syncsDisplay(shown.text, now, composing, outside)) {
            // 変換中の文字ごと置き換える（composition の無い値にすると、IME は変換を終える）。
            shown = shown.replaced(now)
        }
    }
    val color = textStyle.color
    // 自動修正を切った欄は、候補の帯と打った語の下線も出さない（`autoCorrectEnabled` だけでは IME が候補を出す。仕様 13.1 節）。
    SduiNoSuggestions(enabled = !field.autocorrects) {
        SduiFieldScrollMemory(multiline = field.isMultiline) {
            BasicTextField(
                value = shown,
                onValueChange = { input ->
                    // 作り直しでフォーカスが外れると、欄は選択をたたんで知らせる。覚える選択を変えない。
                    if (activity?.isChangingConfigurations == true && input.text == shown.text) return@BasicTextField
                    // submitLabel のある複数行の欄で、確定キーが改行 1 文字として来たら（行動ボタンを出さないキーボード）、入れずに確定にする（iOS と同じ）。
                    if (!field.returnInsertsNewline && field.isMultiline && input.composition == null && isReturnKey(shown, input)) {
                        confirm()
                        return@BasicTextField
                    }
                    // ほかの列が書いた後、表示を合わせる前に、文字の変わらない通知（選択・変換の範囲だけ）が来たら、前の文字を書き戻さずに合わせる
                    // （書き戻すと、送信のボタンで空にしたのが消える）。
                    if (input.text == shown.text && origin.outside(mark[0])) {
                        val now = latest()
                        if (now != shown.text) {
                            shown = input.replaced(now)
                            return@BasicTextField
                        }
                    }
                    mark[0] = origin.activity.mark
                    val revert = acceptInput(input.text, field, latest(), composing = input.composition != null) { text ->
                        writes++
                        commit(text)
                    }
                    shown = if (revert == null) input else input.replaced(revert)
                },
                modifier = modifier
                    .fillMaxWidth()
                    .sduiFocusTarget(focus, enabled = !field.disabled && field.bind != null)
                    .focusRequester(refocus)
                    .onFocusChanged { state ->
                        // 作り直しで外れるのは、欄を離れたのではない（onBlur は実行せず、選んでいたことも覚えておく）。
                        if (state.isFocused || activity?.isChangingConfigurations != true) {
                            if (hadFocus[0] && !state.isFocused) latestBlur()
                            hadFocus[0] = state.isFocused
                        }
                    }
                    .sduiKeyboardField()
                    // Compose の欄は、途中で `secure` が付いても「パスワードの欄」の印を付け直さない（作ったときに決めたまま）ので、ここで付ける。
                    // 外れたときに印を消す手段は無く、伏せるのをやめた欄は、読み上げではパスワードの欄のまま。
                    .semantics { if (field.secure) password() }
                    .then(field.contentType?.let { type -> Modifier.semantics { contentType = type.autofill } } ?: Modifier)
                    .then(
                        if (field.isMultiline && !field.returnInsertsNewline) {
                            Modifier.submitOnEnter({ shown.composition != null }, confirm)
                        } else {
                            Modifier
                        },
                    ),
                enabled = !field.disabled && field.bind != null,
                textStyle = textStyle,
                singleLine = !field.isMultiline,
                minLines = field.minRows,
                maxLines = field.maxRows,
                keyboardOptions = KeyboardOptions(
                    // 自動の大文字化・自動修正は、書いた値か欄の種類で決める（コアの capitalization・autocorrects。仕様 13.1 節）。
                    capitalization = field.capitalization.compose,
                    autoCorrectEnabled = field.autocorrects,
                    keyboardType = if (field.secure) field.keyboard.secure else field.keyboard.compose,
                    // submitLabel の無い複数行は、確定キーを改行のキーにする（仕様 13.1 節）。
                    imeAction = if (field.returnInsertsNewline) ImeAction.Default else field.submitLabel.imeAction,
                ),
                keyboardActions = KeyboardActions(
                    onDone = { confirm() },
                    onGo = { confirm() },
                    onNext = { confirm() },
                    onSearch = { confirm() },
                    onSend = { confirm() },
                ),
                visualTransformation = if (field.secure) PasswordVisualTransformation() else VisualTransformation.None,
                cursorBrush = SolidColor(color),
                decorationBox = { inner ->
                    Box {
                        if (shown.text.isEmpty()) {
                            // 入力した文字と同じ幅に広げ、textAlign の揃え（textStyle）を効かせる（iOS の UITextField と同じ）
                            BasicText(
                                field.placeholder,
                                Modifier.fillMaxWidth(),
                                style = textStyle.copy(color = color.copy(alpha = PLACEHOLDER_ALPHA)),
                                // 空の欄の高さ（minRows 行）に入るだけ折り返す（iOS と同じ。欄を伸ばさない）。
                                maxLines = field.minRows,
                            )
                        }
                        inner()
                        // 欄そのものに付けると、TalkBack は打った文字の代わりに名前だけを読む。Material の欄のラベルと同じく、中の要素に付ける。
                        if (name != null) Box(Modifier.matchParentSize().sduiInputName(name))
                    }
                },
            )
        }
    }
}

/**
 * 入力欄の値を書いたのが、その欄の入力の流れ（入力と、ゲートのキーが [key] の `onChange`）かを見分けるもの（仕様 13.1 節）。
 * [bind] は欄の `bind`（無ければ、いつも「その欄の流れ」とみなす）。
 */
internal class SduiInputOrigin(val activity: SduiChainActivity, val key: String, val bind: JsonPath?) {
    /** [mark] の後に、この欄の `onChange` 以外の列が `bind` に書いたか。 */
    fun outside(mark: Long): Boolean = bind != null && activity.outside(mark, key, bind)
}

/** 表示を [text] に置き換える（変換は終える）。カーソルは、前と同じ文字の間に残す（コアの `TextField.caret`。仕様 13.1 節）。 */
private fun TextFieldValue.replaced(text: String) =
    TextFieldValue(text, TextRange(SduiComponent.TextField.caret(selection.end, this.text, text)))

/** [before] の選んでいる所を改行 1 文字で置き換えただけの入力か（確定キー。2 文字以上の貼り付けは含まない）。 */
private fun isReturnKey(before: TextFieldValue, after: TextFieldValue): Boolean {
    val start = before.selection.min
    val end = before.selection.max
    return after.text.length == before.text.length - (end - start) + 1 &&
        after.text == before.text.replaceRange(start, end, "\n") &&
        after.selection == TextRange(start + 1)
}

/**
 * `submitLabel` のある複数行の欄で、外付けのキーボードの Enter を改行にせず確定にする（iOS の Return と同じ。仕様 13.1 節）。
 * 1 行の欄は `singleLine` が Enter を確定キーにする。
 */
private fun Modifier.submitOnEnter(composing: () -> Boolean, submit: () -> Unit): Modifier = onPreviewKeyEvent { event ->
    if (event.key != Key.Enter && event.key != Key.NumPadEnter) return@onPreviewKeyEvent false
    // 変換中の Enter は変換の確定（IME に渡す）。
    if (composing()) return@onPreviewKeyEvent false
    if (event.type == KeyEventType.KeyDown) submit()
    true
}

/**
 * 打たれた [input] をコアの `TextField.accept` で確かめ、受け付けたら [commit] する。表示を戻すべきなら、戻す先の文字列を返す（SwiftUI の `accept` と同じ）。
 * 今の値と同じ入力（表示を合わせただけ）は何もしない。
 *
 * 変換中（[composing]。IME の未確定の文字がある。Android のキーボードは英字でも打っている単語を変換中として持つ）は、
 * 受け付けた入力は書くが、受け付けない入力でも表示は戻さない（変換を壊さない）。確定したときに確かめ直す（仕様 13.1 節）。
 */
internal fun acceptInput(
    input: String,
    field: SduiComponent.TextField,
    current: String,
    composing: Boolean,
    commit: (String) -> Unit,
): String? {
    val result = field.accept(input, current, composing)
    result.write?.let(commit)
    return result.revert
}

/**
 * [enabled] なら、[content] の入力欄が IME を始めるとき `TYPE_TEXT_FLAG_NO_SUGGESTIONS` を足し、候補の帯と打った語の下線を出させない
 * （Compose の `KeyboardOptions` は自動修正を切っても候補を止める指定を持たない。iOS は `autocorrectionType = .no` で候補も出ない）。
 * かな漢字の変換は IME の中の動きなので、この指定で止まらない。
 *
 * [enabled] が途中で変わっても（パスワードを表示するボタンなど）、[content] を置く場所は変えない。変えると欄が作り直されて、キーボードが閉じる。
 */
@OptIn(ExperimentalComposeUiApi::class)
@Composable
private fun SduiNoSuggestions(enabled: Boolean, content: @Composable () -> Unit) {
    val latestEnabled by rememberUpdatedState(enabled)
    InterceptPlatformTextInput(
        interceptor = { request, next ->
            next.startInputMethod(
                PlatformTextInputMethodRequest { outAttributes ->
                    request.createInputConnection(outAttributes).also {
                        if (latestEnabled) outAttributes.inputType = outAttributes.inputType or InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS
                    }
                },
            )
        },
        content = content,
    )
}
