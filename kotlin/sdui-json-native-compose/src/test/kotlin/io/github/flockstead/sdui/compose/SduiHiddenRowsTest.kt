package io.github.flockstead.sdui.compose

import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.assertTopPositionInRootIsEqualTo
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.unit.dp
import io.github.flockstead.sdui.core.SduiIssue
import io.github.flockstead.sdui.core.document.SduiDocument
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * `list`・`grid` の行を `template` の `visible` で隠したとき（仕様 14.1 節）。置き場所は共有の表（`layout/frames.json`）で見て、
 * ここでは隠した行を出し直したときの位置、末尾の呼び出し、式の誤りの報告を見る。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class SduiHiddenRowsTest {
    @get:Rule
    val rule = createComposeRule()

    private val issues = mutableListOf<SduiIssue>()

    /** [rows] 行の並び（枠には 5 行入る）。[extra] は `props` に足すもの。[visible] は `state.from`（はじめ 0、「絞る」で [to]、「戻す」で 0）を読む。 */
    private fun show(type: String, to: Int, visible: String = "item.id >= state.from", rows: Int = 20, extra: String = "") {
        val document = SduiDocument.parse(
            """
            {"state": {"from": 0, "log": ""},
             "body": {"type": "column", "children": [
               {"type": "$type", "id": "rows",
                "props": {"key": "id", $extra "items": [${(0 until rows).joinToString(",") { "{\"id\": $it}" }}], ${if (type == "grid") "\"columns\": 1," else ""} "height": 100},
                "onEndReached": {"type": "setState", "path": "log", "value": "§{state.log}e"},
                "template": {"type": "text", "visible": "§{$visible}", "props": {"height": 20, "text": "行§{item.id}"}}},
               {"type": "text", "props": {"text": "log=§{state.log}"}},
               {"type": "text", "onTap": {"type": "setState", "path": "from", "value": $to}, "props": {"text": "絞る"}},
               {"type": "text", "onTap": {"type": "setState", "path": "from", "value": 0}, "props": {"text": "戻す"}},
               {"type": "text", "onTap": {"type": "scrollTo", "target": "rows", "key": "3"}, "props": {"text": "動かす"}}
             ]}}
            """.trimIndent().replace('§', '$'),
        )
        rule.setContent { SduiConfiguration(issueReporter = { issues += it }) { SduiView(document) } }
        rule.waitForIdle()
    }

    private fun tap(text: String) {
        rule.onNodeWithText(text).performSemanticsAction(SemanticsActions.OnClick)
        rule.waitForIdle()
    }

    private fun staysAtTheTop(type: String) {
        show(type, to = 8)
        tap("絞る")
        rule.onNodeWithText("行8").assertTopPositionInRootIsEqualTo(0.dp)
        tap("戻す")
        // 先頭にいたので、出し直した行が先頭に見える（行 8 の位置に残らない）。
        rule.onNodeWithText("行0").assertTopPositionInRootIsEqualTo(0.dp)
    }

    @Test
    fun rowsShownAgainAppearAtTheTopOfAList() = staysAtTheTop("list")

    @Test
    fun rowsShownAgainAppearAtTheTopOfAGrid() = staysAtTheTop("grid")

    /** 末尾までに残る、出ている行の数で決める（後ろの行が隠れていても届く）。 */
    @Test
    fun hiddenRowsAreNotCountedForTheEnd() {
        show("list", to = 1, visible = "state.from == 0 || item.id < 4")
        rule.onNodeWithText("log=").assertExists()
        tap("絞る")
        rule.onNodeWithText("log=e").assertExists()
    }

    /** 全部隠れていても、続きを取りに行く。 */
    @Test
    fun hidingEveryRowReachesTheEnd() {
        show("list", to = 99)
        rule.onNodeWithText("log=").assertExists()
        tap("絞る")
        rule.onNodeWithText("log=e").assertExists()
    }

    /**
     * 一度走った後に行を隠す・出すと、残った行の端からの番号がずれる。ずれた行を「消えた」と数えると、項目が増えていないのに
     * もう一度走る（同じページを 2 回取りに行く）。
     */
    @Test
    fun hidingAndShowingRowsDoesNotReachTheEndAgain() {
        show("list", to = 1, visible = "state.from == 0 || item.id != 4", rows = 5)
        rule.onNodeWithText("log=e").assertExists()
        repeat(2) {
            tap("絞る")
            rule.onNodeWithText("log=e").assertExists()
            tap("戻す")
            rule.onNodeWithText("log=e").assertExists()
        }
    }

    /** 下から並べる list は、全部隠してから出し直しても下端から見せる。 */
    @Test
    fun aListFromTheBottomShowsItsEndAfterEveryRowWasHidden() {
        show("list", to = 99, extra = "\"anchor\": \"bottom\",")
        rule.onNodeWithText("行19").assertTopPositionInRootIsEqualTo(80.dp)
        tap("絞る")
        rule.onNodeWithText("行19").assertDoesNotExist()
        tap("戻す")
        rule.onNodeWithText("行19").assertTopPositionInRootIsEqualTo(80.dp)
    }

    /** 隠した行への scrollTo は何もせず、報告もしない（scroll の隠した子と同じ）。 */
    @Test
    fun scrollingToAHiddenRowDoesNothing() {
        show("list", to = 8)
        tap("絞る")
        tap("動かす")
        rule.onNodeWithText("行8").assertTopPositionInRootIsEqualTo(0.dp)
        assertEquals(emptyList<String>(), issues.map { it.location })
    }

    /** 隠した行は描かないが、式の誤りは報告する。 */
    @Test
    fun aBrokenVisibleIsReported() {
        // 言葉の表に無い鍵は報告して null（偽）になる。
        show("list", to = 1, visible = "t('ない言葉')")
        assertEquals(setOf("body.children.0.template.visible"), issues.map { it.location }.toSet())
    }
}
