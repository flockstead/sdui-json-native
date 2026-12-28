package io.github.flockstead.sdui.compose

import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.BasicText
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import io.github.flockstead.sdui.core.SduiIssue
import io.github.flockstead.sdui.core.document.SduiDocument
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** アプリの縦・横に流れる並びの中に置いた画面（docs/guide/coexistence.md「アプリの画面の一部に埋める」）。 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w400dp-h800dp-mdpi")
class SduiHostScrollTest {
    @get:Rule
    val rule = createComposeRule()

    private fun block(stack: String, inner: String) = SduiDocument.parse(
        """{"state": {"rows": ["あ", "い"]}, "body": {"type": "$stack", "children": [
          {"type": "text", "props": {"text": "見出し"}}, $inner, {"type": "text", "props": {"text": "終わり", "width": 60, "height": 30}}]}}""",
    )

    private fun list(axis: String) =
        """{"type": "list", "props": {"items": "${'$'}{state.rows}", "axis": "$axis"}, "template": {"type": "text", "props": {"text": "${'$'}{item}", "width": 50, "height": 40}}}"""

    /** 「終わり」が、大きさ 50×40 の 2 項目の後ろに来るか（一覧がつぶれると、すぐ下・すぐ横に来る）。 */
    private fun check(document: SduiDocument, vertical: Boolean, host: @Composable (@Composable () -> Unit) -> Unit) {
        rule.setContent { host { SduiView(document) } }
        val first = rule.onNodeWithText("あ").getUnclippedBoundsInRoot()
        val last = rule.onNodeWithText("終わり").getUnclippedBoundsInRoot()
        if (vertical) assertEquals(80f, (last.top - first.top).value, 0.5f) else assertEquals(100f, (last.left - first.left).value, 0.5f)
    }

    @Test
    fun aListInAColumnKeepsItsHeightInALazyColumn() = check(block("column", list("vertical")), vertical = true) { LazyColumn { item { it() } } }

    @Test
    fun aListInAColumnKeepsItsHeightInAScrollingColumn() =
        check(block("column", list("vertical")), vertical = true) { Column(Modifier.verticalScroll(rememberScrollState())) { it() } }

    @Test
    fun aScrollInAColumnKeepsItsHeight() {
        val inner = """{"type": "scroll", "children": [{"type": "text", "props": {"text": "あ", "width": 50, "height": 40}}, {"type": "text", "props": {"text": "い", "width": 50, "height": 40}}]}"""
        check(block("column", inner), vertical = true) { Column(Modifier.verticalScroll(rememberScrollState())) { it() } }
    }

    @Test
    fun aListInARowKeepsItsWidth() =
        check(block("row", list("horizontal")), vertical = false) { Row(Modifier.horizontalScroll(rememberScrollState())) { it() } }

    /** アプリの部品の中の、大きさの決まった枠・別の窓に置いた画面には、外の並びの「上限が無い」を伝えない。 */
    @Test
    fun aScreenInAFixedFrameInsideStillSharesTheRest() {
        val inner = block("column", list("vertical"))
        val framed: @Composable () -> Unit = { Box(Modifier.size(200.dp, 300.dp)) { SduiView(inner) } }
        val parts = SduiComponents(mapOf("framed" to { _ -> framed() }, "dialog" to { _ -> Dialog({}) { framed() } }))
        val screens = listOf("framed", "dialog").associateWith { SduiDocument.parse("""{"body": {"type": "column", "children": [{"type": "$it"}]}}""") }
        var part by mutableStateOf("framed")
        rule.setContent {
            SduiConfiguration(components = parts) { Column(Modifier.verticalScroll(rememberScrollState())) { SduiView(screens.getValue(part)) } }
        }
        assertEquals(270f, rule.onNodeWithText("終わり").getUnclippedBoundsInRoot().top.value, 0.5f)
        part = "dialog"
        assertEquals(270f, rule.onNodeWithText("終わり").getUnclippedBoundsInRoot().top.value, 0.5f)
    }

    /** アプリが固有の大きさを問う並びに置いても、中の一覧・スクロールで落ちない（Compose は例外を投げる）。0 と答えて 1 回だけ報告する。 */
    @Test
    fun aListDoesNotCrashAHostThatAsksForItsIntrinsicSize() {
        val screen = block("column", list("vertical"))
        val issues = mutableListOf<SduiIssue>()
        var number by mutableStateOf(1)
        rule.setContent {
            SduiConfiguration(issueReporter = { issues += it }) {
                Row(Modifier.height(IntrinsicSize.Min)) {
                    BasicText("アプリ$number", Modifier.height(120.dp))
                    SduiView(screen, Modifier.width(200.dp))
                }
            }
        }
        rule.onNodeWithText("あ").assertIsDisplayed()
        rule.runOnIdle { number = 2 }
        rule.onNodeWithText("アプリ2").assertIsDisplayed()
        rule.onNodeWithText("あ").assertIsDisplayed()
        assertEquals(listOf(SduiIssue.Code.INVALID_NODE), issues.map { it.code })
    }

    /** 画面の中に入れ子にした画面の一覧は「見積もれない」のままで、外の画面の `row` は残りを分け直す（はみ出さず、報告も出ない）。 */
    @Test
    fun aNestedScreenWithAListKeepsTheOuterRowInsideTheScreen() {
        val inner = block("column", list("vertical"))
        val outer = SduiDocument.parse(
            """{"body": {"type": "row", "props": {"width": "fill"}, "children": [
              {"type": "column", "props": {"height": "fill"}, "children": [{"type": "text", "props": {"text": "左"}}, {"type": "inner"}]},
              {"type": "text", "props": {"text": "右", "width": "fill", "height": 90, "textAlign": "end"}}]}}""",
        )
        val issues = mutableListOf<SduiIssue>()
        rule.setContent {
            SduiConfiguration(issueReporter = { issues += it }, components = SduiComponents(mapOf("inner" to { _ -> SduiView(inner) }))) { SduiView(outer) }
        }
        val right = rule.onNodeWithText("右").getUnclippedBoundsInRoot()
        assertTrue("$right", right.right <= 401.dp)
        assertEquals(emptyList<SduiIssue>(), issues)
    }
}
