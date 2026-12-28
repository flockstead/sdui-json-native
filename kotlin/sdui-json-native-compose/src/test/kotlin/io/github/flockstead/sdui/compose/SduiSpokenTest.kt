package io.github.flockstead.sdui.compose

import android.accessibilityservice.AccessibilityServiceInfo
import android.os.Bundle
import android.view.View
import android.view.accessibility.AccessibilityManager
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.ViewRootForTest
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsNode
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.SemanticsPropertyKey
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.state.ToggleableState
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.SemanticsNodeInteraction
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isRoot
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.longClick
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.swipeRight
import androidx.compose.ui.unit.dp
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.action.SduiActionHandler
import io.github.flockstead.sdui.core.action.SduiActionResult
import io.github.flockstead.sdui.core.action.SduiDataFetcher
import io.github.flockstead.sdui.core.document.SduiAction
import io.github.flockstead.sdui.core.document.SduiDocument
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import org.robolectric.shadows.ShadowDialog
import java.io.File
import kotlin.math.roundToInt

/**
 * 部品ごとに、読み上げの名前・役割・印と、使えないときに押せない・打てない・イベントが走らないこと（両 OS で共通の表
 * `schema/samples/spoken/table.json`。iOS は `SpokenTests`）。TalkBack が読む、まとめた後の semantics の木を読み、押すのは指の位置で行う。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "ja-w400dp-h800dp-mdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class SduiSpokenTest {
    @get:Rule
    val rule = createComposeRule()

    private val schema = File(requireNotNull(System.getProperty("sdui.samplesDir"))).parentFile
    private val rows = sampleTable("spoken/table.json").list("rows")

    private var shown by mutableStateOf<SduiDocument?>(null)

    /** 部品を後から使えなくする印（[unusable] の `held` が、`disabled` の式で読む）。 */
    private var stopped by mutableStateOf(false)
    private var turn = 0
    private val log = mutableListOf<String>()
    private val failures = mutableListOf<String>()

    private fun json(path: String): JsonValue = JsonValue.parse(File(schema, path).readText())

    @Test
    fun everyComponentIsReadAndStopsWhenItCannotBeUsed() {
        launch()
        for (row in rows) {
            val name = row.text("name")
            val expected = row.list("reads").map { it.expected("android") }
            show(row.getValue("screen"))
            val some = row["some"]?.boolValue == true
            compare(name, expected, read(), some)
            val steps = row["use"]?.arrayValue.orEmpty()
            if (steps.isEmpty()) continue
            steps.forEachIndexed { index, step ->
                if (!step(step, usable = true)) failures += "$name：触れない：$step"
                // 1 つ目で開いた一覧・メニュー。
                val opened = row["opened"]?.arrayValue
                if (index == 0 && opened != null) compare("$name（開いた後）", opened.map { it.expected("android") }, read(), false)
            }
            val fires = row.list("fires").mapNotNull { it.stringValue }
            if (log != fires) failures += "$name：触ったときのイベント：$log（期待 $fires）"
            for (way in row.list("unusable").mapNotNull { it.stringValue }) unusable("$name（$way）", row, way, steps)
        }
        assertEquals(failures.joinToString("\n"), 0, failures.size)
    }

    private fun unusable(name: String, row: JsonValue, way: String, steps: List<JsonValue>) {
        show(row.getValue("screen").unusable(way))
        if (way == "held") {
            // 一覧を開いた・欄を選んだところで使えなくする（送信中など）。開いた一覧は閉じ、欄は打てなくなる。
            step(steps.first(), usable = false)
            if (!isOpen() && !isTyping()) failures += "$name：開かない・選べない"
            rule.runOnIdle { stopped = true }
            rule.waitForIdle()
            if (isOpen()) failures += "$name：開いたまま"
        }
        val before = read()
        val expected = row.list("reads").map { read -> read.expected("android").let { if (read["outside"] != null) it else it.copy(disabled = true) } }
        if (way == "disabled" || way == "held") {
            compare(name, expected, before, row["some"]?.boolValue == true)
        }
        // 使えない印の無い、操作のできる要素が残っていないか（`bind` が無いときは、値は初めの値になる）。
        val usable = before.filter { !it.disabled && it.role != null }.size
        val allowed = expected.count { !it.disabled && it.role != null }
        if (usable != allowed) failures += "$name：使えない印が無い：$before"
        val tried = if (way == "bind") row["unbound"]?.arrayValue ?: steps else steps
        if (!step(tried.first(), usable = false)) failures += "$name：触る相手が無い：${tried.first()}"
        tried.drop(1).forEach { step(it, usable = false) }
        if (isTyping()) failures += "$name：使えない欄を選べた"
        if (log.isNotEmpty()) failures += "$name：使えないのに走った：$log"
        val after = read()
        if (after != before) failures += "$name：使えないのに変わった：$before → $after"
    }

    /** 期待の表に、能力表の全部の部品と、`disabled` を持つ部品の使えない行があること（部品を足したら行を足す）。 */
    @Test
    fun theTableHasEveryComponent() {
        val drawn = rows.flatMap { it.getValue("screen").types() }.toSet()
        val stopped = rows.filter { row -> row["unusable"]?.arrayValue.orEmpty().any { it.stringValue == "disabled" } }
            .flatMap { it.getValue("screen").types() }.toSet()
        val components = json("capabilities.json").list("components")
        assertEquals("表に無い部品", emptyList<String>(), components.map { it.text("type") }.filter { it !in drawn })
        val disabled = components.filter { c -> c.list("props").any { it.stringValue == "disabled" } }.map { it.text("type") }
        assertEquals("使えない行の無い部品", emptyList<String>(), disabled.filter { it !in stopped })
    }

    private fun launch() {
        // 読む順番は、読み上げを使っているときだけ決まる。
        val manager = RuntimeEnvironment.getApplication().getSystemService(AccessibilityManager::class.java)
        shadowOf(manager).setEnabled(true)
        shadowOf(manager).setTouchExplorationEnabled(true)
        shadowOf(manager).setEnabledAccessibilityServiceList(listOf(AccessibilityServiceInfo()))
        val handler = SduiActionHandler { action ->
            (action as? SduiAction.Track)?.let { log += it.name.stringValue.orEmpty() }
            SduiActionResult.Handled()
        }
        rule.setContent {
            SduiConfiguration(
                actionHandler = handler,
                dataFetcher = SduiDataFetcher { JsonValue.Str("値") },
            ) {
                val env = JsonValue.Object(mapOf("stopped" to JsonValue.Bool(stopped)))
                shown?.let { document -> key(document) { Box(Modifier.size(400.dp, 800.dp)) { SduiView(document, env = env) } } }
            }
        }
    }

    private fun show(screen: JsonValue) {
        // 前の行のフォーカス・開いた窓・覚えた状態を残さない。
        rule.runOnIdle {
            ShadowDialog.getLatestDialog()?.dismiss()
            shown = null
            stopped = false
        }
        rule.waitForIdle()
        turn += 1
        val document = SduiDocument.parse(screen.canonicalJson)
        rule.runOnIdle { shown = document }
        rule.waitForIdle()
        log.clear()
    }

    /** 1 つの触り方。相手が出ていなければ偽（使えない部品の一覧の中など）。 */
    private fun step(step: JsonValue, usable: Boolean): Boolean {
        val entry = requireNotNull(step.objectValue).entries.first()
        val target: SemanticsNodeInteraction? = when (entry.key) {
            "increment" -> rule.onAllNodes(sliders)[requireNotNull(entry.value.numberValue).toInt()]
            "type" -> rule.onAllNodes(fields).onFirst()
            else -> {
                val name = requireNotNull(entry.value.stringValue)
                val found = rule.onAllNodes(hasText(name, substring = true) or hasContentDescription(name, substring = true))
                if (found.fetchSemanticsNodes().isEmpty()) null else found.onFirst()
            }
        }
        target ?: return false
        when (entry.key) {
            "tap" -> target.performClick()
            "longPress" -> target.performTouchInput { longClick() }
            "increment" -> if (usable) {
                target.performSemanticsAction(SemanticsActions.SetProgress) { it(Float.MAX_VALUE) }
            } else {
                target.performTouchInput { swipeRight() }
            }
            "type" -> {
                target.performClick()
                if (usable) target.performTextInput(requireNotNull(entry.value.stringValue))
            }
        }
        rule.waitForIdle()
        return true
    }

    /** 一覧・メニュー（Compose の窓）か、日付のダイアログ（OS の窓）が開いているか。 */
    private fun isOpen(): Boolean =
        rule.onAllNodes(isRoot()).fetchSemanticsNodes().size > 1 || ShadowDialog.getLatestDialog()?.isShowing == true

    private fun isTyping(): Boolean =
        rule.onAllNodes(fields and SemanticsMatcher.expectValue(SemanticsProperties.Focused, true)).fetchSemanticsNodes().isNotEmpty()

    private fun compare(name: String, expected: List<Spoken>, actual: List<Spoken>, some: Boolean) {
        if (if (some) actual.containsAll(expected) else actual == expected) return
        val missing = if (some) expected - actual.toSet() else expected
        val near = if (some) actual.filter { element -> missing.any { it.name == element.name } } else actual
        failures += "$name\n    期待 $missing\n    実際 $near"
    }

    /** 読み上げる要素を、出る順に。重ねた窓（パネル・一覧）が出ている間は、読み上げはその中だけを動く。 */
    private fun read(): List<Spoken> {
        val root = rule.onAllNodes(isRoot()).fetchSemanticsNodes().lastOrNull() ?: return emptyList()
        val all = root.withDescendants()
        val order = readingOrder((root.root as ViewRootForTest).view, all)
        val unread = all.filter { it.spoken() != null && it.id !in order }
        assertEquals("読む順番に出てこない要素", emptyList<Spoken>(), unread.mapNotNull { it.spoken() })
        return all.sortedBy { order[it.id] ?: 0 }.mapNotNull { it.spoken() }
    }

    private fun SemanticsNode.withDescendants(): List<SemanticsNode> = listOf(this) + children.flatMap { it.withDescendants() }

    /** TalkBack が読む順番（Compose が OS に渡す「次に読む要素」をたどる）。要素の id から何番目か。 */
    private fun readingOrder(view: View, nodes: List<SemanticsNode>): Map<Int, Int> {
        val provider = requireNotNull(view.accessibilityNodeProvider) { "読み上げの木が無い" }
        val next = nodes.mapNotNull { node ->
            val info = provider.createAccessibilityNodeInfo(node.id) ?: return@mapNotNull null
            // 欄そのものに名前が載ると、TalkBack は打った文字の代わりに名前だけを読む。
            if (node.config.contains(SemanticsProperties.EditableText)) assertNull("欄そのものの名前", info.contentDescription)
            provider.addExtraDataToAccessibilityNodeInfo(node.id, info, TRAVERSAL_BEFORE, Bundle())
            info.extras.getInt(TRAVERSAL_BEFORE, -1).takeIf { it != -1 }?.let { node.id to it }
        }.toMap()
        // 要素が 1 つだけなら「次」は無い。
        val first = (next.keys - next.values.toSet()).firstOrNull() ?: return nodes.withIndex().associate { it.value.id to it.index }
        return generateSequence(first) { next[it] }.take(nodes.size + 1).withIndex().associate { it.value to it.index }
    }

    private fun SemanticsNode.spoken(): Spoken? {
        fun <T> of(key: SemanticsPropertyKey<T>): T? = config.getOrNull(key)
        val typed = of(SemanticsProperties.EditableText)?.text
        val description = of(SemanticsProperties.ContentDescription).orEmpty()
        val texts = of(SemanticsProperties.Text).orEmpty().map { it.text }
        val range = of(SemanticsProperties.ProgressBarRangeInfo)
        val pressable = config.contains(SemanticsActions.OnClick) || config.contains(SemanticsActions.OnLongClick)
        val role = when {
            typed != null -> "textField"
            range != null && of(SemanticsProperties.StateDescription) != null -> "slider"
            range != null -> "progress"
            else -> when (of(SemanticsProperties.Role)) {
                Role.Button -> "button"
                Role.Switch -> "switch"
                Role.Checkbox -> "checkbox"
                Role.DropdownList -> "picker"
                Role.Image -> "image"
                null -> if (pressable) CHOICE else null
                else -> of(SemanticsProperties.Role).toString()
            }
        }
        if (role == null && description.isEmpty() && texts.isEmpty()) return null
        return Spoken(
            // 名前（`contentDescription`）があれば、TalkBack は文字の代わりにそれを読む。
            name = description.ifEmpty { texts }.joinToString(" "),
            role = role,
            header = config.contains(SemanticsProperties.Heading),
            selected = of(SemanticsProperties.Selected) == true,
            disabled = config.contains(SemanticsProperties.Disabled),
            on = of(SemanticsProperties.ToggleableState)?.let { it == ToggleableState.On },
            value = typed?.takeIf { it.isNotEmpty() } ?: of(SemanticsProperties.StateDescription)
                ?: range?.takeIf { it.range.start < it.range.endInclusive }?.let { "${(it.current * 100).roundToInt()}%" },
            actions = of(SemanticsActions.CustomActions).orEmpty().map { it.label },
        )
    }

    private companion object {
        /** 役割の無い、押せるもの（一覧の選択肢。`selectable` が選ばれているかを読む）。 */
        const val CHOICE = "choice"

        /** Compose が、次に読む要素の id を載せるテスト用のキー。 */
        const val TRAVERSAL_BEFORE = "android.view.accessibility.extra.EXTRA_DATA_TEST_TRAVERSALBEFORE_VAL"
        val fields = SemanticsMatcher.keyIsDefined(SemanticsProperties.EditableText)
        val sliders = SemanticsMatcher.keyIsDefined(SemanticsProperties.ProgressBarRangeInfo) and
            SemanticsMatcher.keyIsDefined(SemanticsProperties.StateDescription)
    }
}

