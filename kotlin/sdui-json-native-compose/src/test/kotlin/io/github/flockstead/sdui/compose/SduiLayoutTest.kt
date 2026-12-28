package io.github.flockstead.sdui.compose

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.requiredSize
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.document.SduiDocument
import io.github.flockstead.sdui.core.style.SduiTheme
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import kotlin.math.abs

/**
 * 共有のレイアウトの表（`schema/samples/layout/frames.json`）。SwiftUI 側（`SduiLayoutTests`）と同じ表・同じ判定。
 * 枠に描き、`id` の付いたノードの外枠を `root` の左上からの座標で比べる（密度 1 で描くので px = dp）。
 */
@RunWith(RobolectricTestRunner::class)
// Robolectric の既定の画面（320×470dp）は表の枠（320×480）より低いので、大きい画面にする。
@Config(sdk = [34], qualifiers = "w480dp-h800dp-mdpi")
class SduiLayoutTest {
    @get:Rule
    val rule = createComposeRule()

    @Test
    fun framesMatchTheSharedTable() {
        val table = sampleTable("layout/frames.json")
        val width = table["width"]?.numberValue ?: error("width")
        val height = table["height"]?.numberValue ?: error("height")
        // Lean の模型（formal/layout の Linear.lean）が期待値を決めた、残りを分け合う並びの表も同じ枠で描く。
        val model = sampleTable("layout/linear-model-random.json")
        assertEquals(width, model["width"]?.numberValue)
        assertEquals(height, model["height"]?.numberValue)
        // 0.3.0 で足した書き方と、前からある並べ方を 2 つずつ重ねた表。
        val pairs = sampleTable("layout/pairs.json")
        assertEquals(width, pairs["width"]?.numberValue)
        assertEquals(height, pairs["height"]?.numberValue)
        val paired = pairs["cases"]?.arrayValue.orEmpty()
        assertFalse(paired.isEmpty())
        val written = table["cases"]?.arrayValue.orEmpty() + model["cases"]?.arrayValue.orEmpty() + paired
        assertFalse(written.isEmpty())
        // 折り返すかを式で書いた row は別の並べ方で描く（替わっても子を作り直さない）ので、同じ表を式に書き換えてもう一度描く。
        val cases = written + written.map(::withWrapExpressions).filter { it !in written }

        // 1 つのコンポジションで行を切り替えて描く（createComposeRule は setContent を 1 回しか呼べない）。
        var current by mutableStateOf<TableRow?>(null)
        rule.setContent {
            CompositionLocalProvider(LocalDensity provides Density(1f)) {
                Box(Modifier.size(width.dp, height.dp)) {
                    current?.let { row ->
                        CompositionLocalProvider(
                            LocalSduiFrameRecorder provides row.recorder,
                            LocalLayoutDirection provides if (row.rtl) LayoutDirection.Rtl else LayoutDirection.Ltr,
                        ) {
                            // 行ごとに作り直す（同じ文書の行が続いても、新しい記録先に測り直す）。
                            key(row.index) {
                                SduiConfiguration(components = TEST_COMPONENTS, imageProvider = GREEDY_IMAGE, theme = row.theme) {
                                    SduiView(row.document)
                                }
                            }
                        }
                    }
                }
            }
        }

        // ずれた所を全部集めてから 1 回で落とす（1 つ目で止めると、ほかの行のずれが分からない）。
        val failures = mutableListOf<String>()
        for ((index, row) in cases.withIndex()) {
            val name = row["name"]?.stringValue ?: "?"
            val document = SduiDocument.parse(row["document"] ?: error(name))
            if (document.issues.isNotEmpty()) failures += "$name: issues ${document.issues}"
            val recorder = SduiFrameRecorder()
            // 行の `theme`（任意）はテーマとして渡し、`direction` が `rtl` なら右から左で描く。
            val theme = row["theme"]?.let { SduiTheme.parse(it, report = null) }
            val rtl = row["direction"]?.stringValue == "rtl"
            rule.runOnIdle { current = TableRow(index, document, recorder, theme, rtl) }
            rule.waitForIdle()

            val root = recorder.frames["root"]
            if (root == null) {
                failures += "$name: root was not drawn"
                continue
            }
            for ((id, expected) in row["frames"]?.objectValue.orEmpty()) {
                val numbers = expected.arrayValue.orEmpty().mapNotNull { it.numberValue }
                val frame = recorder.frames[id]
                if (numbers.size != 4) {
                    failures += "$name: $id needs [x, y, width, height] in the table"
                    continue
                }
                if (frame == null) {
                    failures += "$name: $id was not drawn"
                    continue
                }
                val actual = listOf(frame.left - root.left, frame.top - root.top, frame.width, frame.height).map { it.toDouble() }
                // 0.5dp までのずれは、丸めの違いとみなす。
                if (!actual.zip(numbers).all { (a, e) -> abs(a - e) <= 0.5 }) failures += "$name: $id is $actual, expected $numbers"
            }
            for (id in row["absent"]?.arrayValue.orEmpty()) {
                val key = id.stringValue ?: continue
                if (recorder.frames[key] != null) failures += "$name: $key should not be drawn"
            }
        }
        assertTrue(failures.joinToString("\n", prefix = "\n"), failures.isEmpty())
    }

