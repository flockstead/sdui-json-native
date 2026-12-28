package io.github.flockstead.sdui.compose.navigation

import android.app.Dialog
import android.os.Bundle
import android.os.Looper
import android.os.Parcel
import androidx.activity.ComponentActivity
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.platform.ComposeView
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsNode
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.ExperimentalTestApi
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.SemanticsNodeInteraction
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.click
import androidx.compose.ui.test.doubleClick
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isRoot
import androidx.compose.ui.test.junit4.createEmptyComposeRule
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.unit.dp
import io.github.flockstead.sdui.compose.SduiConfiguration
import io.github.flockstead.sdui.compose.SduiView
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.action.SduiActionHandler
import io.github.flockstead.sdui.core.action.SduiActionResult
import io.github.flockstead.sdui.core.action.SduiDataFetcher
import io.github.flockstead.sdui.core.document.SduiAction
import io.github.flockstead.sdui.core.document.SduiDocument
import io.github.flockstead.sdui.core.document.SduiPresentation
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.android.controller.ActivityController
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import org.robolectric.shadows.ShadowDialog

/**
 * 回転・ダークへの切り替え・モーダルの開け閉め・別の画面から戻る操作の前と後で、出ている値も、走ったイベントも変わらないこと
 * （iOS はビューを作り直さないので、もともと変わらない）。部品ごとに 1 つずつ探す代わりに、全部の部品（[StateKeptTable]。iOS のテスト `StateKeptTests` と同じ表）に
 * 同じ操作（[StateKeptTable.ops]）をかけて比べる。
 *
 * Activity の作り直しは時間がかかるので、行を 1 つの大きな窓に升目で並べ（升ごとに画面の履歴のホストを置く）、操作をまとめて 1 回ずつ
 * かけて、違いを升ごとに出す。窓を重ねる・フォーカスを取る行（[StateKeptRow.alone]）だけは 1 つずつ出す。
 */