/** 読み上げる 1 つの要素。 */
private data class Spoken(
    val name: String,
    val role: String?,
    val header: Boolean,
    val selected: Boolean,
    val disabled: Boolean,
    val on: Boolean?,
    val value: String?,
    val actions: List<String>,
) {
    override fun toString(): String = listOfNotNull(
        "「$name」", role, "見出し".takeIf { header }, "選択中".takeIf { selected }, "使えない".takeIf { disabled }, on?.let { "on=$it" },
        value?.let { "値=$it" }, actions.takeIf { it.isNotEmpty() }?.toString(),
    ).joinToString(" ")
}

private fun JsonValue.expected(platform: String): Spoken {
    val own = this[platform]
    fun of(key: String): JsonValue? = own?.get(key) ?: this[key]
    return Spoken(
        name = of("name")?.stringValue.orEmpty(),
        role = of("role")?.stringValue,
        header = of("header")?.boolValue == true,
        selected = of("selected")?.boolValue == true,
        disabled = of("disabled")?.boolValue == true,
        on = of("on")?.boolValue,
        value = of("value")?.stringValue,
        actions = of("actions")?.arrayValue.orEmpty().mapNotNull { it.stringValue },
    )
}

private fun JsonValue.text(key: String): String = requireNotNull(this[key]?.stringValue) { "$key が無い：$this" }

