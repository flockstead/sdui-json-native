package io.github.flockstead.sdui.compose.video

import android.view.View
import android.view.ViewGroup
import androidx.activity.ComponentActivity
import androidx.annotation.OptIn
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.ComposeView
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.unit.dp
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.ui.PlayerView
import io.github.flockstead.sdui.compose.SduiVideoState
import io.github.flockstead.sdui.core.component.SduiComponent
import io.github.flockstead.sdui.core.component.SduiContentMode
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowSystemClock
import java.time.Duration

/** 端末の回転などで Activity を作り直しても、動画は見ていた所から続ける（仕様 13 節。iOS はプレーヤーを作り直さない）。 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
@OptIn(UnstableApi::class)
class SduiMedia3VideoRecreateTest {
    @get:Rule
    val rule = createAndroidComposeRule<ComponentActivity>()

    private var url by mutableStateOf("http://localhost/a.mp4")
    private var shown by mutableStateOf(true)
    private var prepares by mutableStateOf(true)

    /** 動画を置く所（既定はそのまま）。 */
    private var placed: @Composable (@Composable () -> Unit) -> Unit = { it() }

    private fun show() {
        rule.activityRule.scenario.onActivity { activity ->
            activity.setContentView(ComposeView(activity).apply { setContent { if (shown) placed { SduiMedia3Video(state(url)) } } })
        }
        rule.waitForIdle()
    }

    private fun state(url: String) = SduiVideoState::class.java.declaredConstructors.first { it.parameterCount == 7 }.newInstance(
        SduiComponent.Video(url, null, autoplay = false, loop = false, muted = true, controls = true, contentMode = SduiContentMode.FIT, alt = null),
        false, prepares, {}, {}, {}, { _: String -> },
    ) as SduiVideoState

    private fun player(): Player {
        lateinit var found: Player
        rule.activityRule.scenario.onActivity { found = checkNotNull(playerView(it.window.decorView)?.player) }
        return found
    }

    private fun playerView(view: View): PlayerView? = when (view) {
        is PlayerView -> view
        is ViewGroup -> (0 until view.childCount).firstNotNullOfOrNull { playerView(view.getChildAt(it)) }
        else -> null
    }

    private fun position(): Long = rule.runOnUiThread<Long> { player().currentPosition }

    @Test
    fun recreatingContinuesFromTheSamePosition() {
        show()
        rule.runOnUiThread { player().seekTo(42_000) }
        repeat(2) {
            rule.activityRule.scenario.recreate()
            show()
            assertEquals(42_000, position())
        }
        // 別の動画に替えたら初めから。
        url = "http://localhost/b.mp4"
        rule.waitForIdle()
        assertEquals(0, position())
    }

    /** 一覧・画面の履歴の中（外すときにもう一度保存する所）でも同じ。 */
    @Test
    fun recreatingInAListOrTheHistoryContinuesFromTheSamePosition() {
        val list: @Composable (@Composable () -> Unit) -> Unit = { video -> LazyColumn { item { Box(Modifier.size(200.dp)) { video() } } } }
        val history: @Composable (@Composable () -> Unit) -> Unit = { video ->
            rememberSaveableStateHolder().SaveableStateProvider("screen") { video() }
        }
        for (place in listOf(list, history)) {
            placed = place
            show()
            rule.runOnUiThread { player().seekTo(42_000) }
            rule.activityRule.scenario.recreate()
            show()
            assertEquals(42_000, position())
        }
    }

    @Test
    fun aDifferentVideoAfterRecreationStartsFromTheBeginning() {
        show()
        rule.runOnUiThread { player().seekTo(42_000) }
        rule.activityRule.scenario.recreate()
        url = "http://localhost/b.mp4"
        show()
        assertEquals(0, position())
    }

    /** 続けて 2 度作り直しても（1 度目の後に読み込む前でも）位置を失わない。画面の外で読み込んでいない動画と同じ道。 */
    @Test
    fun recreatingBeforeLoadingKeepsThePosition() {
        show()
        rule.runOnUiThread { player().seekTo(42_000) }
        prepares = false
        rule.activityRule.scenario.recreate()
        show()
        assertEquals(0, rule.runOnUiThread<Int> { player().mediaItemCount })
        rule.activityRule.scenario.recreate()
        show()
        prepares = true
        rule.waitForIdle()
        assertEquals(42_000, position())
    }

    /** 作り直してからしばらく後に出直した動画（一覧を送って戻ったなど）は、初めから。 */
    @Test
    fun aPositionSavedLongAgoIsNotUsed() {
        show()
        rule.runOnUiThread { player().seekTo(42_000) }
        prepares = false
        rule.activityRule.scenario.recreate()
        show()
        ShadowSystemClock.advanceBy(Duration.ofSeconds(6))
        prepares = true
        rule.waitForIdle()
        assertEquals(0, position())
    }

    /** 作り直しでなく、外れてから出直したときは初めから（iOS と同じ）。 */
    @Test
    fun comingBackWithoutRecreationStartsFromTheBeginning() {
        show()
        rule.runOnUiThread { player().seekTo(42_000) }
        shown = false
        rule.waitForIdle()
        shown = true
        rule.waitForIdle()
        assertEquals(0, position())
    }
}
