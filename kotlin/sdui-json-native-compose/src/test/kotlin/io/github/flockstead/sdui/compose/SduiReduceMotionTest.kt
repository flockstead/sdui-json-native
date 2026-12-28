package io.github.flockstead.sdui.compose

import android.provider.Settings
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.MotionDurationScale
import androidx.compose.ui.platform.LocalWindowInfo
import androidx.compose.ui.platform.WindowInfo
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import io.github.flockstead.sdui.core.document.SduiDocument
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

/** 端末の「アニメーションを削除」では、`animated` の `scrollTo` も `animation` も途中を見せずに切り替わる（仕様 9・12 節。iOS は `SduiReduceMotionTests`）。 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w360dp-h640dp-mdpi")
class SduiReduceMotionTest {
    private object Removed : MotionDurationScale {
        override val scaleFactor = 0f
    }

    @get:Rule
    val rule = createComposeRule(effectContext = Removed)

    /** [content] の画面で「動かす」を押し、6 コマ（約 100 ミリ秒。動くなら途中）だけ進める。 */
    private fun tapAndStop(content: String) {
        val document = SduiDocument.parse(
            """{"state":{"w":20},"body":{"type":"column","props":{"width":"fill","height":"fill"},"children":[
                {"type":"button","props":{"title":"動かす"},"onTap":[
                  {"type":"setState","path":"w","value":200},{"type":"scrollTo","target":"l","key":"30"}]},
                $content
            ]}}""",
        )
        rule.setContent { SduiConfiguration(issueReporter = { }) { SduiView(document, Modifier.fillMaxSize()) } }
        rule.mainClock.autoAdvance = false
        rule.onNodeWithText("動かす").performClick()
        repeat(6) {
            rule.mainClock.advanceTimeByFrame()
            rule.waitForIdle()
        }
    }

    private fun jumps(type: String, props: String) {
        tapAndStop(
            """{"type":"$type","id":"l","props":{"items":[${(0 until 50).joinToString(",") { """{"id":$it}""" }}],"key":"id"$props,
                "width":"fill","height":"fill"},"template":{"type":"text","props":{"text":"項目 ${'$'}{item.id}","height":60}}}""",
        )
        val top = rule.onNodeWithText("動かす").getUnclippedBoundsInRoot()
        val item = rule.onNodeWithText("項目 30").getUnclippedBoundsInRoot()
        assertEquals(top.bottom.value, item.top.value, 12f)
    }

    @Test
    fun aListJumps() = jumps("list", "")

    @Test
    fun aGridJumps() = jumps("grid", ""","columns":2""")

    /** 画面を開いたまま設定を変えて戻ってきたら（窓が前に来たら）、読み直す。 */
    @Test
    fun theSettingIsReadAgainWhenTheWindowComesBack() {
        val resolver = RuntimeEnvironment.getApplication().contentResolver
        val window = object : WindowInfo {
            override var isWindowFocused by mutableStateOf(true)
        }
        var reduced = false
        rule.setContent { CompositionLocalProvider(LocalWindowInfo provides window) { reduced = sduiReduceMotion() } }
        rule.runOnIdle { assertEquals(false, reduced) }
        window.isWindowFocused = false
        rule.waitForIdle()
        Settings.Global.putFloat(resolver, Settings.Global.ANIMATOR_DURATION_SCALE, 0f)
        window.isWindowFocused = true
        rule.runOnIdle { assertEquals(true, reduced) }
    }

    @Test
    fun anAnimatedWidthJumps() {
        tapAndStop(
            """{"type":"row","children":[{"type":"column","props":{"width":"${'$'}{state.w}","height":20,"animation":{"duration":3000}}},
                {"type":"text","props":{"text":"右"}}]}""",
        )
        assertEquals(200f, rule.onNodeWithText("右").getUnclippedBoundsInRoot().left.value, 0.5f)
    }
}
