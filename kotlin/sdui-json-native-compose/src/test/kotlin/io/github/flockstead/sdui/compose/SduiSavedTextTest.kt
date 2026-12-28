package io.github.flockstead.sdui.compose

import android.os.Parcel
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.LocalSaveableStateRegistry
import androidx.compose.runtime.saveable.SaveableStateRegistry
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.lifecycle.ViewModelStore
import androidx.lifecycle.ViewModelStoreOwner
import androidx.lifecycle.viewmodel.compose.LocalViewModelStoreOwner
import io.github.flockstead.sdui.core.SduiIssue
import io.github.flockstead.sdui.core.SduiStateSnapshot
import io.github.flockstead.sdui.core.document.SduiDocument
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** 画面の `state` を縮めて保存する（履歴に積んだ画面が多くても、OS の上限で落ちないように）。 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class SduiSavedTextTest {
    private class NewOwner : ViewModelStoreOwner {
        override val viewModelStore = ViewModelStore()
    }

    @get:Rule
    val rule = createComposeRule()

    private fun unpack(saved: Any?, maxBytes: Int = SduiStateSnapshot.MAX_BYTES) = SduiSavedText.unpack(saved, maxBytes)

    @Test(timeout = 10_000)
    fun textsComeBackAsTheyWere() {
        val piece = "がぎぐ𠮷❤️か\u3099a"
        listOf(0, 1, 255, 256, 257, 4_096, 20_000).forEach { length ->
            val text = piece.repeat(length / piece.length + 1).take(length).trimEnd { it.isHighSurrogate() }
            assertEquals("長さ $length", text, unpack(SduiSavedText.pack(text)))
            // 縮める前の版が保存した文字列も読める。
            assertEquals("長さ $length", text, unpack(text))
        }
        // 対のないサロゲートは、JSON を読むときと同じ U+FFFD になる。
        val lone = "a".repeat(300) + "\uD83D"
        assertEquals("a".repeat(300) + "\uFFFD", unpack(SduiSavedText.pack(lone)))
    }

    @Test(timeout = 10_000)
    fun brokenValuesAreUnreadable() {
        val packed = SduiSavedText.pack("あいう".repeat(500)) as ByteArray
        assertEquals("", unpack(packed.copyOf(packed.size / 2)))
        assertEquals("", unpack(byteArrayOf(1, 2, 3)))
        assertEquals("", unpack(byteArrayOf()))
        assertEquals(null, unpack(null))
        assertEquals(null, unpack(3))
        // 戻すと上限を超えるものは、超えた所で止める。
        val long = SduiSavedText.pack("a".repeat(1_000_000))
        assertTrue((unpack(long, 10_000) ?: "").length in 10_001..20_000)
    }

    /** 大きい `state` の画面も、保存する量は小さく、プロセスの作り直しの後に戻る。 */
    @Test
    fun aLargeStateIsSavedSmallAndComesBack() {
        val products = (0 until 120).joinToString(",") { """"p$it":{"name":"品物の名前 $it","price":${it * 137},"note":"軽くて乾きやすい、旅先でも使える生地"}""" }
        val issues = mutableListOf<SduiIssue>()
        val document = SduiDocument.parse(
            """{"state":{"count":0,"products":{$products}},"body":{"type":"button","props":{"title":"数 ${'$'}{state.count}"},
              "onTap":{"type":"setState","path":"count","value":"${'$'}{state.count + 1}"}}}""",
        )
        val shown = mutableStateOf<SaveableStateRegistry?>(SaveableStateRegistry(null) { true })
        rule.setContent {
            shown.value?.let { registry ->
                // プロセスの作り直しと同じく、画面のモデル（ViewModel）は引き継がない。
                val owner = remember(registry) { NewOwner() }
                CompositionLocalProvider(LocalSaveableStateRegistry provides registry, LocalViewModelStoreOwner provides owner) {
                    SduiConfiguration(issueReporter = { issues += it }) { SduiView(document) }
                }
            }
        }
        rule.onNodeWithText("数 0").performClick()
        val saved = rule.runOnIdle { shown.value?.performSave() }.orEmpty()
        val parcel = Parcel.obtain()
        parcel.writeMap(saved)
        val size = parcel.dataSize()
        parcel.recycle()
        assertTrue("保存する量が大きい: $size", size < 8_000)
        shown.value = null
        rule.waitForIdle()
        shown.value = SaveableStateRegistry(saved) { true }
        rule.onNodeWithText("数 1").assertIsDisplayed()
        assertEquals(emptyList<SduiIssue>(), issues)
    }
}
