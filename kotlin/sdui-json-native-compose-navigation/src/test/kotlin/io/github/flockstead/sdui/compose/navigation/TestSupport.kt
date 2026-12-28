package io.github.flockstead.sdui.compose.navigation

import androidx.compose.ui.test.junit4.ComposeTestRule
import io.github.flockstead.sdui.core.JsonValue
import org.robolectric.shadows.ShadowLooper
import java.io.File

/** 両 OS のテストが読む表（`schema/samples` の中の [path]）。 */
internal fun sampleTable(path: String): JsonValue =
    JsonValue.parse(File(checkNotNull(System.getProperty("sdui.schemaDir")) { "sdui.schemaDir is not set" }, "samples/$path").readText())

/** 溜まった仕事を回して、落ち着くまで待つ。 */
internal fun ComposeTestRule.settle() {
    waitForIdle()
    ShadowLooper.idleMainLooper()
    waitForIdle()
}

/** 動きが終わり、作り直しの後の片づけ（数フレーム）が済むまで進める。 */
internal fun ComposeTestRule.settleFrames() {
    waitForIdle()
    repeat(4) {
        mainClock.advanceTimeByFrame()
        waitForIdle()
    }
}
