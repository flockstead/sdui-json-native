package io.github.flockstead.sdui.compose

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.State
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.hasScrollAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.StateRestorationTester
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.swipe
import androidx.compose.ui.unit.DpSize
import androidx.compose.ui.unit.dp
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.document.SduiDocument
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * 貼り付く見出しのある並び（`sticky` のある `scroll`・`sectionHeader` のある `list`）の `scrollState`（仕様 13.8 節）。
 * 見出しが上端に貼り付いている間も、位置は中身の動いた量に追従する（同じスクロールの量なら iOS と同じ `scrolled`・`direction`）。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w360dp-h640dp-mdpi")
class SduiStickyScrollStateTest {
    @get:Rule
    val rule = createComposeRule()

    /** 上に様子（`scrolled`/`direction`）を出す文字、その下に枠いっぱいの [content] を置いた画面。 */
    private fun render(content: String) {
        val document = SduiDocument.parse(
            """{"state":{"s":{"scrolled":false,"direction":"none"}},"body":{"type":"column","props":{"width":"fill","height":"fill"},"children":[
                {"type":"text","props":{"text":"様子 ${'$'}{state.s.scrolled}/${'$'}{state.s.direction}","height":20}}, $content
            ]}}""",
        )
        rule.setContent { Box(Modifier.size(320.dp, 300.dp)) { SduiView(document, Modifier.fillMaxSize()) } }
        rule.waitForIdle()
    }

    /** 上の文字が出している様子。 */
    private fun state(): String =
        rule.onNode(hasText("様子", substring = true)).fetchSemanticsNode().config[SemanticsProperties.Text].joinToString("") { it.text }

    /** [distance] px だけスクロールさせる（正は先へ、負は戻す。ゆっくりなぞって、はじかない）。 */
    private fun scrollBy(distance: Float) {
        rule.onNode(hasScrollAction()).performTouchInput {
            // 先へ送るときは下端の近くから上へ、戻すときは上端の近くから下へなぞる（枠の外へ出てもよい）。
            val from = if (distance > 0f) height - 5f else 5f
            swipe(start = Offset(centerX, from), end = Offset(centerX, from - distance), durationMillis = 2_000)
        }
        rule.waitForIdle()
    }

    /** 上の子 200・タブ 50（[sticky] なら貼り付く）・行 100 × 40 の `scroll`。`scrolled` の境目は 300。 */
    private fun scroll(sticky: String): String {
        val rows = (0 until 40).joinToString("") { """,{"type":"text","props":{"text":"行 $it","height":100}}""" }
        return """{"type":"scroll","props":{"scrollState":"s","scrollThreshold":300,"width":"fill","height":"fill"},"children":[
            {"type":"text","props":{"text":"前","height":200}},
            {"type":"text","sticky":$sticky,"props":{"text":"タブ🍰","height":50,"width":"fill","background":"#FFFFFF"}}$rows
        ]}"""
    }

    /** 見出し（高さ 40）で 20 項目ずつに区切った、高さ 60 の項目 60 個の `list`。`scrolled` の境目は 300。 */
    private fun sectionedList(): String {
        val items = (0 until 60).joinToString(",") { """{"id":$it,"g":"節 が${it / 20}"}""" }
        return """{"type":"list","props":{"items":[$items],"key":"id","section":"g","scrollState":"s","scrollThreshold":300,
            "width":"fill","height":"fill"},
            "sectionHeader":{"type":"text","props":{"text":"${'$'}{item.g}","height":40,"width":"fill","background":"#FFFFFF"}},
            "template":{"type":"text","props":{"text":"項目 ${'$'}{item.id}","height":60}}}"""
    }

    /** 1,000dp 送ると境目（300）を越えて `scrolled` が真・`direction` が down、そこから 100dp 戻すと up になる。 */
    private fun assertFollows(content: String) {
        render(content)
        assertEquals("様子 false/none", state())
        // mdpi なので px = dp。なぞり始めの遊びの分だけ少なく動くが、境目は大きく越える。
        scrollBy(1_000f)
        assertEquals("様子 true/down", state())
        scrollBy(-100f)
        assertEquals("様子 true/up", state())
    }

    /** 対照: 貼り付く子が無ければ（`sticky` が偽でも、並びは同じ遅延の並び）、動いた量どおりになる。 */
    @Test
    fun aLazyScrollWithoutAPinnedChildFollowsTheOffset() {
        assertFollows(scroll(sticky = "false"))
    }

    /** 貼り付く子が上端に貼り付いた後も、位置は動いた量に追従する。 */
    @Test
    fun aScrollWithAPinnedChildFollowsTheOffset() {
        assertFollows(scroll(sticky = "true"))
    }

