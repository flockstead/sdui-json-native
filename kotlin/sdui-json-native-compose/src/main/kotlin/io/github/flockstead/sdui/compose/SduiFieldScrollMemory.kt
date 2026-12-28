package io.github.flockstead.sdui.compose

import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.LocalSaveableStateRegistry
import androidx.compose.runtime.saveable.SaveableStateRegistry

/**
 * [content] の入力欄が覚える欄の中のスクロールの位置を、1 行の欄と複数行の欄で別の名前で保存する。
 *
 * Compose の `BasicTextField` は、その位置を動く向き（1 行は横、複数行は縦）ごと保存し、開き直した欄の向きと違うと例外を投げる。
 * 見えなくなった行・作り直した画面が戻るまでに `minRows`・`maxRows` が 1 行と複数行の間で変わる（式の値が変わった・サーバが新しい
 * 画面を配った）と、保存した位置を読んだ所でアプリが落ちるので、向きの違う位置は読ませない。
 */
@Composable
internal fun SduiFieldScrollMemory(multiline: Boolean, content: @Composable () -> Unit) {
    val outer = LocalSaveableStateRegistry.current
    val registry = remember(outer, multiline) { outer?.let { FieldScrollRegistry(it, if (multiline) "rows" else "row") } }
    CompositionLocalProvider(LocalSaveableStateRegistry provides registry, content = content)
}

private class FieldScrollRegistry(private val outer: SaveableStateRegistry, private val kind: String) : SaveableStateRegistry by outer {
    override fun consumeRestored(key: String): Any? = outer.consumeRestored("$kind:$key")

    override fun registerProvider(key: String, valueProvider: () -> Any?): SaveableStateRegistry.Entry =
        outer.registerProvider("$kind:$key", valueProvider)
}