    /** 幅の上限が無い所の入力は、文字と印の幅になる（`layout/unbounded-inputs.json`。iOS と同じ表・同じ判定）。 */
    @Test
    @GraphicsMode(GraphicsMode.Mode.NATIVE)
    fun inputsHugTheirTextWithoutAWidthLimit() = expectHuggedInputs("layout/unbounded-inputs.json")

    /** `width: hug` の入力は、幅に上限がある所でも文字と印の幅になる（`layout/hug-inputs.json`。iOS と同じ表・同じ判定）。 */
    @Test
    @GraphicsMode(GraphicsMode.Mode.NATIVE)
    fun inputsWithWidthHugTakeTheirContentWidth() = expectHuggedInputs("layout/hug-inputs.json")

    private fun expectHuggedInputs(path: String) {
        val table = sampleTable(path)
        val document = SduiDocument.parse(table["document"] ?: error("document"))
        val recorder = SduiFrameRecorder()
        rule.setContent {
            CompositionLocalProvider(LocalSduiFrameRecorder provides recorder) {
                Box(Modifier.size(320.dp, 480.dp)) { SduiView(document) }
            }
        }
        rule.waitForIdle()
        val cases = table["cases"]?.arrayValue.orEmpty()
        assertFalse(cases.isEmpty())
        val failures = cases.mapNotNull { row ->
            val input = recorder.frames[row["input"]?.stringValue]
            val alone = recorder.frames[row["alone"]?.stringValue]
            val fits = input != null && alone != null && input.width in alone.width + 8..alone.width + 80 && input.height < alone.height * 2
            if (fits) null else "${row["input"]?.stringValue}: $input, the text alone is $alone"
        }
        assertEquals(emptyList<String>(), failures)
        assertEquals(emptyList<Any>(), document.issues)
    }

    /** `width: hug` を `minWidth` まで広げた入力は、広げた枠の全体を押せる（印は末尾に置く。仕様 13.1 節）。 */
    @Test
    fun aHuggedInputFillsItsLowerLimit() {
        val inputs = listOf(
            """{"type": "picker", "props": {"bind": "a", "width": "hug", "minWidth": 250, "options": [{"value": 1, "label": "あ"}]}}""",
            """{"type": "datePicker", "props": {"bind": "b", "width": "hug", "minWidth": 250, "placeholder": "日"}}""",
            """{"type": "toggle", "props": {"bind": "c", "width": "hug", "minWidth": 250, "label": "あ"}}""",
            """{"type": "toggle", "props": {"bind": "c", "width": "hug", "minWidth": 250, "label": "あ", "variant": "checkbox"}}""",
        ).joinToString(",")
        val document = SduiDocument.parse(JsonValue.parse("""{"version": 1, "state": {"a": 1}, "body": {"type": "column", "children": [$inputs]}}"""))
        rule.setContent { Box(Modifier.size(320.dp, 480.dp)) { SduiView(document) } }
        val widths = rule.onAllNodes(hasClickAction()).fetchSemanticsNodes().map { it.boundsInRoot.width / rule.density.density }
        assertEquals(List(4) { 250f }, widths)
    }