@OptIn(ExperimentalTestApi::class)
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "ja-w2000dp-h2000dp-mdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class SduiStateKeptTest {
    @get:Rule
    val rule = createEmptyComposeRule()

    /** 画面を出す Activity。プロセスの作り直し（保存した状態だけを渡した、別の Activity）も試すので、テストの rule に持たせない。 */
    private var activity: ActivityController<ComponentActivity> = Robolectric.buildActivity(ComponentActivity::class.java)

    /** 升の中の画面の幅（dp）。画面の分割で変わる。 */
    private var width by mutableIntStateOf(CELL)

    /** アプリが `env.locale` に渡す言語。 */
    private var language by mutableStateOf("ja-JP")

    @Before
    fun launch() {
        activity.setup()
    }

    @After
    fun close() {
        activity.close()
    }

    private val failures = mutableListOf<String>()

    /** 1 つの行の画面を出す升。行の触り方（[StateKeptRow.touch]）はここの関数で書く。座標は升の左上から。 */
    internal inner class Cell(val row: StateKeptRow, index: Int, at: Int = index) {
        val root = "row$index"
        val document: SduiDocument = SduiDocument.parse(row.screen.canonicalJson)

        /** 走ったイベントと、取得。 */
        val log = mutableListOf<String>()
        var navigator: SduiNavigator? = null
        var before: List<String> = emptyList()
        var drawn: Int = 0

        /** 触る前に出ていたもの。 */
        var untouched: List<String> = emptyList()
        private val origin = Offset((at % COLUMNS * CELL).toFloat(), (at / COLUMNS * CELL).toFloat())
        val place: Rect = Rect(origin, Size(CELL.toFloat(), CELL.toFloat()))
        private val actions = SduiActionHandler { action ->
            (action as? SduiAction.Track)?.let { log += it.name.stringValue.orEmpty() }
            SduiActionResult.Handled()
        }
        private val fetcher = SduiDataFetcher { request ->
            log += "fetch ${request["path"]?.stringValue}"
            JsonValue.Str("値")
        }

        @Composable
        fun Content() {
            Box(Modifier.offset(origin.x.dp, origin.y.dp).size(width.dp, CELL.dp).clipToBounds()) {
                // 前に出した行の履歴を引き継がない。
                key(root) {
                    SduiConfiguration(
                        actionHandler = actions,
                        dataFetcher = fetcher,
                        imageProvider = { Box(Modifier.fillMaxSize().background(Brush.verticalGradient(listOf(Color.Red, Color.Blue)))) },
                    ) {
                        SduiNavigationHost(root = root) { entry, nav ->
                            navigator = nav
                            if (entry.route == root) SduiView(document, env = JsonValue.Object(mapOf("locale" to JsonValue.Str(language)))) else SduiView(remember { OTHER })
                        }
                    }
                }
            }
        }

        /** この升のノードか（重ねた窓は、1 つずつ出す行だけが開く）。 */
        fun has(node: SemanticsNode): Boolean = row.alone || place.contains(node.boundsInWindow.center)

        fun find(matcher: SemanticsMatcher): SemanticsNodeInteraction =
            rule.onAllNodes(matcher and SemanticsMatcher("升の中") { has(it) }).onFirst()

        fun click(x: Float, y: Float) = root().performTouchInput { click(origin + Offset(x, y)) }.let { }

        fun doubleTap(x: Float, y: Float) = root().performTouchInput { doubleClick(origin + Offset(x, y)) }.let { }

        /** 指でゆっくり動かす（払いの勢いを付けない）。 */
        fun drag(fromX: Float, fromY: Float, toX: Float, toY: Float) {
            root().performTouchInput {
                down(origin + Offset(fromX, fromY))
                repeat(10) { moveBy(Offset(toX - fromX, toY - fromY) / 10f) }
                repeat(5) { moveBy(Offset.Zero) }
                up()
            }
            rule.waitForIdle()
        }

        /** 読み上げの操作（[label] を含むもの）。 */
        fun customAction(text: String, label: String) {
            val node = find(hasText(text).and(SemanticsMatcher.keyIsDefined(SemanticsActions.CustomActions))).fetchSemanticsNode()
            rule.runOnUiThread { node.config[SemanticsActions.CustomActions].first { label in it.label }.action() }
        }
    }

    private fun root() = rule.onAllNodes(isRoot()).onFirst()

    private fun show(cells: List<Cell>) {
        rule.runOnUiThread {
            activity.get().setContentView(
                ComposeView(activity.get()).apply { setContent { Box(Modifier.fillMaxSize()) { cells.forEach { it.Content() } } } },
            )
        }
        rule.settleFrames()
    }

    /** 今出ているもの（升ごと、ノードごとに 1 行）を [Cell.before] に、絵を [Cell.drawn] に覚える。 */
    private fun look(cells: List<Cell>) {
        val nodes = rule.onAllNodes(SemanticsMatcher("すべて") { true }, useUnmergedTree = true).fetchSemanticsNodes()
        val dialogs = ShadowDialog.getShownDialogs().filter(Dialog::isShowing).map { "ダイアログ ${it.javaClass.simpleName}" }
        val image = if (cells.any { it.row.picture }) root().captureToImage().asAndroidBitmap() else null
        for (cell in cells) {
            cell.before = nodes.filter(cell::has).mapNotNull(::line) + if (cell.row.alone) dialogs else emptyList()
            if (image != null && cell.row.picture) {
                val pixels = IntArray(CELL * CELL)
                image.getPixels(pixels, 0, CELL, cell.place.left.toInt(), cell.place.top.toInt(), CELL, CELL)
                cell.drawn = pixels.contentHashCode()
            }
        }
    }

    private fun line(node: SemanticsNode): String? {
        val config = node.config
        val values = SHOWN.mapNotNull { key -> config.getOrNull(key)?.let { "${key.name}=$it" } } +
            SCROLLS.mapNotNull { key -> config.getOrNull(key)?.let { "${key.name}=${it.value().toInt()}" } }
        val at = node.boundsInWindow
        // 窓の外の物（一覧が先に作った行など）は、出ていないので比べない。
        if (values.isEmpty() || at.isEmpty) return null
        return values.joinToString(" ") + " @${at.left.toInt()},${at.top.toInt()},${at.right.toInt()},${at.bottom.toInt()}"
    }

    /**
     * 位置と、幅で変わる横のスクロールの量（ページの番号は、出ている文字で分かる）を除いた値。言語を変えたとき（`language`）は、
     * 端末の言語で変わる読み上げの名前・様子も除く。
     */
    private fun values(op: StateKeptOp, line: String): String {
        val value = line.substringBeforeLast(" @").replace(HORIZONTAL, "HorizontalScroll")
        return if (op.name == "language") value.replace(SPOKEN, "") else value
    }

    private var portrait = true

    private fun recreate(cells: List<Cell>) {
        rule.runOnUiThread { activity.recreate() }
        show(cells)
    }

    /** アプリが裏にいる間に OS がプロセスを終わらせ、開き直したとき：残るのは、保存した状態を書き出したバイト列だけ。 */
    private fun restartProcess(cells: List<Cell>) {
        val saved = Bundle()
        rule.runOnUiThread { activity.pause().stop().saveInstanceState(saved).destroy() }
        val parcel = Parcel.obtain()
        saved.writeToParcel(parcel, 0)
        val bytes = parcel.marshall()
        parcel.recycle()
        val read = Parcel.obtain()
        read.unmarshall(bytes, 0, bytes.size)
        read.setDataPosition(0)
        val restored = requireNotNull(Bundle.CREATOR.createFromParcel(read))
        restored.classLoader = javaClass.classLoader
        read.recycle()
        // rule.waitForIdle は、出ている画面が無いと 2 秒待つ。
        rule.runOnUiThread { shadowOf(Looper.getMainLooper()).idle() }
        // 終わったプロセスで走ったものは、新しいプロセスには関係ない。
        cells.forEach { it.log.clear() }
        activity = Robolectric.buildActivity(ComponentActivity::class.java)
        rule.runOnUiThread { activity.setup(restored) }
        show(cells)
    }

    /** 端末の設定・窓の大きさを変える（[changed] が偽なら元に戻す）。 */
    private fun configure(op: StateKeptOp, cells: List<Cell>, changed: Boolean) {
        when (op.name) {
            "fontScale" -> RuntimeEnvironment.setFontScale(if (changed) 1.3f else 1f)
            "language" -> {
                RuntimeEnvironment.setQualifiers(if (changed) "+en-rUS" else "+ja-rJP")
                language = if (changed) "en-US" else "ja-JP"
            }
            else -> width = if (changed) NARROW else CELL
        }
        if (op.name == "resizeInPlace") rule.settleFrames() else recreate(cells)
    }

    /** 画面は正方形なので、向きが変わっても配置は変わらない。 */
    private fun rotate(cells: List<Cell>) {
        portrait = !portrait
        RuntimeEnvironment.setQualifiers(if (portrait) "+port" else "+land")
        recreate(cells)
    }

    private fun navigate(cells: List<Cell>, change: (SduiNavigator) -> Unit) {
        rule.runOnUiThread { cells.forEach { it.navigator?.let(change) } }
        rule.settleFrames()
    }

    /** 上に開いた画面を閉じる。開いていなければ、操作が何も確かめていないので失敗にする。 */
    private fun goBack(op: StateKeptOp, cells: List<Cell>) {
        assertEquals("${op.label}：ほかの画面が開いていない", cells.size, rule.onAllNodes(hasText("別の画面")).fetchSemanticsNodes().size)
        navigate(cells) { it.back() }
    }

    private fun apply(op: StateKeptOp, cells: List<Cell>) {
        when (op.name) {
            "rotate" -> rotate(cells)
            "dark" -> {
                RuntimeEnvironment.setQualifiers("+night")
                recreate(cells)
            }
            "background" -> {
                rule.runOnUiThread { activity.pause().stop() }
                rule.runOnUiThread { activity.restart().start().resume() }
                rule.settleFrames()
            }
            "process" -> restartProcess(cells)
            "fontScale", "language", "resize", "resizeInPlace" -> configure(op, cells, changed = false)
            "modal", "coveredRotate", "coveredProcess" -> {
                navigate(cells) { it.navigate("other", presentation = MODAL) }
                if (op.name == "coveredRotate") rotate(cells)
                if (op.name == "coveredProcess") restartProcess(cells)
                goBack(op, cells)
            }
            "return", "awayRotate", "awayProcess" -> {
                navigate(cells) { it.navigate("other") }
                if (op.name == "awayRotate") rotate(cells)
                if (op.name == "awayProcess") restartProcess(cells)
                goBack(op, cells)
            }
            else -> throw AssertionError("知らない操作：${op.name}")
        }
    }

    /** 触った状態で出す。触っても何も変わらなければ、行が何も確かめていないので失敗にする。 */
    private fun open(cells: List<Cell>) {
        show(cells)
        look(cells)
        val untouched = cells.map { it.before to it.drawn }
        cells.forEach { it.untouched = it.before }
        for (cell in cells) {
            runCatching { cell.row.touch(cell) }.onFailure { failures += "${cell.row.name}：触れない（$it）" }
            rule.settleFrames()
        }
        look(cells)
        cells.zip(untouched).filter { (cell, was) -> !cell.row.untouched && was == cell.before to cell.drawn }.forEach { (cell, _) ->
            failures += "${cell.row.name}：触っても何も変わらない（行が何も確かめていない）\n    ${cell.before.joinToString("\n    ")}"
        }
        for (cell in cells) {
            val text = cell.row.shows ?: continue
            if (cell.before.none { text in it }) failures += "${cell.row.name}：触った後に「$text」が出ない\n    ${cell.before.joinToString("\n    ")}"
        }
    }

    /** 変わってよい操作の後も残るはずの文字：触る前から出ていたものと入力した文字。重ねた窓を開かない行では、出ていた文字の全部。 */
    private fun lasting(cell: Cell, before: List<String>): Set<String> {
        val texts = { lines: List<String> -> lines.flatMap { line -> TEXTS.findAll(line).map { it.value } }.toSet() }
        val shown = texts(before)
        return if (cell.row.popup) shown intersect texts(cell.untouched) else shown
    }

    /** [op] をかけて、升ごとに前と比べる。 */
    private fun check(op: StateKeptOp, cells: List<Cell>) {
        val before = cells.map { it.before to it.drawn }
        cells.forEach { it.log.clear() }
        if (op.reshapes) {
            // 変えている間は、位置と大きさ以外（値）が同じこと。
            configure(op, cells, changed = true)
            look(cells)
            if (op.name != "language" && cells.size > 1 && cells.zip(before).all { (cell, was) -> cell.before == was.first }) {
                failures += "${op.label}：何も変わらない（操作が効いていない）"
            }
            for ((cell, was) in cells.zip(before)) {
                if (op.name in cell.row.differs) continue
                val values = was.first.map { values(op, it) }
                val now = cell.before.map { values(op, it) }
                val differences = (values - now.toSet()).map { "消えた：$it" } + (now - values.toSet()).map { "増えた：$it" }
                if (differences.isNotEmpty()) failures += "${cell.row.name} × ${op.label}（変えている間）\n    " + differences.joinToString("\n    ")
            }
        }
        apply(op, cells)
        look(cells)
        for ((cell, was) in cells.zip(before)) {
            val differences = mutableListOf<String>()
            if (op.name !in cell.row.differs) {
                (was.first - cell.before.toSet()).forEach { differences += "消えた：$it" }
                (cell.before - was.first.toSet()).forEach { differences += "増えた：$it" }
                // 明暗が変わると色が変わるので、絵は比べない。
                if (op.name != "dark" && differences.isEmpty() && was.second != cell.drawn) differences += "絵が違う"
            } else {
                (lasting(cell, was.first) - lasting(cell, cell.before)).forEach { differences += "文字が消えた：$it" }
            }
            cell.log.filterNot(op.fires::contains).forEach { differences += "走った：$it" }
            val appeared = cell.log.count { it == "onAppear" }
            val expected = (op.leaves || op.restarts) && "\"onAppear\"" in cell.row.screen.canonicalJson
            if ((op.leaves && appeared != cell.log.count { it == "onDisappear" }) || (expected && appeared == 0)) differences += "出入りの数が合わない：${cell.log}"
            if (differences.isNotEmpty()) failures += "${cell.row.name} × ${op.label}\n    " + differences.joinToString("\n    ")
        }
    }

    @Test
    fun everyComponentKeepsItsStateAndDoesNotRunEventsAgain() {
        var index = 0
        val together = StateKeptTable.rows.filterNot { it.alone }.map { Cell(it, index++) }
        assertTrue("升目に入らない", together.size <= COLUMNS * COLUMNS)
        open(together)
        StateKeptTable.ops.forEach { check(it, together) }
        for (row in StateKeptTable.rows.filter { it.alone }) {
            RuntimeEnvironment.setQualifiers("+notnight")
            // 変わってよい操作（閉じる・離れる）は、後の操作が何も確かめなくならないように最後にかける。
            val cell = listOf(Cell(row, index++, at = 0))
            open(cell)
            StateKeptTable.ops.sortedBy { it.name in row.differs }.forEach { check(it, cell) }
        }
        assertEquals("", failures.joinToString("\n"))
    }

    /** 能力表の部品は、どれも表のどれかの行に出てくる（部品を足して表に足し忘れると赤になる）。 */
    @Test
    fun everyComponentIsInTheTable() {
        val used = mutableSetOf<String>()
        fun collect(value: JsonValue) {
            value.objectValue?.let { fields ->
                fields["type"]?.stringValue?.let(used::add)
                fields.values.forEach(::collect)
            }
            value.arrayValue?.forEach(::collect)
        }
        StateKeptTable.rows.forEach { collect(it.screen) }
        assertEquals("schema/samples/state-kept/table.json に行を足す", emptyList<String>(), StateKeptTable.components.filterNot(used::contains))
    }

    private companion object {
        /** 升の一辺（dp。密度は 1）と、横に並べる数。 */
        const val CELL = 400
        const val NARROW = 320
        val SPOKEN = Regex(" ?(StateDescription|ContentDescription)=(\\[.*?\\]|\\S+( below)?)")
        val TEXTS = Regex("(Text|EditableText)=(\\[.*?]|\\S*)")
        val HORIZONTAL = Regex("HorizontalScrollAxisRange=\\d+")
        const val COLUMNS = 5
        val OTHER = SduiDocument.parse("""{"version": 1, "body": {"type": "text", "props": {"text": "別の画面"}}}""")
        val MODAL = SduiPresentation.Modal()
        val SCROLLS = listOf(SemanticsProperties.VerticalScrollAxisRange, SemanticsProperties.HorizontalScrollAxisRange)

        /** 比べる値。 */
        val SHOWN = listOf(
            SemanticsProperties.Text,
            SemanticsProperties.EditableText,
            SemanticsProperties.TextSelectionRange,
            SemanticsProperties.Focused,
            SemanticsProperties.ToggleableState,
            SemanticsProperties.Selected,
            SemanticsProperties.StateDescription,
            SemanticsProperties.ContentDescription,
            SemanticsProperties.ProgressBarRangeInfo,
        )
    }
}