    /** 見出しのある `list`（最初の見出しは先頭から貼り付いている）でも、位置は動いた量に追従する。 */
    @Test
    fun aSectionedListFollowsTheOffset() {
        assertFollows(sectionedList())
    }

    /**
     * 遠くへ飛んで（見えている項目の平均の高さから位置を置く）から、置いた位置より多く戻しても、先頭の子が見えるまでは先頭と
     * みなさない（`SduiLazyOffset` の下限は、dp にしても 0.5 を越える）。密度 3 の画面で確かめる（mdpi では 1px = 1dp なので隠れる）。
     */
    @Test
    @Config(sdk = [34], qualifiers = "w360dp-h640dp-xxhdpi")
    fun aFlooredOffsetIsNotTheTopOnADenseScreen() {
        // 低い子 30・高い子 300 × 10・低い子 30 × 50（dp）。貼り付く子は無い（最初の子の `sticky` が偽で、遅延の並びになる）。
        // 出たときに 40 番目の子へ動きなしで飛ぶ: 置く位置は 40 × 30 = 1,200dp、本当の位置は 30 + 3,000 + 29 × 30 = 3,900dp。
        val heights = listOf(30) + List(10) { 300 } + List(50) { 30 }
        val children = heights.withIndex().joinToString(",") { (index, height) ->
            val first = if (index == 0) ""","sticky":false,"onAppear":{"type":"scrollTo","target":"s","key":"c40","animated":false}""" else ""
            """{"type":"text","id":"c$index"$first,"props":{"text":"子 $index","height":$height}}"""
        }
        render("""{"type":"scroll","id":"s","props":{"scrollState":"s","width":"fill","height":"fill"},"children":[$children]}""")
        assertTrue("40 番目の子へ飛んでいない", rule.shown("子 40") && !rule.shown("子 0"))
        // 200dp（600px）ずつ 8 回、合わせて 1,600dp 弱を戻す（置いた 1,200dp より多く、本当の位置 3,900dp より少ない）。
        repeat(8) { scrollBy(-600f) }
        assertTrue("先頭まで戻ってしまった", !rule.shown("子 0"))
        assertEquals("様子 true/up", state())
    }

    /** `scrollThreshold` の値が変わったら、向きも初めからやり直す（仕様 13.8 節。保存した向きを使うのは戻ったときだけ）。 */
    @Test
    fun changingTheThresholdStartsOver() {
        render(
            """{"type":"button","props":{"title":"境目","height":30},"onTap":{"type":"setState","path":"t","value":5}},
            {"type":"scroll","props":{"scrollState":"s","scrollThreshold":"${'$'}{state.t ?? 0}","width":"fill","height":"fill"},"children":[
              {"type":"text","props":{"text":"長い","height":2000}}]}""",
        )
        scrollBy(100f)
        assertEquals("様子 true/down", state())
        rule.onNode(hasText("境目")).performClick()
        rule.waitForIdle()
        assertEquals("様子 true/none", state())
    }

    /**
     * 途中まで送った並びを作り直しても（別の画面から戻った・端末を回転したときも同じ保存）、境目を越えていなければ `scrolled` は偽の
     * まま。前の低い子の分を、見えている高い子の高さで見積もると、越えたことになる。
     */
    @Test
    fun aRestoredScrollKeepsItsOffset() {
        val children = (List(6) { 40 } + List(20) { 290 }).withIndex()
            .joinToString(",") { (index, height) -> """{"type":"text","props":{"text":"子 $index","height":$height}}""" }
        val size = mutableStateOf(DpSize(320.dp, 300.dp))
        val restoration = restorable(size, """{"type":"scroll","props":{"scrollState":"s","scrollThreshold":500,"width":"fill","height":"fill"},"children":[$children]}""")
        scrollBy(400f)
        assertTrue("高い子まで送れていない", !rule.shown("子 5") && rule.shown("子 6"))
        assertEquals("様子 false/down", state())
        restoration.emulateSavedInstanceStateRestore()
        rule.waitForIdle()
        assertEquals("様子 false/down", state())
        // 続きの動きも、離れる前の位置から数える。
        scrollBy(250f)
        assertEquals("様子 true/down", state())
    }

