package io.github.flockstead.sdui.compose

import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.document.SduiDocument
import io.github.flockstead.sdui.core.style.SduiTheme
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * スタイルの値が付いたり消えたりしても、中身を作り直さない（入力中の欄のフォーカス・スクロールの位置を失わない）。共有の表
 * `state-kept/style-switches.json`。iOS は見本のアプリの `AccessibilityFrameTests`。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class SduiStyleSwitchTest {
    @get:Rule
    val rule = createComposeRule()

    @Test
    fun switchingAStyleDoesNotRecreateTheNode() {
        val table = sampleTable("state-kept/style-switches.json")
        val theme = SduiTheme.parse(checkNotNull(table["theme"]), report = null)
        val screens = checkNotNull(table["screens"]?.arrayValue)
        val cases = checkNotNull(table["cases"]?.arrayValue).flatMap { row ->
            val key = checkNotNull(row["key"]?.stringValue)
            val value = checkNotNull(row["value"]).canonicalJson
            screens.withIndex().filter { (_, screen) -> screen["skip"]?.arrayValue.orEmpty().none { it.stringValue == key } }.flatMap { (index, screen) ->
                val json = JsonValue.Object(checkNotNull(screen.objectValue) - "skip").canonicalJson
                listOf("null" to value, value to "null").map { (from, to) ->
                    "画面 $index の $key：$from → $to" to json.replace("KEY", key).replace("\"FROM\"", from).replace("\"TO\"", to)
                }
            }
        }
        var current by mutableStateOf(cases.first())
        rule.setContent {
            SduiConfiguration(theme = theme) {
                key(current) { SduiView(SduiDocument.parse(current.second)) }
            }
        }
        val counts = cases.map { case ->
            current = case
            rule.waitForIdle()
            val text = rule.onNode(hasText("on=", substring = true)).fetchSemanticsNode()
                .config[SemanticsProperties.Text].joinToString("")
            "${case.first} $text"
        }
        assertEquals(cases.map { "${it.first} on=true count=1" }, counts)
    }
}
