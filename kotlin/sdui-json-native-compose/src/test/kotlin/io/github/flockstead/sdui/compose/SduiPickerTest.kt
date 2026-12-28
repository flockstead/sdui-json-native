package io.github.flockstead.sdui.compose

import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isPopup
import androidx.compose.ui.test.isSelectable
import androidx.compose.ui.test.isSelected
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.unit.DpRect
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.height
import androidx.compose.ui.unit.width
import io.github.flockstead.sdui.core.SduiIssue
import io.github.flockstead.sdui.core.document.SduiDocument
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * `picker`（仕様 13.1 節）。選び方の判定はコアの表（`inputs/values.json` の `selected`・`select`）で確かめるので、
 * ここではレンダラが選んでいる文字を出し、選ばれた値を書いて `onChange` を実行することを見る。
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [34], qualifiers = "w411dp-h891dp-mdpi")
class SduiPickerTest {
    @get:Rule
    val rule = createComposeRule()

    private val document = SduiDocument.parse(
        """{"state": {"size": null, "changes": 0}, "body": {"type": "column", "children": [
          {"type": "picker", "props": {"bind": "size", "placeholder": "サイズを選ぶ",
            "options": [{"value": "s", "label": "S"}, {"value": "l", "label": "L（大きめ）👕"}]},
           "onChange": {"type": "setState", "path": "changes", "value": "${'$'}{state.changes + 1}"}},
          {"type": "text", "props": {"text": "size=${'$'}{state.size} changes=${'$'}{state.changes}"}}
        ]}}""",
    )

    /** 何も選んでいなければ placeholder を出し、選ぶと値を書いて onChange を実行する。同じ値を選び直しても書かない。 */
    @Test
    fun choosingAnOptionWritesItsValueOnce() {
        val issues = mutableListOf<SduiIssue>()
        rule.setContent {
            SduiConfiguration(issueReporter = { issues += it }) { SduiView(document) }
        }
        rule.onNodeWithText("サイズを選ぶ").performClick()
        rule.onNodeWithText("L（大きめ）👕").performClick()
        rule.onNodeWithText("size=l changes=1").assertExists()
        rule.onNodeWithText("サイズを選ぶ").assertDoesNotExist()

        // 開くと、選んでいる文字と一覧の項目の 2 つが出る。選んでいるものは「選択済み」と読み上げ、選び直しても書かない。
        rule.onNodeWithText("L（大きめ）👕").performClick()
        assertEquals(2, rule.onAllNodes(hasText("L（大きめ）👕")).fetchSemanticsNodes().size)
        // 飾りの印は読み上げない。
        rule.onNodeWithText("✓", useUnmergedTree = true).assertDoesNotExist()
        rule.onNodeWithText("▾", useUnmergedTree = true).assertDoesNotExist()
        rule.onNode(hasText("L（大きめ）👕") and isSelected()).performClick()
        rule.onNodeWithText("size=l changes=1").assertExists()
        assertEquals(1, rule.onAllNodes(hasText("L（大きめ）👕")).fetchSemanticsNodes().size)
        rule.waitForIdle()
        assertEquals(emptyList<String>(), issues.map { it.key })
    }

    /** disabled なら押しても一覧を出さない。 */
    @Test
    fun aDisabledPickerDoesNotOpen() {
        val disabled = SduiDocument.parse(
            """{"state": {"size": "s"}, "body": {"type": "picker",
              "props": {"bind": "size", "disabled": true, "options": [{"value": "s", "label": "S"}, {"value": "l", "label": "L"}]}}}""",
        )
        rule.setContent { SduiView(disabled) }
        rule.onNodeWithText("S").performClick()
        rule.onNodeWithText("L").assertDoesNotExist()
    }

    /** 選択肢が無ければ押しても開かず、後から届いても勝手に開かない。開いている間に無くなれば閉じる。 */
    @Test
    fun aPickerWithoutOptionsDoesNotOpen() {
        val loading = SduiDocument.parse(
            """{"state": {"size": null, "sizes": []}, "body": {"type": "column", "children": [
              {"type": "picker", "props": {"bind": "size", "placeholder": "選ぶ", "options": "${'$'}{state.sizes}"}},
              {"type": "button", "props": {"title": "届く"}, "onTap": {"type": "setState", "path": "sizes", "value": [{"value": "l", "label": "L"}]}},
              {"type": "button", "props": {"title": "消える"}, "onTap": {"type": "setState", "path": "sizes", "value": []}}]}}""",
        )
        rule.setContent { SduiView(loading) }
        fun press(title: String) = rule.onNodeWithText(title).performSemanticsAction(SemanticsActions.OnClick)
        rule.onNodeWithText("選ぶ").performClick()
        rule.onNode(isPopup()).assertDoesNotExist()
        press("届く")
        rule.onNodeWithText("L").assertDoesNotExist()
        rule.onNodeWithText("選ぶ").performClick()
        rule.onNodeWithText("L").assertExists()
        press("消える")
        rule.onNode(isPopup()).assertDoesNotExist()
        press("届く")
        rule.onNodeWithText("L").assertDoesNotExist()
    }

    /** 一覧は中身の幅で出す。短い選択肢だけなら下限、間なら 1 行で入る幅、長ければ上限で折り返す。 */
    @Test
    fun theListIsAsWideAsItsOptions() {
        fun options(label: String) = """{"type": "picker", "props": {"bind": "$label", "placeholder": "開く $label",
            "options": [{"value": "a", "label": "S"}, {"value": "b", "label": "$label"}]}}"""
        val middle = "駅前の店で受け取る🛍️❤️が"
        val long = "とても長い名前の店舗で、明日の午前中に受け取ることにする".repeat(2)
        rule.setContent { SduiView(SduiDocument.parse("""{"body": {"type": "column", "children": [${listOf("L", middle, long).joinToString { options(it) }}]}}""")) }

        fun open(label: String): DpRect {
            rule.onNodeWithText("開く $label").performClick()
            val row = rule.onNode(hasText(label) and isSelectable()).getUnclippedBoundsInRoot()
            rule.onNode(hasText(label) and isSelectable()).performClick()
            return row
        }
        val short = open("L")
        assertEquals(160f, short.width.value, 1f)
        val fitted = open(middle)
        assertTrue("${fitted.width}", fitted.width > 170.dp && fitted.width < 310.dp)
        assertEquals("1 行で入る", short.height.value, fitted.height.value, 6f)
        val wrapped = open(long)
        assertEquals(320f, wrapped.width.value, 1f)
        assertTrue("${wrapped.height}", wrapped.height > short.height * 1.5f)
    }
}
