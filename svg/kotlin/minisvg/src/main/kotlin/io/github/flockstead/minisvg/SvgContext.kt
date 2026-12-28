package io.github.flockstead.minisvg

import io.github.flockstead.minisvg.SvgDocument.Color
import io.github.flockstead.minisvg.SvgDocument.Issue
import io.github.flockstead.minisvg.SvgDocument.Matrix
import io.github.flockstead.minisvg.SvgDocument.Rect

/**
 * 読んでいる 1 枚の SVG の、組み立ての途中の様子：id と `style` 要素の規則・報告・`%` の基準・数えている上限。
 * スタイル（SvgStyle.kt）・形（SvgGeometry.kt）・塗り（SvgPaints.kt）・切り抜き（SvgClips.kt）が、ここを通して読み、報告する。
 */
internal class SvgContext(
    private val root: SvgXmlElement,
    var currentColor: Color,
) {
    val issues = ArrayList<Issue>()
    private val reported = HashSet<String>()
    val ids = HashMap<String, SvgXmlElement>()
    private val rules = ArrayList<SvgCss.Rule>()
    private val declarationCache = java.util.IdentityHashMap<SvgXmlElement, Map<String, String>>()

    /** 今の `%` の基準（[sized]）。 */
    var vpW = 0.0
        private set
    var vpH = 0.0
        private set

    /** 一番外の `svg` の `%` の基準。グラデーションと切り抜きは、使う所でなく書いた所（ふつうは一番外）で測る。 */
    var rootSize = 0.0 to 0.0
        private set

    private var work = 0
    private var nodeCount = 0
    private var segmentCount = 0

    /** 上限を超えたので、もう何も足さない。 */
    var stopped = false
        private set

    /** id と `style` 要素の規則を集める。 */
    fun index() {
        walk(root) { e ->
            e.attributes["id"]?.let { if (it !in ids) ids[it] = e }
            if (e.name == "style" && (e.attributes["type"] ?: "text/css") == "text/css") {
                val unsupported = ArrayList<String>()
                val sheet = SvgCss.parse(e.text, rules.size, SvgCss.MAX_RULES - rules.size, unsupported)
                rules.addAll(sheet.rules)
                if (sheet.overflow) report(Issue.Code.TOO_LARGE, e.location, "rules")
                for (selector in unsupported) report(Issue.Code.UNSUPPORTED, e.location, "selector $selector")
            }
        }
        rules.sortWith(compareBy({ it.selector.specificity }, { it.order }))
    }

    /** 一番外の `%` の基準を決める。 */
    fun setRootSize(
        width: Double,
        height: Double,
    ) {
        vpW = width
        vpH = height
        rootSize = width to height
    }

    fun report(
        code: Issue.Code,
        location: SvgLocation,
        detail: String,
    ) {
        if (issues.size >= MAX_ISSUES) return
        if (reported.add(code.rawValue + "|" + detail)) issues.add(Issue(code, location.toString(), detail))
    }

    /** 上限（[detail]）を超えたことを報告して、組み立てを止める。 */
    fun stop(
        e: SvgXmlElement,
        detail: String,
    ) {
        report(Issue.Code.TOO_LARGE, e.location, detail)
        stopped = true
    }

    /**
     * 要素を 1 つ見るたびに数える。`use` の扇形（同じものを何度も参照する入れ子）で見る回数が膨らむので、
     * [MAX_WORK] を超えたら、描くものの数（[SvgDocument.MAX_NODES]）に届いていなくても止める。
     */
    fun visit(e: SvgXmlElement): Boolean {
        if (stopped) return false
        work++
        if (work > MAX_WORK) {
            stop(e, "work")
            return false
        }
        return true
    }

    /** 描くものを 1 つ数える。上限を超えたら `false`。 */
    fun count(e: SvgXmlElement): Boolean {
        nodeCount++
        if (nodeCount > SvgDocument.MAX_NODES) {
            stop(e, "nodes")
            return false
        }
        return true
    }

    /** 線の区切りを [size] 個数える。上限を超えたら `false`。 */
    fun countSegments(
        size: Int,
        e: SvgXmlElement,
    ): Boolean {
        segmentCount += size
        if (segmentCount > SvgDocument.MAX_SEGMENTS) {
            stop(e, "segments")
            return false
        }
        return true
    }

    /** 表示の属性 < `style` 要素の規則（詳細度・書いた順）< `style` 属性。 */
    fun declarations(e: SvgXmlElement): Map<String, String> = declarationCache.getOrPut(e) {
        val out = LinkedHashMap<String, String>()
        for ((key, value) in e.attributes) if (key in PROPERTIES) out[key] = value.svgTrim()
        if (rules.isNotEmpty()) {
            val own = SvgCss.classList(e)
            for (rule in rules) if (rule.selector.matches(e, own)) out.putAll(rule.declarations)
        }
        e.attributes["style"]?.let { out.putAll(SvgCss.declarations(it)) }
        out
    }

    /** `%` の基準を [size] にして [block] を行い、元に戻す。 */
    inline fun <T> sized(
        size: Pair<Double, Double>,
        block: () -> T,
    ): T {
        val outer = vpW to vpH
        vpW = size.first
        vpH = size.second
        val out = block()
        vpW = outer.first
        vpH = outer.second
        return out
    }

    fun diagonal() = SvgValues.diagonal(vpW, vpH)

    /** 属性 [name] の長さ。読めなければ報告して [default]。 */
    fun length(
        e: SvgXmlElement,
        name: String,
        base: Double,
        default: Double = 0.0,
    ): Double {
        val text = e.attributes[name] ?: return default
        return SvgValues.length(text, base) ?: run {
            report(Issue.Code.INVALID_VALUE, e.location, name)
            default
        }
    }

    /** `#` で始まる参照の行き先。 */
    fun target(href: String): SvgXmlElement? = if (href.startsWith("#")) ids[href.substring(1)] else null

    /** `href` の行き先。無ければ報告する。 */
    fun reference(e: SvgXmlElement): SvgXmlElement? {
        val href = e.attributes["href"] ?: e.attributes["xlink:href"] ?: return null
        val target = target(href)
        if (target == null) report(Issue.Code.BROKEN_REFERENCE, e.location, href)
        return target
    }

    /** `transform`。CSS の書き方（`style` の中）は、単位が `px`・`deg` のものを読み、読めなければ属性を使う。中心をずらす `transform-origin` は読まずに報告する。 */
    fun transform(e: SvgXmlElement): Matrix {
        val decls = declarations(e)
        val css = decls["transform"]?.let { if (it == "none") "" else it.replace("px", "").replace("deg", "") }
        for (text in listOfNotNull(css, e.attributes["transform"])) {
            val m = SvgValues.transform(text)
            if (m == null) {
                report(Issue.Code.INVALID_VALUE, e.location, "transform")
                continue
            }
            if (!m.isIdentity && "transform-origin" in decls) report(Issue.Code.UNSUPPORTED, e.location, "transform-origin")
            return m
        }
        return Matrix.IDENTITY
    }

    /** `viewBox`。無い・読めない・幅か高さが負のときは `null`（後の 2 つは報告）。幅か高さが 0 なら、そのまま返す（呼び出し側が描かない）。 */
    fun viewBox(e: SvgXmlElement): Rect? {
        val text = e.attributes["viewBox"] ?: return null
        val box = SvgValues.viewBox(text)
        if (box == null || box.width < 0 || box.height < 0) {
            report(Issue.Code.INVALID_VALUE, e.location, "viewBox")
            return null
        }
        if (box.width == 0.0 || box.height == 0.0) report(Issue.Code.INVALID_VALUE, e.location, "viewBox")
        return box
    }

    private companion object {
        /** 要素を見る回数の上限（[visit]）。 */
        const val MAX_WORK = 100_000

        /** 報告の数の上限。 */
        const val MAX_ISSUES = 100

        /** 表示の属性として読む名前。 */
        val PROPERTIES = setOf(
            "fill", "fill-opacity", "fill-rule", "stroke", "stroke-width", "stroke-opacity", "stroke-linecap",
            "stroke-linejoin", "stroke-miterlimit", "stroke-dasharray", "stroke-dashoffset", "color", "opacity",
            "display", "visibility", "clip-path", "clip-rule", "mask", "filter", "stop-color", "stop-opacity",
            "marker", "marker-start", "marker-mid", "marker-end", "mix-blend-mode", "overflow", "transform-origin",
        )

        fun walk(
            e: SvgXmlElement,
            visit: (SvgXmlElement) -> Unit,
        ) {
            visit(e)
            for (c in e.children) walk(c, visit)
        }
    }
}

/** `use` とグラデーションの `href` をたどる深さの上限。 */
internal const val MAX_USE_DEPTH = 16

/** 要素の名前の組。 */
internal object SvgElements {
    /** 描く要素。 */
    val RENDERED = setOf("g", "a", "svg", "switch", "use", "path", "rect", "circle", "ellipse", "line", "polyline", "polygon")

    val SHAPES = setOf("path", "rect", "circle", "ellipse", "line", "polyline", "polygon")

    /** 黙って描かない要素（参照されて使うもの・説明）。 */
    val SILENT = setOf(
        "defs", "title", "desc", "metadata", "style", "linearGradient", "radialGradient", "stop",
        "clipPath", "symbol", "mask", "pattern", "marker", "filter",
    )
}
