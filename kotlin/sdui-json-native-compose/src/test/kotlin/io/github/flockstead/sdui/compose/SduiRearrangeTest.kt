package io.github.flockstead.sdui.compose

import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.assertIsFocused
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performSemanticsAction
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.document.SduiDocument
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * 並べ方を決める指定を式で替えても、子を作り直さない。共有の表 `state-kept/rearranges.json`（iOS は見本のアプリの `RearrangeTests`）と、
 * 打っている欄のフォーカス（キーボード）。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class SduiRearrangeTest {
    @get:Rule
    val rule = createComposeRule()

    private val cases: List<JsonValue> by lazy {
        checkNotNull(sampleTable("state-kept/rearranges.json")["cases"]?.arrayValue)
    }

    private fun screen(state: JsonValue, node: String, from: String, to: String, more: String): SduiDocument = SduiDocument.parse(
        """{"version":1,"state":${state.canonicalJson},"body":{"type":"column","props":{"padding":60},"children":[$node,
           {"type":"text","props":{"text":"on=${'$'}{state.on} count=${'$'}{state.count}"}}$more]}}"""
            .replace("\"FROM\"", from).replace("\"TO\"", to),
    )

    @Test
    fun rearrangingDoesNotRecreateTheChildren() {
        val screens = cases.flatMap { case ->
            val value = checkNotNull(case["value"]).canonicalJson
            listOf("null" to value, value to "null").map { (from, to) ->
                val document = screen(checkNotNull(case["state"]), checkNotNull(case["node"]).canonicalJson, from, to, more = "")
                assertEquals(emptyList<Any>(), document.issues)
                "${case["name"]?.stringValue}：$from → $to" to document
            }
        }
        var current by mutableStateOf(screens.first())
        rule.setContent { key(current) { SduiView(current.second) } }
        val counts = screens.map { screen ->
            current = screen
            rule.waitForIdle()
            val text = rule.onNode(hasText("on=", substring = true)).fetchSemanticsNode().config[SemanticsProperties.Text].joinToString("")
            "${screen.first} $text"
        }
        assertEquals(screens.map { "${it.first} on=true count=1" }, counts)
    }

    @Test
    fun rearrangingKeepsTheFocusOfTheField() {
        val field = """{"type":"textField","props":{"bind":"text","width":120}}"""
        val toggle = """,{"type":"button","props":{"title":"替える"},"onTap":[{"type":"setState","path":"on","value":"${'$'}{!state.on}"}]}"""
        val screens = cases.map { case ->
            val node = checkNotNull(case["node"]).canonicalJson
            val text = Regex("""\{"onAppear":\[.*?],"props":\{"text":"中身"},"type":"text"}""")
            assertEquals(1, text.findAll(node).count())
            screen(checkNotNull(case["state"]), text.replace(node) { field }, "null", checkNotNull(case["value"]).canonicalJson, toggle)
        }
        var current by mutableStateOf(screens.first())
        rule.setContent { key(current) { SduiView(current) } }
        screens.forEach { screen ->
            current = screen
            rule.waitForIdle()
            rule.onNode(hasSetTextAction()).performClick()
            repeat(3) {
                rule.onNodeWithText("替える").performSemanticsAction(SemanticsActions.OnClick)
                rule.waitForIdle()
                rule.onNode(hasSetTextAction()).assertIsFocused()
            }
        }
    }
}
