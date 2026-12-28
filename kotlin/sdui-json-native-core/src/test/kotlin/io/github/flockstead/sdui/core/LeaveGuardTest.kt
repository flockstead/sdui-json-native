package io.github.flockstead.sdui.core

import io.github.flockstead.sdui.core.document.SduiLeaveGuard
import io.github.flockstead.sdui.core.document.SduiNavigationBar
import io.github.flockstead.sdui.core.document.SduiNavigationStack
import io.github.flockstead.sdui.core.document.SduiPresentation
import io.github.flockstead.sdui.core.document.SduiSheet
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlin.test.fail

/**
 * `schema/samples/leave/walks.json`。Swift 側（`LeaveGuardTests`）と同じ表・同じ判定。画面の配管が本当にこの判定を通すかは、
 * 画面のテスト（`SduiLeaveWalkTest`、Swift は `SduiNavigationHostTests`）が同じ表で確かめる。
 */
class LeaveGuardTest {
    private var stack = SduiNavigationStack("home")
    private var guard = SduiLeaveGuard()

    @Test
    fun walks() {
        val cases = Samples.files("leave").flatMap { Samples.rows(it) }
        assertTrue(cases.size > 10, "leave tables are missing")
        for (case in cases) {
            val name = case["name"]?.stringValue ?: fail("name")
            stack = SduiNavigationStack("home")
            guard = SduiLeaveGuard()
            for (step in case["steps"]?.arrayValue ?: fail("$name: steps")) {
                val operation = step["do"]?.arrayValue ?: fail("$name: do")
                run(operation)
                guard = guard.keeping(stack.entries.map { it.id }.toSet())
                val at = "$name: ${operation.map { it.canonicalJson }}"
                assertEquals(step["stack"]?.arrayValue?.map { it.stringValue }, stack.entries.map { it.route }, at)
                assertEquals(step["asks"]?.stringValue, guard.asking?.confirm?.title, at)
            }
        }
    }

    /** 保存して戻すと、画面ごとの確認が戻る。確かめている途中のものは戻さない。 */
    @Test
    fun savedAndRestored() {
        val stack = SduiNavigationStack("home").push("a")?.push("b") ?: fail("push")
        val (_, a, b) = stack.entries.map { it.id }
        val guard = SduiLeaveGuard()
            .setting(a, SduiNavigationBar.ConfirmLeave("題❤️\"", null, "破棄", "続ける"))
            .setting(b, SduiNavigationBar.ConfirmLeave("か\u3099", "説明\n2 行目", "破棄", "続ける"))
        val saved = (guard.askingToClose(a, stack) ?: fail("asking")).saved ?: fail("saved")
        assertEquals(guard, SduiLeaveGuard.restored(saved))
        assertNull(SduiLeaveGuard().saved)
        for (broken in listOf("{", """{"1": ["題"]}""", """{"x": ["題", null, "破棄", "続ける"]}""", """{"2": 3}""")) {
            assertFailsWith<JsonValueParseException>(broken) { SduiLeaveGuard.restored(broken) }
        }
    }

    /** 最初の画面は閉じられないので確かめない。履歴から消えた画面の確認は捨てる。 */
    @Test
    fun theFirstScreenAndClosedScreens() {
        val confirm = SduiNavigationBar.ConfirmLeave("題", null, "破棄", "続ける")
        val all = SduiLeaveGuard().setting(0, confirm).setting(1, confirm)
        assertNull(all.askingToClose(0, checkNotNull(stack.push("a"))))
        val kept = all.keeping(setOf(0))
        assertEquals(confirm, kept.confirm(0))
        assertNull(kept.confirm(1))
    }

    private fun run(operation: List<JsonValue>) {
        val route = operation.getOrNull(1)?.stringValue.orEmpty()
        val top = stack.entries.last().id
        when (val name = operation.first().stringValue) {
            "open" -> stack = stack.navigate(route, presentation = presentation(operation[2].stringValue)) ?: fail("open")
            "confirm" -> {
                val entry = stack.entries.last { it.route == route }
                val confirm = SduiNavigationBar.ConfirmLeave(route, null, "破棄", "続ける")
                guard = guard.setting(entry.id, confirm.takeIf { operation[2].boolValue == true })
            }
            "button" -> close(top)
            "sheetDown" -> close(stack.layers.last().first().id)
            "systemBack" -> close(if (stack.sheetLayers.size > 1) stack.sheetLayers.last().first().id else top)
            "history" -> close(stack.entries[(operation[1].numberValue ?: fail("history")).toInt() + 1].id)
            "reselect" -> {
                val asked = guard.askingToReturn(stack)
                if (asked != null) guard = asked else stack = stack.popTo(stack.entries.first().id) ?: stack
            }
            "back" -> stack = stack.back() ?: fail("back")
            "stay" -> guard = guard.answered()
            "leave" -> {
                stack = stack.close(guard.asking?.id ?: fail("leave: nothing is asked")) ?: fail("leave")
                guard = guard.answered()
            }
            else -> fail("unknown operation: $name")
        }
    }

    /** 利用者の操作。確認が要れば出し、要らなければ閉じる。 */
    private fun close(id: Long) {
        val asked = guard.askingToClose(id, stack)
        if (asked != null) guard = asked else stack = stack.close(id) ?: stack
    }

    private fun presentation(name: String?): SduiPresentation = when (name) {
        "push" -> SduiPresentation.Push()
        "modal" -> SduiPresentation.Modal()
        "sheet" -> SduiPresentation.Sheet(SduiSheet.STANDARD)
        "root" -> SduiPresentation.Root
        else -> fail("unknown presentation: $name")
    }
}
