package io.github.flockstead.sdui.compose

import android.graphics.Bitmap
import android.graphics.Canvas
import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import io.github.flockstead.sdui.core.document.SduiDocument
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * 乱数の画面を描いて見つけた、落ちる画面を縮めたもの（両 OS 共通の `schema/samples/render/screens.json`）を描き、書いてある
 * ボタンを順に押しても落ちないことを確かめる。サーバが配った JSON 1 枚でアプリを落とさないための表。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "ja-w400dp-h800dp-mdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class SduiRenderScreensTest {
    @get:Rule
    val rule = createAndroidComposeRule<ComponentActivity>()

    @Test
    fun screensThatOnceCrashedAreDrawn() {
        val screens = checkNotNull(sampleTable("render/screens.json")["screens"]?.arrayValue)
        assertTrue("表が空", screens.isNotEmpty())
        val documents = screens.map { SduiDocument.parse(checkNotNull(it["screen"])) }
        val index = mutableIntStateOf(0)
        rule.setContent { key(index.intValue) { SduiView(documents[index.intValue], Modifier.fillMaxSize()) } }
        for ((position, screen) in screens.withIndex()) {
            val name = screen["name"]?.stringValue
            try {
                rule.runOnIdle { index.intValue = position }
                draw()
                for (tap in screen["taps"]?.arrayValue.orEmpty()) {
                    rule.onNodeWithText(checkNotNull(tap.stringValue)).performClick()
                    draw()
                }
            } catch (failure: Throwable) {
                throw AssertionError("$name: ${failure.message}", failure)
            }
        }
    }

    private fun draw() = rule.runOnIdle {
        val view = rule.activity.window.decorView
        view.draw(Canvas(Bitmap.createBitmap(view.width, view.height, Bitmap.Config.ARGB_8888)))
    }
}
