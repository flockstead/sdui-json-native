package io.github.flockstead.sdui.compose.navigation

import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.LocalSaveableStateRegistry
import androidx.compose.runtime.saveable.SaveableStateRegistry
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.lifecycle.ViewModelStore
import androidx.lifecycle.ViewModelStoreOwner
import androidx.lifecycle.viewmodel.compose.LocalViewModelStoreOwner
import io.github.flockstead.sdui.compose.SduiView
import io.github.flockstead.sdui.core.document.SduiDocument
import io.github.flockstead.sdui.core.document.SduiPresentation
import io.github.flockstead.sdui.core.document.SduiSheet
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** シートの高さの覚えが、アプリの終わりをまたいで別のシートに渡らないこと（渡ると Material 3 のシートが例外を投げて落ちる）。 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "ja-w400dp-h800dp-mdpi")
class SduiSheetRestoreTest {
    @get:Rule
    val rule = createComposeRule()

    private class Owner : ViewModelStoreOwner {
        override val viewModelStore = ViewModelStore()
    }

    private lateinit var navigator: SduiNavigator
    private val registry = mutableStateOf<SaveableStateRegistry?>(null)

    private fun open(vararg detents: SduiSheet.Detent) = rule.runOnUiThread {
        navigator.navigate("sheet", presentation = SduiPresentation.Sheet(SduiSheet.of(detents.toList())))
    }

    @Test
    fun aHalfOpenSheetClosingAtTheEndDoesNotBreakTheNextSheet() {
        rule.setContent {
            val kept = registry.value ?: return@setContent
            CompositionLocalProvider(LocalSaveableStateRegistry provides kept, LocalViewModelStoreOwner provides remember(kept) { Owner() }) {
                SduiNavigationHost(root = "home") { entry, nav ->
                    navigator = nav
                    SduiView(remember(entry.id) { SduiDocument.parse("""{"body": {"type": "text", "props": {"text": "画面 ${entry.route}"}}}""") })
                }
            }
        }
        registry.value = SaveableStateRegistry(null) { true }
        rule.waitForIdle()
        open(SduiSheet.Detent.MEDIUM, SduiSheet.Detent.LARGE)
        rule.waitForIdle()
        // 閉じる動きの途中で、アプリが終わる。
        rule.mainClock.autoAdvance = false
        rule.runOnUiThread { navigator.back() }
        repeat(3) { rule.mainClock.advanceTimeByFrame() }
        val saved = rule.runOnUiThread { checkNotNull(registry.value).performSave() }
        rule.runOnUiThread { registry.value = null }
        rule.mainClock.autoAdvance = true
        rule.waitForIdle()
        registry.value = SaveableStateRegistry(saved) { true }
        rule.waitForIdle()
        open(SduiSheet.Detent.LARGE)
        rule.waitForIdle()
        rule.onNodeWithText("画面 sheet").assertExists()
    }
}
