package io.github.flockstead.sdui.compose

import android.os.Looper
import android.os.SystemClock
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.height
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.platform.ViewRootForTest
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.assertIsFocused
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.isFocused
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.swipe
import androidx.compose.ui.unit.dp
import androidx.test.platform.app.InstrumentationRegistry
import io.github.flockstead.sdui.core.document.SduiDocument
import kotlinx.coroutines.test.StandardTestDispatcher
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import java.time.Duration

/** 外付けのキーボードの Tab と、画面の外の欄への `focus`。見えない部品へ移すと画面が送られるが、移したフォーカスは外れない。 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class SduiKeyboardFocusTest {
    /** 実機と同じく、指の動きがスクロールに届くのを後回しにする（[aQuickFlickClearsTheFocus]）。 */
    @get:Rule
    val rule = createAndroidComposeRule<ComponentActivity>(StandardTestDispatcher())

    @After
    fun returnsToTouchMode() = InstrumentationRegistry.getInstrumentation().resetInTouchMode()

    private fun show(json: String) {
        val document = SduiDocument.parse(json)
        rule.setContent { SduiConfiguration { SduiView(document, Modifier.height(300.dp)) } }
        rule.waitForIdle()
    }

    /** 初めにフォーカスの当たる部品から [count] 個ぶん Tab で進み、フォーカスのある部品の名前を集める（外れたら `-`）。 */
    private fun tabs(count: Int): List<String> {
        // キーボードで動かす様子にする（触る様子では、ボタンはフォーカスを受けない）。
        InstrumentationRegistry.getInstrumentation().setInTouchMode(false)
        rule.runOnUiThread { composeView(rule.activity.window.decorView)?.requestFocus() }
        return List(count) {
            if (it > 0) {
                rule.runOnUiThread {
                    for (action in listOf(KeyEvent.ACTION_DOWN, KeyEvent.ACTION_UP)) {
                        rule.activity.window.superDispatchKeyEvent(KeyEvent(action, KeyEvent.KEYCODE_TAB))
                    }
                }
            }
            rule.waitForIdle()
            // 送り終わるまで待つ（次の部品は、送った後の画面から探す）。
            rule.mainClock.advanceTimeBy(500)
            rule.waitForIdle()
            val config = rule.onAllNodes(isFocused()).fetchSemanticsNodes().singleOrNull()?.config
            config?.getOrNull(SemanticsProperties.ContentDescription)?.single() ?: config?.getOrNull(SemanticsProperties.Text)?.single()?.text ?: "-"
        }
    }

    private fun composeView(view: View): View? = when (view) {
        is ViewRootForTest -> view
        is ViewGroup -> (0 until view.childCount).firstNotNullOfOrNull { composeView(view.getChildAt(it)) }
        else -> null
    }

    private fun buttons(props: (Int) -> String) = (1..6).joinToString(",") {
        """{"type": "column", "props": {"padding": {"vertical": 50}}, "children": [{"type": "button", "props": {"title": "ボタン$it"${props(it)}}, "onTap": {"type": "back"}}]}"""
    }

    @Test
    fun tabReachesTheButtonsBelowTheScroll() {
        show("""{"body": {"type": "scroll", "children": [${buttons { "" }}]}}""")
        assertEquals((1..6).map { "ボタン$it" }, tabs(6))
    }

    @Test
    fun tabReachesTheRowsBelowTheList() {
        show(
            """
            {"state": {"xs": ["か\u3099", "b", "c", "d", "e", "f"]},
             "body": {"type": "list", "props": {"items": "${'$'}{state.xs}"},
                      "template": {"type": "text", "props": {"text": "${'$'}{item}", "height": 130}, "onTap": {"type": "back"}}}}
            """.trimIndent(),
        )
        assertEquals(listOf("か\u3099", "b", "c", "d", "e", "f"), tabs(6))
    }

    /** 読み上げのラベルを付けた押せる部品も、フォーカスを読み上げに伝える。中のボタンのフォーカスは、外の枠のものにしない。 */
    @Test
    fun aLabelledCardReportsItsFocus() {
        show(
            """
            {"body": {"type": "column", "children": [
              {"type": "column", "props": {"accessibilityLabel": "カード"}, "onTap": {"type": "back"}, "children": [{"type": "text", "props": {"text": "中"}}]},
              {"type": "button", "props": {"title": "×", "accessibilityLabel": "閉じる"}, "onTap": {"type": "back"}},
              {"type": "icon", "props": {"name": "heart", "accessibilityLabel": "いいね"}, "onTap": {"type": "back"}}
            ]}}
            """.trimIndent(),
        )
        assertEquals(listOf("カード", "閉じる", "いいね"), tabs(3))
    }

    /** 画面の外の欄と、そこへ移すボタン。 */
    private fun showFieldBelow(event: String) {
        show(
            """
            {"state": {"a": "", "blur": "まだ"}, "body": {"type": "scroll", "id": "s", "children": [
              {"type": "button", "props": {"title": "書く"}, "$event": {"type": "focus", "target": "field"}},
              {"type": "column", "children": [
                {"type": "text", "props": {"text": "上", "height": 600}},
                {"type": "textField", "id": "field", "props": {"bind": "a"}, "onBlur": {"type": "setState", "path": "blur", "value": "離れた"}},
                {"type": "text", "props": {"text": "blur=${'$'}{state.blur}"}}
              ]},
              {"type": "text", "props": {"text": "下", "height": 600, "width": "fill"}}
            ]}}
            """.trimIndent(),
        )
    }

    private fun frames() = repeat(60) {
        rule.mainClock.advanceTimeByFrame()
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(16))
    }

    private fun assertFieldKeepsFocus() {
        rule.onNode(hasSetTextAction()).assertIsFocused()
        rule.onNodeWithText("blur=まだ").assertExists()
    }

    /** ボタンを押して画面の外の欄へ移すと、欄まで送られて、フォーカスはそのまま。次に指で送ったら外れる。 */
    @Test
    fun theFocusActionKeepsAFieldBelowTheScroll() {
        showFieldBelow("onTap")
        rule.onNodeWithText("書く").performClick()
        frames()
        assertFieldKeepsFocus()
        // 欄の上の余白を指で少し下へ払う（欄は画面の下の端に見えている）。
        rule.onRoot().performTouchInput { swipe(Offset(centerX, 60f), Offset(centerX, 160f)) }
        rule.waitForIdle()
        // 外れたかは onBlur で見る（Robolectric の窓は触る様子でないので、外した後に OS が欄へ戻すことがある）。
        rule.onNodeWithText("blur=離れた").assertExists()
    }

    /** 速く払って、動いた量が指の離れた後にスクロールへ届いても外れる。 */
    @Test
    fun aQuickFlickClearsTheFocus() {
        showFieldBelow("onTap")
        rule.onNodeWithText("書く").performClick()
        frames()
        rule.mainClock.autoAdvance = false
        rule.runOnUiThread {
            val view = composeView(rule.activity.window.decorView)!!
            val start = SystemClock.uptimeMillis()
            for ((action, y) in listOf(MotionEvent.ACTION_DOWN to 60f, MotionEvent.ACTION_MOVE to 100f, MotionEvent.ACTION_MOVE to 140f, MotionEvent.ACTION_UP to 140f)) {
                MotionEvent.obtain(start, start + y.toLong() - 60, action, 100f, y, 0).let {
                    view.dispatchTouchEvent(it)
                    it.recycle()
                }
            }
        }
        rule.mainClock.autoAdvance = true
        frames()
        rule.onNodeWithText("blur=離れた").assertExists()
    }

    /** 長押しで移したときは、指が触れたままでも、離しても外れない。 */
    @Test
    fun theFocusFromALongPressStaysAfterTheFingerLeaves() {
        showFieldBelow("onLongPress")
        rule.onNodeWithText("書く").performTouchInput { down(center) }
        rule.mainClock.advanceTimeBy(1_000)
        frames()
        assertFieldKeepsFocus()
        rule.onRoot().performTouchInput {
            advanceEventTime(1_000)
            up()
        }
        frames()
        assertFieldKeepsFocus()
    }
}