    /** 幅の上限が無い所の入力に、とても長い文字が来ても落ちない。 */
    @Test
    @GraphicsMode(GraphicsMode.Mode.NATIVE)
    fun inputsWithVeryLongTextSurviveWithoutAWidthLimit() {
        val long = "あ".repeat(20_000)
        val inputs = listOf(
            """{"type": "picker", "props": {"bind": "a", "options": [{"value": 1, "label": "$long"}]}}""",
            """{"type": "datePicker", "props": {"bind": "b", "placeholder": "$long"}}""",
            """{"type": "toggle", "props": {"bind": "c", "label": "$long"}}""",
            """{"type": "toggle", "props": {"bind": "c", "variant": "checkbox", "label": "$long"}}""",
        ).joinToString(",") { """{"type": "scroll", "props": {"axis": "horizontal", "width": "fill"}, "children": [$it]}""" }
        val document = SduiDocument.parse(
            JsonValue.parse("""{"version": 1, "state": {"a": 1}, "body": {"type": "column", "children": [$inputs, {"type": "text", "id": "end", "props": {"text": "下"}}]}}"""),
        )
        val recorder = SduiFrameRecorder()
        rule.setContent {
            CompositionLocalProvider(LocalSduiFrameRecorder provides recorder) {
                Box(Modifier.size(320.dp, 480.dp)) { SduiView(document) }
            }
        }
        rule.waitForIdle()
        assertTrue(recorder.frames.containsKey("end"))
    }

    /** [value] の中の `row` の `wrap` を、同じ値になる式に書き換える（書いていなければ偽の式を足す）。 */
    private fun withWrapExpressions(value: JsonValue): JsonValue = when (value) {
        is JsonValue.Array -> JsonValue.Array(value.items.map(::withWrapExpressions))
        is JsonValue.Object -> {
            val fields = value.fields.mapValues { withWrapExpressions(it.value) }
            val props = fields["props"] as? JsonValue.Object ?: JsonValue.Object(emptyMap())
            val wrap = props.fields["wrap"] ?: JsonValue.Bool(false)
            if (fields["type"]?.stringValue == "row" && wrap is JsonValue.Bool) {
                val expression = JsonValue.Str("${'$'}{state.wrapsNothing ${if (wrap.value) "==" else "!="} null}")
                JsonValue.Object(fields + ("props" to JsonValue.Object(props.fields + ("wrap" to expression))))
            } else if (fields["document"] != null) {
                JsonValue.Object(fields + ("name" to JsonValue.Str("${fields["name"]?.stringValue}（wrap を式で）")))
            } else {
                JsonValue.Object(fields)
            }
        }
        else -> value
    }

    /** 描いている表の 1 行。 */
    private data class TableRow(
        val index: Int,
        val document: SduiDocument,
        val recorder: SduiFrameRecorder,
        val theme: SduiTheme?,
        val rtl: Boolean,
    )

    private companion object {
        /** props の w × h の枠に、1 つ目の子を左上に重ねる。 */
        val TEST_BOX: SduiComponentBuilder = { node ->
            Box {
                Spacer(Modifier.size((node.props.length("w") ?: 0.0).dp, (node.props.length("h") ?: 0.0).dp))
                node.Child(0)
            }
        }

        /** 何も描かない。 */
        val TEST_EMPTY: SduiComponentBuilder = {}

        /** 組み込みが優先するので使われない。 */
        val NOT_USED: SduiComponentBuilder = { Spacer(Modifier.size(1.dp)) }

        /** 表の説明どおりの画像ローダー: 渡された枠より大きく広がろうとする絵（SwiftUI 側の `sduiImageProvider` に渡すものと同じ）。 */
        val GREEDY_IMAGE: SduiImageProvider = { Spacer(Modifier.requiredSize(1000.dp).background(Color.Red)) }

        /** 表の説明どおりのテスト用のコンポーネント（SwiftUI 側の `SduiLayoutTests` と同じ）。 */
        val TEST_COMPONENTS = SduiComponents(mapOf("testBox" to TEST_BOX, "testEmpty" to TEST_EMPTY, "stack" to NOT_USED))
    }
}
