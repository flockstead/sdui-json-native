package io.github.flockstead.sdui.compose

import androidx.compose.foundation.clickable
import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.document.SduiDocument
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * 1 回の操作で評価し直す部品の数を数える（SwiftUI の `SduiRedrawCountTests` と同じ画面・同じ操作）。
 *
 * 56 個の部品がある画面で、`state` の 1 つのキー・画面の `data` の 1 つ・ノードの `data` の 1 つ・アプリが渡す `env` の 1 つを
 * 変えたときに、それを読む部品だけを評価し直すことを確かめ、数を出す（`redraw-count` の行）。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class SduiRedrawCountTest {
    @get:Rule
    val rule = createComposeRule()

    @Test
    fun oneChangeRedrawsOnlyItsReaders() {
        val document = SduiDocument.parse(RedrawCountScreen.json)
        val seen = mutableListOf<String>()
        val fetcher = PathCountingFetcher()
        // 遅延描画の項目が大きさを持つよう、文字を出す。
        val probe: SduiComponentBuilder = { node ->
            val label = node.props.string("label") ?: "nil"
            seen += label
            BasicText(label)
        }
        val trigger: SduiComponentBuilder = { node ->
            BasicText("押す ${node.props.string("id")}", Modifier.clickable { node.fire("onTap") })
        }
        var locale by mutableStateOf("ja")
        rule.setContent {
            SduiConfiguration(
                dataFetcher = fetcher,
                components = SduiComponents(mapOf("probe" to probe, "trigger" to trigger)),
            ) { SduiView(document, env = JsonValue.Object(mapOf("locale" to JsonValue.Str(locale)))) }
        }
        fun waitFor(condition: () -> Boolean) = rule.waitFor({ "seen=${seen.takeLast(20)} counts=$fetcher" }, condition)
        waitFor { "feed: feed 1❤️" in seen && "詳細: detail 1❤️" in seen && "項目: ${RedrawCountScreen.items[0]} 1❤️" in seen }
        rule.waitForIdle()

        /** [action] の間に評価した部品を、ラベルの頭（`固定`・`a`・`b`・`feed`・`項目`・`詳細`・`環境`）ごとに数える。 */
        fun count(name: String, action: () -> Unit, done: () -> Boolean): Map<String, Int> {
            val start = seen.size
            action()
            waitFor(done)
            rule.waitForIdle()
            val result = RedrawCountScreen.group(seen.subList(start, seen.size).toList())
            println("redraw-count $name: ${result.values.sum()}/${RedrawCountScreen.total} ${result.toSortedMap()}")
            return result
        }

        assertEquals(setOf("b"), count("state.b", { rule.onNodeWithText("押す b").performClick() }) { "b: 1" in seen }.keys)
        assertEquals(setOf("feed"), count("data.feed", { rule.onNodeWithText("押す feed").performClick() }) { "feed: feed 2❤️" in seen }.keys)
        assertEquals(
            setOf("詳細"),
            count("nodeData.detail", { rule.onNodeWithText("押す detail").performClick() }) { "詳細: detail 2❤️" in seen }.keys,
        )
        // アプリが env を変えても、変わったキー（locale）を読む部品だけを評価し直す（ほかのキー・state・data を読む部品は描き直さない）。
        assertEquals(setOf("環境"), count("env.locale", { locale = "en" }) { "環境: en" in seen }.keys)
    }

    /** 並べ方の部品が `state` を読んで描き直しても、何も読まない中の部品は描き直さない（子に渡す置き場所を値で比べる）。 */
    @Test
    fun redrawingAParentKeepsItsChildren() {
        val probe = """{"type":"probe","props":{"label":"固定❤️"}}"""
        val document = SduiDocument.parse(
            """
            {"state":{"space":1},"body":{"type":"column","children":[
              {"type":"text","props":{"text":"広げる"},"onTap":{"type":"setState","path":"space","value":9}},
              {"type":"column","props":{"padding":"${'$'}{state.space}"},"children":[$probe]},
              {"type":"row","props":{"padding":"${'$'}{state.space}"},"children":[$probe]},
              {"type":"row","props":{"wrap":true,"padding":"${'$'}{state.space}"},"children":[$probe]},
              {"type":"stack","props":{"padding":"${'$'}{state.space}"},"children":[$probe]}]}}
            """,
        )
        var drawn = 0
        val components = SduiComponents(mapOf("probe" to { node -> BasicText(node.props.string("label").orEmpty()).also { drawn += 1 } }))
        rule.setContent { SduiConfiguration(components = components) { SduiView(document) } }
        rule.waitForIdle()
        assertEquals(4, drawn)
        rule.onNodeWithText("広げる").performClick()
        rule.waitForIdle()
        assertEquals(4, drawn)
    }
}

/** 数える画面（SwiftUI の `SduiRedrawCountScreen` と同じ JSON）。部品は `probe`（ラベルを記録する）と `trigger`（押すと `onTap`）。 */
private object RedrawCountScreen {
    /** 何も読まない部品の数。 */
    const val FIXED = 40

    /** `list` の項目（全角・NFD・異体字セレクタ付きの絵文字を混ぜる）。 */
    val items = listOf("りんご", "がき", "❤️", "ｍｉｋａｎ", "🍎", "梨")

    /** `env.locale` を読む部品の数。 */
    const val ENV_READERS = 2

    /** 部品（probe）の数。 */
    val total: Int get() = FIXED + 5 + 1 + 1 + items.size + 1 + ENV_READERS

    val json: String
        get() {
            val d = "$"
            val children = mutableListOf<String>()
            // 押す部品と遅延描画の list を先に置く（小さな窓でも画面の中に入るように）。
            children += """{"type":"trigger","props":{"id":"b"},"onTap":[{"type":"setState","path":"b","value":"$d{state.b + 1}"}]}"""
            children += """{"type":"trigger","props":{"id":"feed"},"onTap":[{"type":"reload","source":"feed"}]}"""
            val list = items.joinToString(",") { """{"id":"$it"}""" }
            children += """{"type":"list","props":{"items":[$list],"key":"id","height":300},""" +
                """"template":{"type":"column","data":{"x":{"request":{"path":"$d{item.id}"}}},""" +
                """"children":[{"type":"probe","props":{"label":"項目: $d{data.x.value}"}}]}}"""
            // ノードの data の名前は、そのノードの中からだけ引ける（押す部品も中に置く）。
            children += """{"type":"column","data":{"detail":{"request":{"path":"detail"}}},""" +
                """"children":[{"type":"probe","props":{"label":"詳細: $d{data.detail.value}"}},""" +
                """{"type":"trigger","props":{"id":"detail"},"onTap":[{"type":"reload","source":"detail"}]}]}"""
            children += """{"type":"probe","props":{"label":"feed: $d{data.feed.value}"}}"""
            children += """{"type":"probe","props":{"label":"b: $d{state.b}"}}"""
            for (i in 0 until FIXED) children += """{"type":"probe","props":{"label":"固定 $i"}}"""
            repeat(5) { children += """{"type":"probe","props":{"label":"a: $d{state.a}"}}""" }
            repeat(ENV_READERS) { children += """{"type":"probe","props":{"label":"環境: $d{env.locale}"}}""" }
            return """{"state":{"a":"か","b":0},"data":{"feed":{"request":{"path":"feed"}}},"body":{"type":"column","children":[""" +
                children.joinToString(",") + "]}}"
        }

    /** ラベルの頭（最初の空白か `:` まで）ごとの数。 */
    fun group(labels: List<String>): Map<String, Int> = labels.groupingBy { label -> label.takeWhile { it != ' ' && it != ':' } }.eachCount()
}