    /** 末尾まで送って枠が高くなると（横向きから縦へ戻す）、位置が詰まって最初に見える項目が前へ替わる。そのときも前の項目から数える。 */
    @Test
    fun aRestoredScrollFollowsTheItemWhenTheBottomMovesUp() {
        val children = (List(10) { 40 } + List(2) { 150 }).withIndex()
            .joinToString(",") { (index, height) -> """{"type":"text","props":{"text":"子 $index","height":$height}}""" }
        val size = mutableStateOf(DpSize(320.dp, 270.dp))
        val restoration = restorable(size, """{"type":"scroll","props":{"scrollState":"s","scrollThreshold":500,"width":"fill","height":"fill"},"children":[$children]}""")
        scrollBy(3000f)
        assertTrue("末尾まで送れていない", !rule.shown("子 9") && rule.shown("子 10"))
        assertEquals("様子 false/down", state())
        size.value = DpSize(320.dp, 420.dp)
        restoration.emulateSavedInstanceStateRestore()
        rule.waitForIdle()
        assertTrue("最初に見える項目が替わっていない", rule.shown("子 9"))
        assertEquals("様子 false/down", state())
    }

    /** `grid` の列の数が変わると、同じ項目でも前の行の数が違う。前の位置は使わず、今の列の数で測り直す。 */
    @Test
    fun aRestoredGridMeasuresAgainWhenTheColumnsChange() {
        val size = mutableStateOf(DpSize(220.dp, 300.dp))
        val restoration = restorable(
            size,
            """{"type":"grid","props":{"scrollState":"s","scrollThreshold":500,"minColumnWidth":100,"width":"fill","height":"fill","items":"${'$'}{state.rows}"},
              "template":{"type":"text","props":{"text":"品 ${'$'}{item}","height":100}}}""",
        )
        scrollBy(600f)
        assertEquals("様子 true/down", state())
        size.value = DpSize(320.dp, 300.dp)
        restoration.emulateSavedInstanceStateRestore()
        rule.waitForIdle()
        assertEquals("様子 false", state().substringBefore('/'))
    }

    /** 先頭に高さ 0 の子がある画面を、上端のまま作り直しても、送ったことにはならない。 */
    @Test
    fun aRestoredScrollAtTheTopStaysAtTheTop() {
        val rows = (0 until 30).joinToString("") { """,{"type":"text","props":{"text":"行 $it","height":100}}""" }
        val restoration = restorable(
            mutableStateOf(DpSize(320.dp, 300.dp)),
            """{"type":"scroll","props":{"scrollState":"s","width":"fill","height":"fill"},"children":[{"type":"column","children":[]}$rows]}""",
        )
        assertEquals("様子 false/none", state())
        restoration.emulateSavedInstanceStateRestore()
        rule.waitForIdle()
        assertEquals("様子 false/none", state())
    }

    /** [node] を、`scrollState` の様子の下に [size] の大きさで描く。作り直せる（[size] を替えると、作り直した後の大きさになる）。 */
    private fun restorable(size: State<DpSize>, node: String): StateRestorationTester {
        val document = SduiDocument.parse(
            """{"state":{"rows":${(0 until 60).toList()},"s":{"scrolled":false,"direction":"none"}},"body":{"type":"column","props":{"width":"fill","height":"fill"},"children":[
                {"type":"text","props":{"text":"様子 ${'$'}{state.s.scrolled}/${'$'}{state.s.direction}","height":20}},$node]}}""",
        )
        return StateRestorationTester(rule).apply {
            setContent {
                val own = remember { size.value }
                Box(Modifier.size(own)) { SduiView(document, Modifier.fillMaxSize()) }
            }
        }
    }

    /** 後ろに隠れた子・中身の無い子が続いても、末尾では、見えている最後の節を選ぶ（末尾にいる間に並びを測り直しても）。 */
    @Test
    fun theLastShownSectionIsChosenAtTheEnd() {
        val document = SduiDocument.parse(
            """{"state":{"s":{"section":null}},"body":{"type":"column","props":{"width":"fill","height":"fill"},"children":[
                {"type":"text","props":{"text":"様子 ${'$'}{state.s.section}","height":20}},
                {"type":"scroll","props":{"scrollState":"s","stickyInset":"${'$'}{env.inset}","width":"fill","height":"fill"},"children":[
                  {"type":"text","id":"a","props":{"text":"あ","height":600}},
                  {"type":"text","id":"b","props":{"text":"い","height":50}},
                  {"type":"text","id":"c","visible":false,"props":{"text":"う","height":50}},
                  {"type":"column"}
                ]}
            ]}}""",
        )
        val inset = mutableStateOf(0.0)
        rule.setContent {
            val env = JsonValue.Object(mapOf("inset" to JsonValue.Number(inset.value)))
            Box(Modifier.size(320.dp, 300.dp)) { SduiView(document, Modifier.fillMaxSize(), env = env) }
        }
        scrollBy(355f)
        assertEquals("様子 a", state())
        scrollBy(600f)
        assertEquals("様子 b", state())
        inset.value = 30.0
        rule.waitForIdle()
        assertEquals("様子 b", state())
    }
}
