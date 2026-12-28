package io.github.flockstead.sdui.compose.navigation

import androidx.activity.ComponentActivity
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.platform.ComposeView
import androidx.compose.ui.test.junit4.createEmptyComposeRule
import io.github.flockstead.sdui.compose.SduiConfiguration
import io.github.flockstead.sdui.compose.SduiView
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.action.SduiActionHandler
import io.github.flockstead.sdui.core.action.SduiActionResult
import io.github.flockstead.sdui.core.action.SduiDataFetcher
import io.github.flockstead.sdui.core.document.SduiAction
import io.github.flockstead.sdui.core.document.SduiAppDocument
import io.github.flockstead.sdui.core.document.SduiDocument
import io.github.flockstead.sdui.core.document.SduiPresentation
import kotlinx.coroutines.awaitCancellation
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowLooper
import java.util.concurrent.TimeUnit

/**
 * 画面を開く・閉じる・タブを移る・回転する・アプリを裏に回す操作を組み合わせて、画面の出入りと定期の取得し直し、残っている画面を
 * 共有の表（`schema/samples/screen-life/walks.json`）と比べる。iOS は `ScreenLifeTests` が同じ表を読む。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w400dp-h800dp-mdpi")
class SduiScreenLifeTest {
    @get:Rule
    val rule = createEmptyComposeRule()

    private val activity = Robolectric.buildActivity(ComponentActivity::class.java).setup()
    private val log = mutableListOf<String>()
    private val fetches = mutableListOf<String>()

    /** 過ぎている締め切りの `onExpire` が走った画面（画面ごとに、出ている間の 1 回だけ。仕様 1.1 節）。 */
    private val expiries = mutableListOf<String>()
    private var navigator: SduiNavigator? = null

    /** 最後に描いた画面のもの（開く操作・タブの移動は、どのタブのものからでも選んでいるタブに当たる）。 */
    private var latest: SduiNavigator? = null
    private var opened = 0

    /** 取得に返事をするか。しなければ、続いている取得の画面を [loading] に持つ。 */
    private var answers = true
    private val loading = mutableListOf<String>()
    private var portrait = true
    private var isFront = true
    private var turned = false

    @After
    fun close() {
        activity.close()
    }

    @Test
    fun screensLiveAsInTheTable() = check("deep")

    @Test
    fun screensLiveAsInTheTableAfterRecreation() = check("turns")

    /** 返事の来ない取得は、出ている画面の分だけが続く。隠れたら・閉じたら取り消し、出直したら読み直す（仕様 11 節）。 */
    @Test
    fun onlyShownScreensKeepLoading() = check("deep", answers = false)

    @Test
    fun onlyShownScreensKeepLoadingAfterRecreation() = check("turns", answers = false)

    /** 画面ごとの中にホストを置いても、タブごと外側の画面の中に置いても同じ。 */
    @Test
    fun screensInNestedHostsLiveAsInTheTable() = check("turns", place = Place.INNER)

    @Test
    fun screensUnderAnOuterHostLiveAsInTheTable() = check("turns", place = Place.OUTER)

    /** 閉じてすぐ（描く前に）回転しても、閉じた画面を残さない。選んでいないタブは、回転の後に開くまで描かない。 */
    @Test
    fun aScreenClosedRightBeforeRecreationIsNotKept() {
        show()
        apply("push")
        rule.runOnUiThread {
            requireNotNull(latest).navigate("t", presentation = SduiPresentation.Root)
            activity.recreate()
        }
        afterRecreation()
        assertEquals("最初の画面と、別のタブの画面", 2, models())
    }

    /** ホストを入れ子にする所（INNER は画面ごとの中、OUTER はタブごと外側の画面の中）。 */
    private enum class Place { NONE, INNER, OUTER }

    private var place = Place.NONE

    private fun check(walk: String, answers: Boolean = true, place: Place = Place.NONE) {
        this.place = place
        this.answers = answers
        val steps = requireNotNull(sampleTable("screen-life/walks.json")[walk]?.arrayValue)
        show()
        assertEquals(listOf("0 in"), log)
        val shown = mutableSetOf("0")
        val entered = mutableSetOf("0")
        val failures = mutableListOf<String>()
        for ((index, step) in steps.withIndex()) {
            fun names(key: String) = step[key]?.arrayValue?.map { it.stringValue.orEmpty() }
            log.clear()
            fetches.clear()
            apply(step["op"]?.stringValue.orEmpty())
            val problems = mutableListOf<String>()
            val expected = (names("in").orEmpty().map { "$it in" } + names("out").orEmpty().map { "$it out" }).sorted()
            if (log.sorted() != expected) problems += "出入りが $expected のはずが $log"
            shown += names("in").orEmpty()
            entered += names("in").orEmpty()
            if (expiries.sorted() != entered.sorted()) problems += "締め切りは $entered の 1 回ずつのはずが $expiries"
            shown -= names("out").orEmpty().toSet()
            if (!answers) {
                if (loading.sorted() != shown.sorted()) problems += "取得を続けるのは $shown のはずが $loading"
                if (fetches.sorted() != names("in").orEmpty()) problems += "読み始めるのは ${names("in").orEmpty()} のはずが $fetches"
            }
            names("refreshes")?.takeIf { answers }?.let { if (fetches.sorted() != it) problems += "取得し直すのは $it のはずが $fetches" }
            names("kept")?.let { if (models() != it.size) problems += "残る画面は $it のはずが ${models()} 個" }
            if (problems.isNotEmpty()) {
                val way = steps.subList((index - 6).coerceAtLeast(0), index + 1).joinToString(" ") { it["op"]?.stringValue.orEmpty() }
                failures += "#$index …$way：${problems.joinToString("、")}"
            }
            if (failures.size >= 20) break
        }
        assertEquals("", failures.joinToString("\n"))
    }

    /** Activity に残っている画面のモデルの数。 */
    private fun models(): Int {
        fun field(target: Any, name: (java.lang.reflect.Field) -> Boolean) =
            target.javaClass.declaredFields.first(name).apply { isAccessible = true }.get(target) as Map<*, *>
        val owners = field(activity.get().viewModelStore) { Map::class.java.isAssignableFrom(it.type) }
        val holder = requireNotNull(owners["io.github.flockstead.sdui.models"])
        return field(holder) { it.name == "models" }.size
    }

    private fun screen(name: String) = SduiDocument.parse(
        """
        {"version": 1, "navigation": {"title": "題"}, "data": {"d": {"request": {"screen": "$name"}, "refreshInterval": 60}},
         "body": {"type": "text", "props": {"text": "画面$name"},
          "expiresAt": 0, "onExpire": {"type": "track", "name": "$name", "params": {"expired": true}},
          "onAppear": {"type": "track", "name": "$name in"}, "onDisappear": {"type": "track", "name": "$name out"}}}
        """,
    )

    private fun show() {
        rule.runOnUiThread {
            activity.get().setContentView(
                ComposeView(activity.get()).apply {
                    setContent {
                        SduiConfiguration(
                            actionHandler = remember {
                                SduiActionHandler { action ->
                                    (action as? SduiAction.Track)?.let {
                                        val expired = it.params["expired"]?.boolValue == true
                                        (if (expired) expiries else log) += it.name.stringValue.orEmpty()
                                    }
                                    SduiActionResult.Handled()
                                }
                            },
                            dataFetcher = remember {
                                SduiDataFetcher { request ->
                                    fetch(request["screen"]?.stringValue.orEmpty())
                                }
                            },
                        ) {
                            if (place == Place.OUTER) SduiNavigationHost(root = "outer") { _, _ -> Tabs() } else Tabs()
                        }
                    }
                },
            )
        }
        settle()
    }

    @Composable
    private fun Tabs() = SduiTabHost(APP) { entry, nav ->
        // 閉じる操作は、画面を積むタブの履歴にかける。
        if (entry.route != "t") navigator = nav
        latest = nav
        if (place == Place.INNER) {
            SduiNavigationHost(root = entry.route) { inner, _ -> SduiView(remember(inner.id) { screen(inner.route) }) }
        } else {
            SduiView(remember(entry.id, entry.route) { screen(entry.route) })
        }
    }

    private suspend fun fetch(screen: String): JsonValue {
        fetches += screen
        if (answers) return JsonValue.Null
        loading += screen
        try {
            awaitCancellation()
        } finally {
            loading -= screen
        }
    }

    private fun apply(op: String) {
        when (op) {
            "background" -> isFront = false
            "foreground" -> isFront = true
        }
        when (op) {
            "wait" -> ShadowLooper.idleMainLooper(61, TimeUnit.SECONDS)
            "background" -> rule.runOnUiThread { activity.pause().stop() }
            "foreground" -> {
                // 戻すのと作り直しの間に描かないよう、同じ順番の中で続ける。
                if (turned) turn()
                rule.runOnUiThread {
                    activity.restart().start().resume()
                    if (turned) activity.recreate()
                }
                if (turned) afterRecreation()
            }
            // 裏にいる間の回転では、OS は前面に戻るときに Activity を作り直す。
            "rotate" -> {
                turned = true
                if (isFront) {
                    turn()
                    rule.runOnUiThread { activity.recreate() }
                    afterRecreation()
                }
            }
            else -> rule.runOnUiThread {
                val nav = requireNotNull(if (op == "back" || op == "dismiss") navigator else latest)
                when (op) {
                    "push" -> nav.navigate("${++opened}")
                    "modal" -> nav.navigate("${++opened}", presentation = SduiPresentation.Modal())
                    "sheet" -> nav.navigate("${++opened}", presentation = SduiPresentation.Sheet())
                    "back" -> nav.back()
                    "dismiss" -> nav.dismiss()
                    "tabA" -> nav.navigate("0", presentation = SduiPresentation.Root)
                    "tabB" -> nav.navigate("t", presentation = SduiPresentation.Root)
                    else -> throw AssertionError("知らない操作：$op")
                }
            }
        }
        settle()
    }

    private fun turn() {
        portrait = !portrait
        RuntimeEnvironment.setQualifiers(if (portrait) "+port" else "+land")
    }

    private fun afterRecreation() {
        turned = false
        show()
        // 作り直した後に開いていないタブの画面は、少し待ってから消えたことにする。
        ShadowLooper.idleMainLooper(6, TimeUnit.SECONDS)
    }

    private fun settle() {
        if (!isFront) {
            // 裏では描かないので、waitForIdle は時間切れまで待ってしまう。
            repeat(3) { ShadowLooper.idleMainLooper() }
            return
        }
        rule.waitForIdle()
        repeat(4) {
            rule.mainClock.advanceTimeByFrame()
            rule.waitForIdle()
        }
    }

    private companion object {
        val APP = SduiAppDocument.parse(
            """{"version": 1, "tabs": [{"id": "a", "label": "A", "icon": "house", "route": "0"}, {"id": "b", "label": "B", "icon": "house", "route": "t"}]}""",
        )
    }
}
