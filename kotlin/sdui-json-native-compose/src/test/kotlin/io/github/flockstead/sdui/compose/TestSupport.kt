package io.github.flockstead.sdui.compose

import androidx.compose.foundation.clickable
import androidx.compose.foundation.text.BasicText
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.junit4.ComposeTestRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.action.SduiDataFetcher
import kotlinx.coroutines.delay
import kotlinx.coroutines.withTimeout
import java.io.File
import java.util.concurrent.ConcurrentHashMap

/** 両 OS のテストが読む表（`schema/samples` の中の [path]）。 */
internal fun sampleTable(path: String): JsonValue =
    JsonValue.parse(File(checkNotNull(System.getProperty("sdui.samplesDir")) { "sdui.samplesDir is not set" }, path).readText())

/** 条件が満たされるまで待つ。2 秒で時間切れにする（待ち続けるテストは壊れた実装で止まるだけになる）。 */
internal suspend fun waitUntil(condition: () -> Boolean) {
    withTimeout(2_000) {
        while (!condition()) delay(10)
    }
}

/** 条件が満たされるまで待つ。待つ間も Looper を回す（`rule.waitUntil` は意味の木を読まないと回さない。.claude/rules/ui-tests.md）。 */
internal fun ComposeTestRule.waitFor(message: () -> String, condition: () -> Boolean) {
    repeat(200) {
        waitForIdle()
        if (condition()) return
        Thread.sleep(10)
    }
    throw AssertionError(message())
}

internal fun ComposeTestRule.waitFor(message: String, condition: () -> Boolean): Unit = waitFor({ message }, condition)

/** `request.path` ごとに数え、`<path> <回数>❤️` を返す取得。 */
internal class PathCountingFetcher : SduiDataFetcher {
    private val counts = ConcurrentHashMap<String, Int>()

    override suspend fun fetch(request: JsonValue): JsonValue {
        val path = request["path"]?.stringValue ?: "?"
        return JsonValue.Str("$path ${counts.merge(path, 1, Int::plus)}❤️")
    }

    override fun toString(): String = counts.toString()
}

/**
 * 描いた跡を残す部品（SwiftUI のテストの `DrawLog` と同じ）。`probe` は描くたびに `label` を、`counter`（何も読まない部品）は描いた回数を
 * 残し、`trigger` は「押す」と出して押すと `onTap` を実行する（ほかのイベントは、最後の節点 [trigger] から起こす）。
 */
internal class DrawLog {
    val seen = mutableListOf<String>()
    var draws = 0
        private set
    var trigger: SduiCustomNode? = null
        private set

    val components = SduiComponents(
        mapOf(
            "probe" to { node -> node.props.string("label")?.let { seen += it } },
            "counter" to {
                draws += 1
                BasicText("数える")
            },
            "trigger" to { node ->
                trigger = node
                BasicText("押す", Modifier.clickable { node.fire("onTap") })
            },
        ),
    )

    /** [prefix] で始まる `label` を描いた回数。 */
    fun count(prefix: String): Int = seen.count { it.startsWith(prefix) }
}

/** 文字が出ているか。 */
internal fun ComposeTestRule.shown(text: String): Boolean = onAllNodesWithText(text).fetchSemanticsNodes().isNotEmpty()

/** 文字を押して、落ち着くまで待つ。 */
internal fun ComposeTestRule.tap(text: String) {
    onNodeWithText(text).performClick()
    waitForIdle()
}

/** 文字の節点の枠（行の枠ではなく文字の大きさ）の上端。行の枠の上端と一致する。 */
internal fun ComposeTestRule.top(text: String): Float = onNodeWithText(text).getUnclippedBoundsInRoot().top.value
