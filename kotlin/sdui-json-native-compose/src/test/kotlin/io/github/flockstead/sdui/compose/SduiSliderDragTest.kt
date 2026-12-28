package io.github.flockstead.sdui.compose

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.width
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.unit.dp
import io.github.flockstead.sdui.core.document.SduiDocument
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * `slider` を動かしている間に `props` の式の値が変わっても（色を値で替える、上限をほかの値で決めるなど）、つまみが指に付いてくるか。
 * iOS は標準の `Slider` と `DragGesture` が続ける。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w400dp-h800dp-mdpi")
class SduiSliderDragTest {
    @get:Rule
    val rule = createComposeRule()

    /** 幅 304 の slider（つまみの中心は 2〜302）を、0 から 80 まで少しずつ動かして離す。 */
    private fun drag(state: String, props: String, shown: String) {
        val document = SduiDocument.parse(
            """
            {"state": {"v": $state, "done": 0}, "body": {"type": "column", "children": [
              {"type": "slider", "props": {"bind": "v", "min": 0, "step": 1, $props},
               "onChange": {"type": "setState", "path": "done", "value": "${'$'}{state.done + 1}"}},
              {"type": "text", "props": {"text": "値=$shown 回数=${'$'}{state.done}"}}
            ]}}
            """.trimIndent(),
        )
        rule.setContent { Box(Modifier.width(304.dp)) { SduiView(document) } }
        rule.onRoot().performTouchInput {
            down(Offset(2f, 22f))
            for (percent in 5..80 step 5) moveTo(Offset(2f + percent * 3, 22f))
            up()
        }
        rule.waitForIdle()
    }

    /** 色を値で替える。 */
    @Test
    fun theThumbFollowsTheFingerWhenTheColorChanges() {
        drag("0", """"max": 100, "tint": "${'$'}{state.v > 40 ? '#FF0000' : '#00AA00'}"""", "${'$'}{state.v}")
        rule.onNodeWithText("値=80 回数=1").assertExists()
    }

    /** 範囲の slider も同じ。 */
    @Test
    fun theThumbOfARangeFollowsTheFingerWhenTheColorChanges() {
        drag("[0, 100]", """"range": true, "max": 100, "tint": "${'$'}{state.v[0] > 40 ? '#FF0000' : '#00AA00'}"""", "${'$'}{state.v[0]}")
        rule.onNodeWithText("値=80 回数=1").assertExists()
    }
}