private fun JsonValue.list(key: String): List<JsonValue> = requireNotNull(this[key]?.arrayValue) { "$key が無い：$this" }

private fun JsonValue.getValue(key: String): JsonValue = requireNotNull(this[key]) { "$key が無い：$this" }

private fun JsonValue.types(): List<String> =
    listOfNotNull(this["type"]?.stringValue) + objectValue.orEmpty().values.flatMap { it.types() } + arrayValue.orEmpty().flatMap { it.types() }

/** `props` に `disabled` を書ける部品を、[way] のやり方で使えなくした画面。 */
private fun JsonValue.unusable(way: String): JsonValue {
    val fields = objectValue
    if (fields == null) return arrayValue?.let { items -> JsonValue.Array(items.map { it.unusable(way) }) } ?: this
    val inner = fields.mapValues { (_, value) -> value.unusable(way) }
    val props = inner["props"]?.objectValue
    if (props == null || inner["type"]?.stringValue !in STOPPABLE) return JsonValue.Object(inner)
    val changed = when (way) {
        "disabled" -> props + ("disabled" to JsonValue.Bool(true))
        "bind" -> props - "bind"
        "held" -> props + ("disabled" to JsonValue.Str("\${env.stopped}"))
        "range" -> props + ("max" to requireNotNull(props["min"]))
        else -> throw AssertionError("知らないやり方：$way")
    }
    return JsonValue.Object(inner + ("props" to JsonValue.Object(changed)))
}

private val STOPPABLE = setOf("button", "toggle", "picker", "datePicker", "calendar", "slider", "textField")
