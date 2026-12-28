package io.github.flockstead.sdui.core.document

import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.SduiRendererApi
import io.github.flockstead.sdui.core.action.SduiError

/**
 * 画面のドキュメント（JSON）を取得するときの状態と、その移り変わり（`docs/spec/screen-loading.md`）。
 *
 * 出来事（表示された・消えた・取得し直し・キャッシュを読み終えた・取得の結果）を受け取って状態を進め、
 * キャッシュの読み書き・取得の開始・取り消しの指示を返すだけの型です。取得とキャッシュはアプリが渡す実装で行い、
 * 指示どおりに呼ぶのはレンダラの側です。共有の表は `schema/samples/screen/load.json`。メインスレッドから呼んでください。
 *
 * 1 つの状態は 1 つの画面のリクエスト（キャッシュの鍵）に対応します。鍵が変わったら（ログイン・言語など）作り直してください。
 * ドキュメントはここでは読みません。キャッシュ・取得の結果は、パースできたものだけを渡します（[cacheLoaded]・[succeeded]）。
 *
 * @param maxAge キャッシュを新しいとみなす秒数。`null` なら、キャッシュを出しても必ず取得し直す。
 * @param fallback 取得に失敗し、キャッシュも無いときに出すドキュメント（アプリに同梱したもの）。
 */
