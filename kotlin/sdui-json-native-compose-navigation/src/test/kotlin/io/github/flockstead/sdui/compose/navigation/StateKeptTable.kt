package io.github.flockstead.sdui.compose.navigation

import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.test.performTextInputSelection
import androidx.compose.ui.text.TextRange
import io.github.flockstead.sdui.core.JsonValue
import java.io.File

/** 両 OS のテストが読む表（`schema/samples/state-kept/table.json`。書き方は `schema/README.md`）。iOS は `StateKeptTests` が読む。 */
internal object StateKeptTable {
    private val schema = File(requireNotNull(System.getProperty("sdui.schemaDir")))
    private val table = sampleTable("state-kept/table.json")

    /** 能力表の部品の名前。 */
    val components: List<String> = JsonValue.parse(File(schema, "capabilities.json").readText()).list("components").map { it.text("type") }

    val ops: List<StateKeptOp> = table.list("ops").map(::StateKeptOp)

    private val differs = requireNotNull(table["differs"]?.objectValue).mapValues { (_, ops) -> requireNotNull(ops.objectValue).keys }

    val rows: List<StateKeptRow> = table.list("rows").map { row ->
        StateKeptRow(row, row["differs"]?.stringValue?.let(differs::getValue).orEmpty())
    }
}

/** 画面にかける操作。名前ごとのかけ方は [SduiStateKeptTest] が決める。 */
internal class StateKeptOp(json: JsonValue) {
    val name: String = json.text("op")
    val label: String = json.text("label")
    private val kind = json.text("kind")

    /** 画面が一度消えて出直す操作（仕様 1.1 節で `onDisappear` と `onAppear` が走る）。 */
    val leaves: Boolean = kind == "leaves"

    /** 新しいプロセスで始まる操作（仕様 2.1 節。`state` は戻し、データは取り直し、画面は初めて出たことになる）。 */
    val restarts: Boolean = kind == "restarts"

    /** 並べ方が変わる操作。変えている間は値だけを、元に戻した後は位置と絵も比べる。 */
    val reshapes: Boolean = kind == "reshapes"

    /** 仕様のとおりに走ってよいイベント。出直した行は、端の範囲に入り直したことになる（14.1 節）。 */
    val fires: Set<String> = json.list("fires").mapNotNull { it.stringValue }.toSet()
}

/** 表の 1 行：部品を 1 つ、利用者が触った状態（[touch]）にする。[differs] は、変わってよい操作の名前。 */
internal class StateKeptRow(json: JsonValue, val differs: Set<String>) {
    val name: String = json.text("name")
    val screen: JsonValue = requireNotNull(json["screen"])

    /** 触る前から変わっているべき物が無い部品（値を持たない）か。偽なら、触った後の画面が触る前と違うことも確かめる。 */
    val untouched: Boolean = json["untouched"]?.boolValue == true

    /** 値が絵にしか出ないので、画素でも比べるか。 */
    val picture: Boolean = json["picture"]?.boolValue == true

    /** 窓に 1 つだけのもの（重ねた窓・フォーカス）を使うので、ほかの行と並べずに出すか。 */
    val alone: Boolean = json["alone"]?.boolValue == true

    /** 触った後に出ているはずの文字。 */
    val shows: String? = json["shows"]?.stringValue

    /** 重ねた窓（一覧・ダイアログ）を開く行か。 */
    val popup: Boolean = json["differs"]?.stringValue == "popup"
    private val steps = json["touch"]?.arrayValue.orEmpty()

    fun touch(cell: SduiStateKeptTest.Cell) = steps.forEach { cell.step(it) }

    private fun SduiStateKeptTest.Cell.step(step: JsonValue) {
        val field by lazy { find(hasSetTextAction()) }
        val points = { key: String -> step.list(key).map { point -> point.arrayValue.orEmpty().map { it.float() } } }
        when (step.objectValue?.keys?.firstOrNull { it != "on" }) {
            "tap" -> step.text("tap").let { find(hasText(it, substring = true) or hasContentDescription(it)).performClick() }
            "tapAt" -> step.list("tapAt").map { it.float() }.let { (x, y) -> click(x, y) }
            "doubleTapAt" -> step.list("doubleTapAt").map { it.float() }.let { (x, y) -> doubleTap(x, y) }
            "drag" -> points("drag").let { (from, to) -> drag(from[0], from[1], to[0], to[1]) }
            "action" -> customAction(step.text("on"), step.text("action"))
            // 読み上げの操作は、どの値を渡されても、その向きに 1 段だけ動く。
            "increment" -> find(SemanticsMatcher.keyIsDefined(SemanticsActions.SetProgress))
                .performSemanticsAction(SemanticsActions.SetProgress) { it(Float.MAX_VALUE) }
            "type" -> field.performTextInput(step.text("type"))
            "select" -> step.list("select").map { it.float().toInt() }.let { (start, end) -> field.performTextInputSelection(TextRange(start, end)) }
            else -> throw AssertionError("知らない触り方：$step")
        }
    }
}

private fun JsonValue.text(key: String): String = requireNotNull(this[key]?.stringValue) { "$key が無い：$this" }

private fun JsonValue.list(key: String): List<JsonValue> = requireNotNull(this[key]?.arrayValue) { "$key が無い：$this" }

private fun JsonValue.float(): Float = requireNotNull(numberValue).toFloat()
