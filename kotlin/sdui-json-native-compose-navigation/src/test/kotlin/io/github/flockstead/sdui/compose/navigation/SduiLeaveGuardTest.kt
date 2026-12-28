package io.github.flockstead.sdui.compose.navigation

import androidx.activity.BackEventCompat
import androidx.activity.ComponentActivity
import androidx.activity.ComponentDialog
import androidx.activity.compose.BackHandler
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.SemanticsNodeInteraction
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.StateRestorationTester
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performSemanticsAction
import androidx.lifecycle.ViewModelStore
import androidx.lifecycle.ViewModelStoreOwner
import androidx.lifecycle.viewmodel.compose.LocalViewModelStoreOwner
import io.github.flockstead.sdui.compose.SduiView
import io.github.flockstead.sdui.core.document.SduiAppDocument
import io.github.flockstead.sdui.core.document.SduiDocument
import io.github.flockstead.sdui.core.document.SduiNavigationStack
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowDialog

/** 離れる前の確認（`navigation.confirmLeave`。仕様 1.4 節）。どの操作で確かめるかは、共有の表を `SduiLeaveWalkTest` がかける。ここは表に書けない動き。 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "en")
class SduiLeaveGuardTest {
    @get:Rule
    val rule = createAndroidComposeRule<ComponentActivity>()

    private var navigator: SduiNavigator? = null

    /** `draft` が偽になるまで確かめる画面。`plain` で始まる画面は確かめない。 */
    private fun document(route: String): SduiDocument {
        val confirm = if (route.startsWith("plain")) {
            ""
        } else {
            """, "confirmLeave": {"when": "${'$'}{state.draft}", "title": "破棄しますか $route", "message": "戻せません", "leave": "破棄", "stay": "続ける"}"""
        }

        fun open(title: String, route: String, presentation: String) =
            """{"type": "button", "props": {"title": "$title"}, "onTap": {"type": "navigate", "route": "$route", "presentation": "$presentation"}}"""
        return SduiDocument.parse(
            """
            {"state": {"draft": true}, "navigation": {"title": "画面 $route"$confirm}, "body": {"type": "column", "children": [
              ${open("push", "編集", "push")}, ${open("modal", "編集", "modal")}, ${open("sheet", "編集", "sheet")}, ${open("push over $route", "plain 上", "push")},
              {"type": "button", "props": {"title": "save $route"}, "onTap": {"type": "setState", "path": "draft", "value": false}},
              {"type": "button", "props": {"title": "write $route"}, "onTap": {"type": "setState", "path": "draft", "value": true}},
              {"type": "button", "props": {"title": "back $route"}, "onTap": {"type": "back"}}
            ]}}
            """,
        )
    }

    /** 変えると、ホストに渡す画面の関数が別のものになる。 */
    private var version by mutableStateOf(0)

    private fun show(root: String = "plain 初め", inside: @Composable (String) -> Unit = {}) = rule.setContent {
        SduiNavigationHost(root = root, screen = remember(version) { screen(inside) })
    }

    private fun screen(inside: @Composable (String) -> Unit): @Composable (SduiNavigationStack.Entry, SduiNavigator) -> Unit = { entry, navigator ->
        this.navigator = navigator
        SduiView(remember(entry.id) { document(entry.route) })
        inside(entry.route)
    }

    private val routes: List<String> get() = rule.runOnIdle { checkNotNull(navigator).stack.entries.map { it.route } }

    private fun SemanticsNodeInteraction.tap() {
        performSemanticsAction(SemanticsActions.OnClick)
        rule.waitForIdle()
    }

    private fun systemBack() {
        rule.runOnUiThread { rule.activity.onBackPressedDispatcher.onBackPressed() }
        rule.waitForIdle()
    }

    @Suppress("DEPRECATION")
    private fun dialogBack() {
        rule.runOnUiThread { ShadowDialog.getShownDialogs().last { it.isShowing }.onBackPressed() }
        rule.waitForIdle()
    }

    private fun assertAsking(route: String = "編集") {
        rule.onNodeWithText("破棄しますか $route").assertExists()
        rule.onNodeWithText("戻せません").assertExists()
    }

    private fun assertNotAsking() = rule.onNodeWithText("戻せません").assertDoesNotExist()

    @Test
    fun theBackButtonOfAPushedScreenAsks() {
        show()
        rule.onNodeWithText("push").tap()
        rule.onNodeWithContentDescription("Back").tap()
        assertAsking()
        rule.onNodeWithText("続ける").tap()
        assertNotAsking()
        assertEquals(listOf("plain 初め", "編集"), routes)
        rule.onNodeWithContentDescription("Back").tap()
        rule.onNodeWithText("破棄").tap()
        assertNotAsking()
        assertEquals(listOf("plain 初め"), routes)
    }

    @Test
    fun theSystemBackAsksAndStaysOnlyWhileTheConditionHolds() {
        show()
        rule.onNodeWithText("push").tap()
        systemBack()
        assertAsking()
        dialogBack()
        assertNotAsking()
        assertEquals(listOf("plain 初め", "編集"), routes)
        rule.onNodeWithText("save 編集").tap()
        systemBack()
        assertNotAsking()
        assertEquals(listOf("plain 初め"), routes)
    }

    @Test
    fun theCloseButtonOfAModalAsksButTheActionDoesNot() {
        show()
        rule.onNodeWithText("modal").tap()
        rule.onNodeWithContentDescription("Close").tap()
        assertAsking()
        rule.onNodeWithText("続ける").tap()
        rule.onNodeWithText("back 編集").tap()
        assertNotAsking()
        assertEquals(listOf("plain 初め"), routes)
    }

    /** 上に積んだ画面を戻るときは、確認のある下の画面に戻るだけなので確かめない。 */
    @Test
    fun goingBackToTheScreenDoesNotAsk() {
        show()
        rule.onNodeWithText("push").tap()
        rule.onNodeWithText("push over 編集").tap()
        systemBack()
        assertNotAsking()
        assertEquals(listOf("plain 初め", "編集"), routes)
    }

    @Test
    fun dismissingASheetAsks() {
        show()
        rule.onNodeWithText("sheet").tap()
        rule.onNodeWithContentDescription("Close").tap()
        assertAsking()
        rule.onNodeWithText("続ける").tap()
        // OS の戻る操作（半分の高さなので、そのまま閉じる操作になる）。
        dialogBack()
        assertAsking()
        rule.onNodeWithText("続ける").tap()
        assertEquals(listOf("plain 初め", "編集"), routes)
        rule.onNodeWithText("back 編集").assertExists()
        // 中で画面を積んでシートごと閉じるときも、下の画面の確認を出す。
        rule.onNodeWithText("push over 編集").tap()
        dialogBack()
        assertAsking()
        rule.onNodeWithText("破棄").tap()
        assertEquals(listOf("plain 初め"), routes)
        rule.onNodeWithText("back 編集").assertDoesNotExist()
        rule.onNodeWithText("sheet").tap()
        rule.onNodeWithText("back 編集").tap()
        assertNotAsking()
        rule.onNodeWithText("back 編集").assertDoesNotExist()
    }

    /** 読み上げの「閉じる」（外を押す・払うのと同じ道）でも確かめる。 */
    @Test
    fun theDismissActionOfASheetAsks() {
        show()
        rule.onNodeWithText("sheet").tap()
        val dismiss = rule.onNode(SemanticsMatcher.keyIsDefined(SemanticsActions.Dismiss))
        assertNotNull(dismiss.fetchSemanticsNode())
        dismiss.performSemanticsAction(SemanticsActions.Dismiss)
        rule.waitForIdle()
        assertAsking()
        rule.onNodeWithText("続ける").tap()
        assertEquals(listOf("plain 初め", "編集"), routes)
    }

    /** シートを出したまま、アプリの渡す画面の関数が替わっても、シートは出直さない（確認の無い画面でも）。 */
    @Test
    fun aNewScreenFunctionKeepsTheSheet() {
        show()
        rule.onNodeWithText("sheet").tap()
        val before = rule.onNodeWithText("画面 編集").fetchSemanticsNode().positionInWindow
        rule.mainClock.autoAdvance = false
        rule.runOnUiThread { version = 1 }
        repeat(4) {
            rule.mainClock.advanceTimeByFrame()
            rule.waitForIdle()
        }
        val now = rule.onNodeWithText("画面 編集").fetchSemanticsNode().positionInWindow
        rule.mainClock.autoAdvance = true
        assertEquals("シートが下から出直している", before, now)
    }

    /** 戻るジェスチャーで縮みかけたシートは、とどまると元の大きさのまま。 */
    @Test
    fun theBackGestureLeavesTheSheetAtItsSize() {
        show()
        rule.onNodeWithText("sheet").tap()
        val text = rule.onNodeWithText("画面 編集")
        val before = text.fetchSemanticsNode().boundsInWindow
        val dispatcher = (ShadowDialog.getShownDialogs().last { it.isShowing } as ComponentDialog).onBackPressedDispatcher
        rule.runOnUiThread {
            dispatcher.dispatchOnBackStarted(BackEventCompat(0f, 300f, 0f, BackEventCompat.EDGE_LEFT))
            dispatcher.dispatchOnBackProgressed(BackEventCompat(200f, 300f, 0.8f, BackEventCompat.EDGE_LEFT))
        }
        rule.waitForIdle()
        rule.runOnUiThread { dispatcher.onBackPressed() }
        rule.waitForIdle()
        assertAsking()
        rule.onNodeWithText("続ける").tap()
        assertEquals(before, text.fetchSemanticsNode().boundsInWindow)
    }

    /** 戻るジェスチャーの途中で書きかけになっても、指を離したときに確かめる（とどまると、画面は元の所にある）。 */
    @Test
    fun aScreenThatNeedsAskingMidGestureAsks() {
        show()
        rule.onNodeWithText("push").tap()
        rule.onNodeWithText("save 編集").tap()
        val text = rule.onNodeWithText("画面 編集")
        val before = text.fetchSemanticsNode().boundsInWindow
        val dispatcher = rule.activity.onBackPressedDispatcher
        rule.runOnUiThread {
            dispatcher.dispatchOnBackStarted(BackEventCompat(0f, 300f, 0f, BackEventCompat.EDGE_LEFT))
            dispatcher.dispatchOnBackProgressed(BackEventCompat(200f, 300f, 0.8f, BackEventCompat.EDGE_LEFT))
        }
        rule.waitForIdle()
        rule.onNodeWithText("画面 plain 初め").assertExists() // 戻る先の下見が出ている
        rule.onNodeWithText("write 編集").tap()
        rule.runOnUiThread { dispatcher.onBackPressed() }
        rule.waitForIdle()
        assertAsking()
        rule.onNodeWithText("続ける").tap()
        assertEquals(listOf("plain 初め", "編集"), routes)
        assertEquals(before, text.fetchSemanticsNode().boundsInWindow)
        rule.onNodeWithText("画面 plain 初め").assertDoesNotExist()
        systemBack()
        rule.onNodeWithText("破棄").tap()
        assertEquals(listOf("plain 初め"), routes)
    }

    /** 画面の中の戻る操作（アプリの BackHandler）は、確認より先に受ける。書いた後に確認が要るようになっても変わらない。 */
    @Test
    fun aBackHandlerInsideTheScreenComesFirst() {
        var handled = 0
        var open by mutableStateOf(true)
        show { route -> if (route == "編集") BackHandler(enabled = open) { handled++ } }
        rule.onNodeWithText("push").tap()
        rule.onNodeWithText("save 編集").tap()
        rule.onNodeWithText("write 編集").tap()
        systemBack()
        assertNotAsking()
        assertEquals(1, handled)
        rule.runOnUiThread { open = false }
        rule.waitForIdle()
        systemBack()
        assertAsking()
    }

    /** 選んでいるタブの押し直しは、積んだ画面を全部閉じるので確かめる。ほかのタブへ移るのは確かめない。 */
    @Test
    fun reselectingTheTabAsks() {
        val app = SduiAppDocument.parse(
            """{"version": 1, "tabs": [{"id": "a", "label": "TabA", "route": "plain a"}, {"id": "b", "label": "TabB", "route": "plain b"}]}""",
        )
        rule.setContent {
            SduiTabHost(app) { entry, _ -> SduiView(remember(entry.id) { document(entry.route) }) }
        }
        rule.onNodeWithText("push").tap()
        rule.onNodeWithText("push over 編集").tap()
        rule.onNodeWithText("TabB").tap()
        assertNotAsking()
        rule.onNodeWithText("TabA").tap()
        rule.onNodeWithText("back plain 上").assertExists()
        rule.onNodeWithText("TabA").tap()
        assertAsking()
        rule.onNodeWithText("続ける").tap()
        rule.onNodeWithText("back plain 上").assertExists()
        rule.onNodeWithText("TabA").tap()
        rule.onNodeWithText("破棄").tap()
        rule.onNodeWithText("back 編集").assertDoesNotExist()
        rule.onNodeWithText("画面 plain a").assertIsDisplayed()
    }

    /** 終わらされた後に戻ったときも、覆われていて描いていない画面の確認を忘れない。 */
    @Test
    fun aCoveredScreenAsksAfterRestoring() {
        val tester = StateRestorationTester(rule)
        val app = SduiAppDocument.parse("""{"version": 1, "tabs": [{"id": "a", "label": "TabA", "route": "plain a"}, {"id": "b", "label": "TabB", "route": "plain b"}]}""")
        tester.setContent { FreshOwner { SduiTabHost(app) { entry, _ -> SduiView(remember(entry.id) { document(entry.route) }) } } }
        rule.onNodeWithText("push").tap()
        rule.onNodeWithText("push over 編集").tap()
        tester.emulateSavedInstanceStateRestore()
        rule.onNodeWithText("back plain 上").assertExists()
        rule.onNodeWithText("TabA").tap()
        assertAsking()
    }

    /** シートの中で上に積んだまま戻って、シートごと閉じるとき。戻した画面を読み込んでいる間も忘れない。 */
    @Test
    fun aRestoredSheetAsksEvenWhileLoading() {
        val tester = StateRestorationTester(rule)
        var loading by mutableStateOf(false)
        tester.setContent {
            FreshOwner {
                SduiNavigationHost(root = "plain 初め") { entry, navigator ->
                    this.navigator = navigator
                    if (!loading) SduiView(remember(entry.id) { document(entry.route) })
                }
            }
        }
        rule.onNodeWithText("sheet").tap()
        rule.onNodeWithText("push over 編集").tap()
        loading = true
        tester.emulateSavedInstanceStateRestore()
        val dismiss = SemanticsMatcher.keyIsDefined(SemanticsActions.Dismiss)
        rule.onNode(dismiss).performSemanticsAction(SemanticsActions.Dismiss)
        assertAsking()
        rule.onNodeWithText("続ける").tap()
        rule.runOnIdle { navigator?.back() }
        rule.waitForIdle()
        rule.onNode(dismiss).performSemanticsAction(SemanticsActions.Dismiss)
        assertAsking()
    }

    /** 終わらされると、ViewModel も無くなる。 */
    @Composable
    private fun FreshOwner(content: @Composable () -> Unit) {
        val owner = remember {
            object : ViewModelStoreOwner {
                override val viewModelStore = ViewModelStore()
            }
        }
        CompositionLocalProvider(LocalViewModelStoreOwner provides owner, content = content)
    }

    /** 最初の画面は閉じられないので、確かめない（戻る操作はアプリのもの）。 */
    @Test
    fun theFirstScreenDoesNotAsk() {
        show(root = "編集")
        systemBack()
        assertNotAsking()
    }
}
