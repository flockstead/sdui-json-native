package io.github.flockstead.sdui.core.document

import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.JsonValueParseException
import io.github.flockstead.sdui.core.SduiRendererApi

/**
 * 離れる前の確認（`navigation.confirmLeave`。仕様 1.4 節）の判定。利用者の操作で画面を閉じる所は、どれもここで決める
 * （どの操作で確かめるかの表は `schema/samples/leave/walks.json`）。
 *
 * 覆われて描いていない画面の分も覚えておく（シートを払うと、下の画面ごと閉じるため）。値は変えられず、操作は変えた後のものを返す。
 */
@SduiRendererApi
@ConsistentCopyVisibility
public data class SduiLeaveGuard private constructor(
    /** 画面の `id` から、今出す確認（確かめる間だけ）。 */
    private val confirms: Map<Long, SduiNavigationBar.ConfirmLeave>,
    /** 確かめている途中のもの。 */
    val asking: Asking?,
) {
    /** どの画面にも確認が無いもの。 */
    public constructor() : this(emptyMap(), null)

    /** 確かめている途中のもの。[id] は、離れるなら閉じる画面（とその上）。[top] は、確かめ始めたときのいちばん上の画面。 */
    public data class Asking(val id: Long, val top: Long, val confirm: SduiNavigationBar.ConfirmLeave)

    /** [id] の画面が伝えた確認。無ければ `null`。 */
    public fun confirm(id: Long): SduiNavigationBar.ConfirmLeave? = confirms[id]

    /** [id] の画面の確認を [confirm] に替えたもの（`null` なら確かめない）。 */
    public fun setting(id: Long, confirm: SduiNavigationBar.ConfirmLeave?): SduiLeaveGuard = when {
        confirms[id] == confirm -> this
        confirm == null -> copy(confirms = confirms - id)
        else -> copy(confirms = confirms + (id to confirm))
    }

    /**
     * 履歴に残っている画面（[ids]）の分だけにしたもの。確かめている間にいちばん上の画面が替わったら
     * （閉じた・届いた URL が別の画面を開いた）、確認も消す（離れるを押して、後から開いた画面まで閉じないように）。
     */
    public fun keeping(ids: Set<Long>): SduiLeaveGuard =
        SduiLeaveGuard(confirms.filterKeys { it in ids }, asking?.takeIf { it.top == ids.maxOrNull() })

    /**
     * [id] の画面とその上を閉じる前に出す確認（閉じる画面のうち、いちばん上のもの）。無ければ `null`。
     * 最初の画面は閉じられないので、確かめない。
     */
    public fun confirmClosing(id: Long, stack: SduiNavigationStack): SduiNavigationBar.ConfirmLeave? {
        val at = stack.entries.indexOfFirst { it.id == id }
        if (at <= 0) return null
        return stack.entries.drop(at).asReversed().firstNotNullOfOrNull { confirms[it.id] }
    }

    /** [id] の画面とその上を閉じる前に確かめるなら、確認を出したもの。確認が要らなければ `null`（呼んだ側がすぐ閉じてよい）。 */
    public fun askingToClose(id: Long, stack: SduiNavigationStack): SduiLeaveGuard? =
        confirmClosing(id, stack)?.let { copy(asking = Asking(id, stack.entries.last().id, it)) }

    /** 選んでいるタブをもう一度押した（最初の画面の上を全部閉じる）ときの [askingToClose]。 */
    public fun askingToReturn(stack: SduiNavigationStack): SduiLeaveGuard? = stack.entries.getOrNull(1)?.let { askingToClose(it.id, stack) }

    /** 答えた後のもの（離れるなら、呼んだ側が [Asking.id] の画面を閉じる）。 */
    public fun answered(): SduiLeaveGuard = copy(asking = null)

    /**
     * 画面ごとの確認の、保存の形（JSON）。確認が無ければ `null`。アプリが終わらされて戻った後、覆われた画面は描くまで確認を
     * 伝えないので、履歴と一緒に保存する。確かめている途中のものは入れない。Swift の標準のホストは履歴を戻さないので、対応する
     * ものは無い。
     */
    public val saved: String?
        get() = JsonValue.Object(
            confirms.entries.associate { (id, c) ->
                id.toString() to JsonValue.Array(listOf(c.title, c.message, c.leave, c.stay).map { if (it == null) JsonValue.Null else JsonValue.Str(it) })
            },
        ).canonicalJson.takeIf { confirms.isNotEmpty() }

    public companion object {
        /** [saved] から戻したもの。読めない・形が違うなら [JsonValueParseException] を投げる。 */
        @Throws(JsonValueParseException::class)
        public fun restored(text: String): SduiLeaveGuard {
            fun JsonValue?.text() = this?.stringValue ?: throw JsonValueParseException("unexpected shape")
            val confirms = JsonValue.parse(text).objectValue.orEmpty().entries.associate { (id, saved) ->
                (id.toLongOrNull() ?: throw JsonValueParseException("unexpected id")) to
                    SduiNavigationBar.ConfirmLeave(saved[0].text(), saved[1]?.stringValue, saved[2].text(), saved[3].text())
            }
            return SduiLeaveGuard(confirms, null)
        }
    }
}