@SduiRendererApi
public class SduiScreenLoadState(
    public val maxAge: Double? = null,
    public val fallback: JsonValue? = null,
) {
    /** 段階。 */
    public enum class Phase(public val rawValue: String) {
        /** まだ始めていない。 */
        IDLE("idle"),

        /** 出すものがまだ無い（キャッシュを読んでいる・取得している）。 */
        LOADING("loading"),

        /** ドキュメントを出している。 */
        READY("ready"),

        /** 出すものが無いまま失敗した（キャッシュもフォールバックも無い）。 */
        FAILED("failed"),
    }

    /** 出しているドキュメントの出どころ。 */
    public enum class Source(public val rawValue: String) {
        CACHE("cache"),
        NETWORK("network"),
        FALLBACK("fallback"),
    }

    /** 指示。 */
    public sealed interface Effect {
        /** キャッシュを読む。終わったら [cacheLoaded] を呼ぶ。 */
        public data object ReadCache : Effect

        /** 番号 [id] の取得を始める。 */
        public data class Fetch(val id: Long) : Effect

        /** 番号 [id] の取得を取り消す。 */
        public data class Cancel(val id: Long) : Effect

        /** 取得で得たドキュメント（[succeeded] で渡したもの）をキャッシュに書く。 */
        public data class WriteCache(val document: JsonValue) : Effect
    }

    /** キャッシュから読んだもの。[document] はドキュメントの JSON、[age] は書いてからの秒数。 */
    public data class CacheEntry(val document: JsonValue, val age: Double)

    public var phase: Phase = Phase.IDLE
        private set

    public var source: Source? = null
        private set

    /** 出しているドキュメント。 */
    public var document: JsonValue? = null
        private set

    /** 最後の失敗。取得に成功するまで残す。 */
    public var error: SduiError? = null
        private set

    /** 表示されている（[start] から [stop] まで）。 */
    private var active = false

    /** キャッシュの読み込みを待っている。 */
    private var readingCache = false

    /** 今の取得の番号。 */
    private var inFlight: Long? = null

    /** 取得を [stop] で止めた・止めている間に取得が要るとわかった。次の [start] で取得する。 */
    private var interrupted = false

    /** 指が触れていて、違うドキュメントに替えるのを見送った。替わるまで、[start] のたびに取得する（取得に失敗しても忘れない）。 */
    private var behind = false

    /** 出しているドキュメントの画面を、利用者が触った（[touched]）。 */
    private var isTouched = false

    /** 表示されてから、出している画面に利用者の指が触れた（[fingerDown]）。 */
    private var fingerSeen = false

    /** 今の取得（止めたなら次の取得）は、利用者・アプリが頼んだもの（[refresh]）。 */
    private var asked = false
    private var lastId = 0L

    /** 取得している（出すものがあっても）。 */
    public val refreshing: Boolean get() = inFlight != null

    /** 表示された。初めてならキャッシュを読む。取得が途中で止まっていた・替えるのを見送った・何も出せずに失敗していたなら取得し直す。 */
    public fun start(): List<Effect> {
        active = true
        fingerSeen = false
        if (phase == Phase.IDLE) {
            phase = Phase.LOADING
            readingCache = true
            return listOf(Effect.ReadCache)
        }
        // 途中で止まった取得と、何も出せずに失敗した後は取得し直す。
        if (!interrupted && !behind && phase != Phase.FAILED) return emptyList()
        return fetch()
    }

    /**
     * 消えた。取得中なら取り消し、次の [start] で取得し直す。キャッシュを読んでいる途中なら、
     * 始める前に戻す（読み込みは取り消してよい。後から届いた [cacheLoaded] は無視し、次の [start] で読み直す）。
     */
    public fun stop(): List<Effect> {
        active = false
        if (readingCache) {
            readingCache = false
            phase = Phase.IDLE
            return emptyList()
        }
        val id = inFlight ?: return emptyList()
        inFlight = null
        interrupted = true
        return listOf(Effect.Cancel(id))
    }

    /** 取得し直す（引っ張って更新など）。キャッシュを読んでいる間と、始める前は何もしない。 */
    public fun refresh(): List<Effect> {
        if (phase == Phase.IDLE || readingCache) return emptyList()
        asked = true
        return fetch()
    }

    /**
     * 出している画面を、利用者が触った（押した・入力した。[isUserEvent]）。この後に、頼んでいない取得（キャッシュを出した後の取得し直し）で
     * 違うドキュメントが届いても、出しているものは替えず、キャッシュにだけ書く（入力した値・送信中の列を失わないため）。
     */
    public fun touched(): List<Effect> {
        if (document != null) isTouched = true
        return emptyList()
    }

    /**
     * 出している画面に、利用者の指が触れた（流した・めくった・欄を選んだなど、[touched] に当たらないものも含む）。この後に、頼んでいない取得で
     * 違うドキュメントが届いても、見ている間は替えず（先頭へ戻る・キーボードが閉じるのを防ぐ）、キャッシュに書いて、次の [start] で取得し直す。
     */
    public fun fingerDown(): List<Effect> {
        if (document != null) fingerSeen = true
        return emptyList()
    }

    /**
     * キャッシュを読み終えた（無ければ・パースできなければ `null`。パースできなかったことは渡す側が報告する）。新しければそれを出して終わり、
     * 古ければ出してから取得し、無ければ取得する。
     */
    public fun cacheLoaded(entry: CacheEntry?): List<Effect> {
        if (!readingCache) return emptyList()
        readingCache = false
        if (entry != null) {
            phase = Phase.READY
            source = Source.CACHE
            document = entry.document
            if (isFresh(entry.age)) return emptyList()
        }
        return fetch()
    }

    /**
     * 番号 [id] の取得が成功した。今の取得でなければ（取り消した古いもの）無視する。
     * [document] はパースできたものだけを渡す（パースできない応答は [failed] で伝える）。
     */
    public fun succeeded(id: Long, document: JsonValue): List<Effect> {
        if (inFlight != id) return emptyList()
        inFlight = null
        error = null
        val shown = this.document
        val changes = shown == null || !shown.strictlyEquals(document)
        val held = changes && shown != null && (isTouched || fingerSeen) && !asked
        asked = false
        // 触った画面は替えない。新しいドキュメントは、次に開いたときにキャッシュから出る。指が触れただけなら、次に表示されたときに取得し直して替える。
        if (held) {
            behind = !isTouched
            return listOf(Effect.WriteCache(document))
        }
        behind = false
        if (changes) isTouched = false
        phase = Phase.READY
        source = Source.NETWORK
        this.document = document
        return listOf(Effect.WriteCache(document))
    }

    /**
     * 番号 [id] の取得が失敗した。今の取得でなければ無視する。出しているものは残し、
     * 何も出していなければフォールバックを出す（それも無ければ [Phase.FAILED]）。
     */
    public fun failed(id: Long, error: SduiError): List<Effect> {
        if (inFlight != id) return emptyList()
        inFlight = null
        asked = false
        this.error = error
        if (document == null) {
            val fallback = fallback
            if (fallback != null) {
                phase = Phase.READY
                source = Source.FALLBACK
                document = fallback
            } else {
                phase = Phase.FAILED
            }
        }
        return emptyList()
    }

    /** [maxAge] より若いか。負・NaN の経過（時計が戻ったなど）と、負・NaN の [maxAge] は古いとみなす。 */
    private fun isFresh(age: Double): Boolean {
        val maxAge = maxAge ?: return false
        if (!(maxAge > 0) || !(age >= 0)) return false
        return age < maxAge
    }

    private fun fetch(): List<Effect> {
        if (!active) {
            interrupted = true
            if (document == null) phase = Phase.LOADING
            return emptyList()
        }
        val effects = mutableListOf<Effect>()
        inFlight?.let { effects += Effect.Cancel(it) }
        lastId += 1
        inFlight = lastId
        interrupted = false
        if (document == null) phase = Phase.LOADING
        effects += Effect.Fetch(lastId)
        return effects
    }

    public companion object {
        private val AUTOMATIC_EVENTS = setOf("onAppear", "onDisappear", "onExpire", "onEndReached", "onStartReached")

        /** 名前が [event] のイベント（`onTap` など）は、利用者が画面を触ったものか。画面の出入り・時刻・スクロールで走るものは違う。 */
        public fun isUserEvent(event: String): Boolean = event !in AUTOMATIC_EVENTS
    }
}
