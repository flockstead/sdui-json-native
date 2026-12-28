package io.github.flockstead.sdui.compose

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.width
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import io.github.flockstead.sdui.core.document.SduiDocument
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** 範囲の `slider` のつまみを読み上げる所は、描いた所と同じに、右から左の画面で左右が返る（Swift は `SduiRotationTests` が描いた所を見る）。 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w400dp-h800dp-mdpi")
class SduiRangeSliderDirectionTest {
    @get:Rule
    val rule = createComposeRule()

    @Test
    fun leftToRight() = assertEquals(listOf(61, 180), centers(LayoutDirection.Ltr))

    @Test
    fun rightToLeft() = assertEquals(listOf(239, 120), centers(LayoutDirection.Rtl))

    /** 幅 300 の slider の、20 と 60 のつまみの読み上げの枠の真ん中。 */
    private fun centers(direction: LayoutDirection): List<Int> {
        val document = SduiDocument.parse(
            """{"state": {"range": [20, 60]}, "body": {"type": "slider", "props": {"bind": "range", "range": true, "min": 0, "max": 100}}}""",
        )
        rule.setContent {
            CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
                Box(Modifier.width(300.dp)) {
                    CompositionLocalProvider(LocalLayoutDirection provides direction) { SduiView(document) }
                }
            }
        }
        return listOf("20", "60").map { value ->
            val node = rule.onNode(SemanticsMatcher.expectValue(SemanticsProperties.StateDescription, value), useUnmergedTree = true).fetchSemanticsNode()
            (node.positionInRoot.x + node.size.width / 2f).toInt()
        }
    }
}
