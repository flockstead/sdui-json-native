package io.github.flockstead.sdui.core.testing

import io.github.flockstead.sdui.core.JsonPath
import io.github.flockstead.sdui.core.JsonPathException
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.SduiIssue
import io.github.flockstead.sdui.core.SduiStore
import io.github.flockstead.sdui.core.SduiStoreException

/**
 * 部品の操作で決まった [value] を、`bind` の先 [path] に書く。描画の部品と同じく、書けないパス（途中が配列・文字列など）には書かずに、
 * `bind` を書いた場所 [at] の `invalidProp` を [report] に渡して `false` を返す（呼ぶ側はイベントを走らせない）。[what] は報告の文の「何を」。
 */
internal fun SduiStore.writeBound(value: JsonValue, path: JsonPath, at: String, what: String, report: (SduiIssue) -> Unit): Boolean {
    val failure = try {
        set(value, path)
        return true
    } catch (e: JsonPathException) {
        e
    } catch (e: SduiStoreException) {
        e
    }
    report(SduiIssue(SduiIssue.Code.INVALID_PROP, at, "cannot write the $what: ${failure.message}"))
    return false
}
