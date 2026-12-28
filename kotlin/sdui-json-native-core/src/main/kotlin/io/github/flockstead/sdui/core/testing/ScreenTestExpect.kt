package io.github.flockstead.sdui.core.testing

import io.github.flockstead.sdui.core.JsonPath
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.SduiStore
import io.github.flockstead.sdui.core.expression.SduiScope
import io.github.flockstead.sdui.core.expression.SduiTemplate
import io.github.flockstead.sdui.core.testing.SduiScreenTestFailure.Check

/**
 * 手順の `expect` を確かめる。渡った [calls]・[requests] は、前の `expect` が比べ終えた続きから比べる。
 * 指したノードは [context] が引き、足りないものは確かめの種類ごとの失敗にする。
 */
internal class ScreenTestExpect(
    private val context: ScreenTestContext,
    private val calls: List<JsonValue>,
    private val requests: List<JsonValue>,
) {
    /** 前の `actions`・`requests` の確かめまでに比べ終えた数。 */
    private var seenCalls = 0
    private var seenRequests = 0

    /** [expect] を state → visible → hidden → enabled → disabled → text → props → actions → requests → issues の順に確かめる。 */
    fun check(expect: Map<String, JsonValue>, fail: ScreenTestFail) {
        for (key in expect.keys.sorted()) if (key !in KEYS) fail(Check.STEP, "", "expect に知らないキー $key")
        val scope = context.scope()
        expect["state"]?.let { checkState(it, fail) }
        for (check in listOf(Check.VISIBLE, Check.HIDDEN)) checkShown(expect, check, scope, fail)
        for (check in listOf(Check.ENABLED, Check.DISABLED)) checkEnabled(expect, check, scope, fail)
        expect["text"]?.let { checkText(it, scope, fail) }
        expect["props"]?.let { checkProps(it, scope, fail) }
        expect["actions"]?.let { seenCalls = checkRecorded(it, Check.ACTIONS, "アクション", calls, seenCalls, fail) }
        expect["requests"]?.let { seenRequests = checkRecorded(it, Check.REQUESTS, "取得", requests, seenRequests, fail) }
        expect["issues"]?.let { checkIssues(it, fail) }
    }

    private fun checkState(want: JsonValue, fail: ScreenTestFail) {
        if (want !is JsonValue.Object) return fail(Check.STEP, "", "expect.state はオブジェクトで書く")
        compare(want, context.store.value(JsonPath.of(SduiStore.STATE_SCOPE)), "state") { path, message -> fail(Check.STATE, path, message) }
    }

    private fun checkShown(expect: Map<String, JsonValue>, check: Check, scope: SduiScope, fail: ScreenTestFail) {
        for (id in expectedIds(expect, check, fail)) {
            val shown = when (val target = context.lookup(id, check, fail) ?: continue) {
                is ScreenTestTarget.Node -> target.locals(scope) != null
                is ScreenTestTarget.Bar -> target.shown
            }
            if (check == Check.VISIBLE && !shown) fail(check, id, "$id が出ていない")
            if (check == Check.HIDDEN && shown) fail(check, id, "$id が出ている")
        }
    }

    private fun checkEnabled(expect: Map<String, JsonValue>, check: Check, scope: SduiScope, fail: ScreenTestFail) {
        for (id in expectedIds(expect, check, fail)) {
            // バーのボタン・検索欄は disabled を持たない。出ていないノードも props を評価して見る（text と同じ）。
            val disabled = when (val target = context.lookup(id, check, fail) ?: continue) {
                is ScreenTestTarget.Bar -> false
                is ScreenTestTarget.Node -> (target.propsOrFail(id, check, scope, fail) ?: continue)["disabled"] == JsonValue.Bool(true)
            }
            if (check == Check.ENABLED && disabled) fail(check, id, "$id は disabled")
            if (check == Check.DISABLED && !disabled) fail(check, id, "$id は disabled でない")
        }
    }

    private fun checkText(value: JsonValue, scope: SduiScope, fail: ScreenTestFail) {
        val map = value.objectValue ?: return fail(Check.STEP, "", "expect.text は id → 文字 のオブジェクトで書く")
        for (id in map.keys.sorted()) {
            val raw = when (val target = context.lookup(id, Check.TEXT, fail) ?: continue) {
                is ScreenTestTarget.Node -> screenTestText(target.found.node.type, target.propsOrFail(id, Check.TEXT, scope, fail) ?: continue)
                // バーのボタンは文字（label）、検索欄は入っている文字（bind の値）。
                is ScreenTestTarget.Bar -> target.label?.evaluate(scope, null) ?: target.bind?.let { context.store.value(it) } ?: JsonValue.Null
            }
            // 描くときと同じく、数値・bool は `${}` の埋め込みと同じ文字にして比べる（`"${state.qty}"` は `"1"` と出る）。
            val actual = if (raw is JsonValue.Number || raw is JsonValue.Bool) JsonValue.Str(SduiTemplate.embed(raw)) else raw
            val want = map.getValue(id)
            if (!actual.strictlyEquals(want)) fail(Check.TEXT, id, "$id の文字は ${want.canonicalJson} のはずが ${actual.canonicalJson}")
        }
    }

    /** text と同じく、出ていないノードも評価して比べる。値は評価したまま（文字にしない）で部分一致。 */
    private fun checkProps(value: JsonValue, scope: SduiScope, fail: ScreenTestFail) {
        val map = value.objectValue
        if (map == null || map.values.any { it !is JsonValue.Object }) return fail(Check.STEP, "", "expect.props は id → props のオブジェクトで書く")
        for (id in map.keys.sorted()) {
            val target = context.lookup(id, Check.PROPS, fail) ?: continue
            if (target !is ScreenTestTarget.Node) {
                fail(Check.PROPS, id, "$id はナビゲーションのバーのボタン・検索欄で、props を比べられない（text で確かめる）")
                continue
            }
            val props = target.propsOrFail(id, Check.PROPS, scope, fail) ?: continue
            compare(map.getValue(id), JsonValue.Object(props), id) { path, message -> fail(Check.PROPS, path, message) }
        }
    }

    /** 記録 [all] の [seen] 個より後を、書いてある並びと比べる。比べ終えた数を返す（読めない書き方なら比べず [seen] のまま）。 */
    private fun checkRecorded(value: JsonValue, check: Check, what: String, all: List<JsonValue>, seen: Int, fail: ScreenTestFail): Int {
        val want = value.arrayValue
        if (want == null) {
            fail(Check.STEP, "", "expect.${check.rawValue} は配列で書く")
            return seen
        }
        val got = all.drop(seen)
        if (want.size != got.size || want.indices.any { !contains(got[it], want[it]) }) {
            fail(check, "", "${what}は ${JsonValue.Array(want).canonicalJson} のはずが ${JsonValue.Array(got).canonicalJson}")
        }
        return all.size
    }

    private fun checkIssues(value: JsonValue, fail: ScreenTestFail) {
        val want = value.arrayValue?.map { it.stringValue }
        if (want == null || null in want) return fail(Check.STEP, "", "expect.issues は報告の種類の配列で書く")
        val got = context.issues.map { it.code.rawValue }
        if (want != got) fail(Check.ISSUES, "", "報告は $want のはずが $got")
    }

    /** `expect.<visible・hidden・enabled・disabled>` の id。書いていなければ空、id の配列でなければ報告して空。 */
    private fun expectedIds(expect: Map<String, JsonValue>, check: Check, fail: ScreenTestFail): List<String> {
        val written = expect[check.rawValue] ?: return emptyList()
        val ids = written.arrayValue?.map { it.stringValue }
        if (ids != null && null !in ids) return ids.filterNotNull()
        fail(Check.STEP, "", "expect.${check.rawValue} は id の配列で書く")
        return emptyList()
    }

    /** 出ていなくても評価した props。項目が無ければ [check] の失敗にして `null`。 */
    private fun ScreenTestTarget.Node.propsOrFail(id: String, check: Check, scope: SduiScope, fail: ScreenTestFail): Map<String, JsonValue>? =
        props(scope) ?: null.also { fail(check, id, "$id の項目が無い") }

    /** [want] のキーが [actual] にすべてあり同じか（オブジェクトは入れ子まで部分一致、無いキーは `null`、ほかは同じ値）。キーは UTF-16 の順に見る。 */
    private fun compare(want: JsonValue, actual: JsonValue, path: String, fail: (String, String) -> Unit) {
        if (want is JsonValue.Object && actual is JsonValue.Object) {
            for (key in want.fields.keys.sorted()) compare(want.fields.getValue(key), actual.fields[key] ?: JsonValue.Null, "$path.$key", fail)
        } else if (!actual.strictlyEquals(want)) {
            fail(path, "$path は ${want.canonicalJson} のはずが ${actual.canonicalJson}")
        }
    }

    private fun contains(actual: JsonValue, want: JsonValue): Boolean {
        if (want is JsonValue.Object && actual is JsonValue.Object) {
            return want.fields.all { (key, value) -> contains(actual.fields[key] ?: JsonValue.Null, value) }
        }
        return actual.strictlyEquals(want)
    }

    private companion object {
        val KEYS = setOf("state", "visible", "hidden", "enabled", "disabled", "text", "props", "actions", "requests", "issues")
    }
}
