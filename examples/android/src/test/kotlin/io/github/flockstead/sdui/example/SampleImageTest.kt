package io.github.flockstead.sdui.example

import android.graphics.Bitmap
import android.graphics.Color
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.unit.dp
import io.github.flockstead.sdui.core.component.SduiComponent
import io.github.flockstead.sdui.core.component.SduiContentMode
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.ByteArrayOutputStream
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/**
 * 見本の画像ローダー（[SampleImage]）の、うまくいかない場面。枠を使い回して URL が替わったとき・404・画像でない中身・途中で切れた中身・
 * とても大きい画像で、前の画像を残さず、落ちず、次は取り直す。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class SampleImageTest {
    @get:Rule
    val rule = createComposeRule()

    private var url by mutableStateOf("")
    private var visit by mutableStateOf(0)

    /** 描いた枠の真ん中の色。 */
    private fun center(): Int = rule.onNodeWithTag("frame").captureToImage().asAndroidBitmap().let { it.getPixel(it.width / 2, it.height / 2) }

    private fun show(answer: (url: String) -> ByteArray) {
        downloadOverride = answer
        rule.setContent {
            Box(Modifier.size(40.dp).testTag("frame")) {
                key(visit) { SampleImage(SduiComponent.Image(url, SduiContentMode.FILL, null)) }
            }
        }
    }

    private fun awaitColor(color: Int) = rule.waitUntil(10_000) { center() == color }

    private fun image(
        color: Int,
        side: Int = 8,
        format: Bitmap.CompressFormat = Bitmap.CompressFormat.PNG,
    ): ByteArray {
        val bitmap = Bitmap.createBitmap(side, side, Bitmap.Config.ARGB_8888).apply { eraseColor(color) }
        return ByteArrayOutputStream().also { bitmap.compress(format, 100, it) }.toByteArray()
    }

    @After
    fun tearDown() {
        downloadOverride = null
    }

    @Test
    fun aReusedFrameNeverKeepsTheImageOfAnotherUrl() {
        val slow = CountDownLatch(1)
        url = "https://example.com/reuse-red.png"
        show {
            when (it) {
                "https://example.com/reuse-red.png" -> image(Color.RED)
                "https://example.com/reuse-slow.png" -> image(Color.GREEN).also { slow.await(10, TimeUnit.SECONDS) }
                "https://example.com/reuse-blue.png" -> image(Color.BLUE)
                else -> throw HttpStatusException(404)
            }
        }
        awaitColor(Color.RED)
        // 遅い画像を待つ間も、前の画像は出さない。
        url = "https://example.com/reuse-slow.png"
        rule.waitForIdle()
        assertNotEquals(Color.RED, center())
        // 待たずに次へ流れたら、後から届いた遅い画像は出さない。
        url = "https://example.com/reuse-blue.png"
        awaitColor(Color.BLUE)
        slow.countDown()
        Thread.sleep(200)
        rule.waitForIdle()
        assertEquals(Color.BLUE, center())
        url = "https://example.com/reuse-missing.png"
        rule.waitForIdle()
        assertNotEquals(Color.BLUE, center())
    }

    @Test
    fun aBodyThatIsNotAnImageIsFetchedAgainNextTime() {
        val asked = mutableListOf<String>()
        url = "https://example.com/login-page.png"
        show {
            synchronized(asked) { asked += it }
            if (asked.size == 1) "<html>ログインしてください</html>".toByteArray() else image(Color.RED)
        }
        rule.waitUntil(10_000) { synchronized(asked) { asked.size } == 1 }
        Thread.sleep(200)
        rule.waitForIdle()
        assertNotEquals(Color.RED, center())
        visit++
        awaitColor(Color.RED)
    }

    @Test
    fun cutAndHugeImagesDoNotCrash() {
        url = "https://example.com/cut.png"
        show {
            when (it) {
                "https://example.com/cut.png" -> image(Color.RED, side = 400).let { bytes -> bytes.copyOf(bytes.size / 2) }
                "https://example.com/cut.jpg" ->
                    image(Color.RED, side = 400, format = Bitmap.CompressFormat.JPEG).let { bytes -> bytes.copyOf(bytes.size / 2) }
                "https://example.com/empty.png" -> ByteArray(0)
                else -> image(Color.BLUE, side = 6_000)
            }
        }
        for (name in listOf("cut.png", "cut.jpg", "empty.png")) {
            url = "https://example.com/$name"
            Thread.sleep(200)
            rule.waitForIdle()
        }
        url = "https://example.com/huge.png"
        awaitColor(Color.BLUE)
    }
}
