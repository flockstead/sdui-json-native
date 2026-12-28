package io.github.flockstead.minisvg

import io.github.flockstead.minisvg.SvgDocument.Clip
import io.github.flockstead.minisvg.SvgDocument.ClipPath
import io.github.flockstead.minisvg.SvgDocument.Color
import io.github.flockstead.minisvg.SvgDocument.Fill
import io.github.flockstead.minisvg.SvgDocument.FillRule
import io.github.flockstead.minisvg.SvgDocument.Group
import io.github.flockstead.minisvg.SvgDocument.Issue
import io.github.flockstead.minisvg.SvgDocument.Matrix
import io.github.flockstead.minisvg.SvgDocument.Node
import io.github.flockstead.minisvg.SvgDocument.PathSegment
import io.github.flockstead.minisvg.SvgDocument.Shape
import io.github.flockstead.minisvg.SvgDocument.Stroke

/**
 * XML の木から [SvgDocument] を組み立てる。ここは要素の木（`g`・`svg`・`use`・`symbol`・図形）をたどる所。スタイルの継承は SvgStyle.kt、
 * 基本図形は SvgGeometry.kt、グラデーションは SvgPaints.kt、切り抜きは SvgClips.kt。Swift の `SVGBuilder` と同じ規則。
 */
internal class SvgBuilder private constructor(
    private val root: SvgXmlElement,
    currentColor: Color,
) {
    private val context = SvgContext(root, currentColor)
    private val useStack = ArrayList<SvgXmlElement>()

    /** `use` が `svg` を直に指すとき、その `use`（大きさを上書きする）。中を読む前に消す。 */
    private var sizeOwner: SvgXmlElement? = null
    private var depth = 0

    private fun build(): SvgDocument.ParseResult {
        context.index()
        val viewBox = context.viewBox(root)
        // 幅か高さが 0 の viewBox は、描かない（SVG の決まり）。
        if (viewBox != null && (viewBox.width == 0.0 || viewBox.height == 0.0)) return SvgDocument.ParseResult(null, context.issues)
        val w = dimension("width")
        val h = dimension("height")
        if (w == DISABLED || h == DISABLED) return SvgDocument.ParseResult(null, context.issues)
        val (width, height) = when {
            w != null && h != null -> w to h
            viewBox != null && w != null -> w to w * viewBox.height / viewBox.width
            viewBox != null && h != null -> h * viewBox.width / viewBox.height to h
            viewBox != null -> viewBox.width to viewBox.height
            else -> (w ?: 300.0) to (h ?: 150.0)
        }
        val ratio = root.attributes["preserveAspectRatio"]?.let { text ->
            SvgValues.aspectRatio(text) ?: run {
                context.report(Issue.Code.INVALID_VALUE, root.location, "preserveAspectRatio")
                null
            }
        } ?: SvgDocument.AspectRatio(SvgDocument.Align.X_MID_Y_MID, false)
        context.setRootSize(viewBox?.width ?: width, viewBox?.height ?: height)

        val decls = context.declarations(root)
        val children = if (decls["display"]?.svgTrim() == "none") {
            emptyList()
        } else {
            val style = context.compute(context.defaultStyle(), decls, root)
            context.currentColor = style.color
            context.reportEffects(decls, root)
            val fit = viewBox?.let { SvgValues.fit(it, ratio, width, height) } ?: Matrix.IDENTITY
            wrap(rootTransform(fit, width, height), context.opacity(decls, root), decls, root, children(root, style))
        }
        return SvgDocument.ParseResult(SvgDocument(width, height, viewBox, ratio, children), context.issues)
    }

    /** 一番外の `transform`。画像の真ん中を中心に、`viewBox` を合わせた後（[fit]）の座標で効く（ブラウザと同じ）。 */
    private fun rootTransform(
        fit: Matrix,
        width: Double,
        height: Double,
    ): Matrix {
        val m = context.transform(root)
        if (m.isIdentity) return m
        val back = Matrix(1 / fit.a, 0.0, 0.0, 1 / fit.d, -fit.e / fit.a, -fit.f / fit.d)
        val centered = SvgValues.translate(width / 2, height / 2) * m * SvgValues.translate(-width / 2, -height / 2)
        val out = back * centered * fit
        // 数が大きすぎて決まらなければ、変換は無いものとする。
        return if (listOf(out.a, out.b, out.c, out.d, out.e, out.f).all { it.isFinite() }) out else Matrix.IDENTITY
    }

    /** 一番外の `width`・`height`。無い・`auto`・`%` は `null`、0 以下は [DISABLED]（描かない）。 */
    private fun dimension(name: String): Double? {
        val text = root.attributes[name]?.svgTrim() ?: return null
        if (text == "auto" || text.endsWith("%")) return null
        val value = SvgValues.length(text, 0.0)
        if (value == null) {
            context.report(Issue.Code.INVALID_VALUE, root.location, name)
            return null
        }
        if (value <= 0) {
            context.report(Issue.Code.INVALID_VALUE, root.location, name)
            return DISABLED
        }
        return value
    }

    private fun children(
        e: SvgXmlElement,
        style: SvgStyle,
    ): List<Node> = e.children.flatMap { element(it, style) }

    private fun element(
        e: SvgXmlElement,
        parent: SvgStyle,
    ): List<Node> {
        if (context.stopped) return emptyList()
        val name = e.name
        if (name.contains(':') || name in SvgElements.SILENT) return emptyList()
        if (name !in SvgElements.RENDERED) {
            context.report(Issue.Code.UNSUPPORTED, e.location, name)
            return emptyList()
        }
        if (!context.visit(e)) return emptyList()
        if (depth >= MAX_RENDER_DEPTH) {
            // 入れ子の深さ（64）と use の深さ（16）を合わせると深くなりうるので、合わせた深さにも上限を置く。
            context.stop(e, "depth")
            return emptyList()
        }
        depth++
        try {
            return render(e, parent)
        } finally {
            depth--
        }
    }

    private fun render(
        e: SvgXmlElement,
        parent: SvgStyle,
    ): List<Node> {
        val name = e.name
        val decls = context.declarations(e)
        if (decls["display"]?.svgTrim() == "none") return emptyList()
        val style = context.compute(parent, decls, e)
        context.reportEffects(decls, e)
        val transform = context.transform(e)
        val opacity = context.opacity(decls, e)
        if (opacity <= 0) return emptyList()
        return when (name) {
            "g", "a" -> wrap(transform, opacity, decls, e, children(e, style))
            "switch" -> {
                // 描く対象になりうる最初の子（title・desc などの説明、名前空間付き、foreignObject、requiredExtensions 付きは選ばない）。
                val chosen = e.children.firstOrNull { c ->
                    !c.name.contains(':') && c.name !in SvgElements.SILENT && c.name != "foreignObject" && "requiredExtensions" !in c.attributes
                }
                wrap(transform, opacity, decls, e, chosen?.let { element(it, style) }.orEmpty())
            }
            "svg" -> nested(e, style, transform, opacity, decls)
            "use" -> use(e, style, transform, opacity, decls)
            else -> shape(e, style, transform, opacity, decls)
        }
    }

    /** 中身を、変換・不透明度・切り抜き（`clip-path` と、入れ子の `svg` の枠 [frame]）があるときだけ [Group] に包む。 */
    private fun wrap(
        transform: Matrix,
        opacity: Double,
        decls: Map<String, String>,
        e: SvgXmlElement,
        children: List<Node>,
        frame: List<PathSegment> = emptyList(),
    ): List<Node> {
        if (children.isEmpty()) return emptyList()
        var kids = children
        var clip = context.clip(decls, e) { bounds(children) }
        if (clip != null && clip.paths.isEmpty()) return emptyList()
        if (frame.isNotEmpty()) {
            // `clip-path` もあれば、中身を先に `clip-path` で切ってから枠で切る。
            if (clip != null) {
                if (!context.count(e)) return emptyList()
                kids = listOf(Group(Matrix.IDENTITY, 1.0, clip, children))
            }
            clip = Clip(listOf(ClipPath(frame, Matrix.IDENTITY, FillRule.NON_ZERO)))
        }
        if (transform.isIdentity && opacity >= 1 && clip == null) return children
        if (!context.count(e)) return emptyList()
        return listOf(Group(transform, opacity, clip, kids))
    }

    private fun nested(
        e: SvgXmlElement,
        style: SvgStyle,
        transform: Matrix,
        opacity: Double,
        decls: Map<String, String>,
    ): List<Node> {
        val x = context.length(e, "x", context.vpW)
        val y = context.length(e, "y", context.vpH)
        val size = sizeOwner ?: e
        sizeOwner = null
        return viewport(e, size, style, transform * SvgValues.translate(x, y), opacity, decls)
    }

    /** 入れ子の `svg`・`symbol`。大きさは [size]（`symbol` と、`use` が大きさを書いたときは `use`）が決め、`%` は中の大きさから計算し、枠で切る。 */
    private fun viewport(
        e: SvgXmlElement,
        size: SvgXmlElement,
        style: SvgStyle,
        transform: Matrix,
        opacity: Double,
        decls: Map<String, String>,
    ): List<Node> {
        val w = context.length(if ("width" in size.attributes) size else e, "width", context.vpW, context.vpW)
        val h = context.length(if ("height" in size.attributes) size else e, "height", context.vpH, context.vpH)
        if (w <= 0 || h <= 0) return emptyList()
        val box = context.viewBox(e)
        if (box != null && (box.width == 0.0 || box.height == 0.0)) return emptyList()
        val fit = box?.let { SvgValues.fit(it, aspectRatio(e), w, h) } ?: Matrix.IDENTITY
        val kids = context.sized((box?.width ?: w) to (box?.height ?: h)) { children(e, style) }
        val frame = listOf(-fit.e / fit.a, -fit.f / fit.d, w / fit.a, h / fit.d)
        // 数が大きすぎて枠が決まらなければ切らない。
        val clips = decls["overflow"] != "visible" && decls["overflow"] != "auto" && frame.all { it.isFinite() }
        val path = if (clips) SvgPathData.rect(frame[0], frame[1], frame[2], frame[3], 0.0, 0.0) else emptyList()
        return wrap(transform * fit, opacity, decls, e, kids, path)
    }

    private fun aspectRatio(e: SvgXmlElement): SvgDocument.AspectRatio =
        e.attributes["preserveAspectRatio"]?.let { SvgValues.aspectRatio(it) } ?: SvgDocument.AspectRatio(SvgDocument.Align.X_MID_Y_MID, false)

    private fun use(
        e: SvgXmlElement,
        style: SvgStyle,
        transform: Matrix,
        opacity: Double,
        decls: Map<String, String>,
    ): List<Node> {
        val target = context.reference(e) ?: return emptyList()
        if (useStack.any { it === target } || useStack.size >= MAX_USE_DEPTH || isAncestor(target, e)) {
            context.report(Issue.Code.INVALID_VALUE, e.location, "use")
            return emptyList()
        }
        val x = context.length(e, "x", context.vpW)
        val y = context.length(e, "y", context.vpH)
        useStack.add(target)
        if (target.name == "svg") sizeOwner = e
        val inner = if (target.name == "symbol") symbol(target, e, style) else element(target, style)
        sizeOwner = null
        useStack.removeAt(useStack.size - 1)
        return wrap(transform * SvgValues.translate(x, y), opacity, decls, e, inner)
    }

    /** [target] が [e] 自身か、その祖先（自分を含むものを `use` すると無限に続く）。 */
    private fun isAncestor(
        target: SvgXmlElement,
        e: SvgXmlElement,
    ): Boolean = e.location.isWithin(target.location)

    private fun symbol(
        target: SvgXmlElement,
        use: SvgXmlElement,
        style: SvgStyle,
    ): List<Node> {
        val decls = context.declarations(target)
        if (decls["display"]?.svgTrim() == "none") return emptyList()
        val own = context.compute(style, decls, target)
        return viewport(target, use, own, Matrix.IDENTITY, context.opacity(decls, target), decls)
    }

    private fun shape(
        e: SvgXmlElement,
        style: SvgStyle,
        transform: Matrix,
        opacity: Double,
        decls: Map<String, String>,
    ): List<Node> {
        val path = context.geometry(e) ?: return emptyList()
        if (!style.visible) return emptyList()
        val box by lazy { SvgPathData.bounds(path) }
        val fill = if (e.name == "line" || style.fillOpacity <= 0) {
            null
        } else {
            context.resolve(style.fill, style, e) { box }?.let { Fill(it, style.fillOpacity, style.fillRule) }
        }
        val stroke = if (style.strokeWidth <= 0 || style.strokeOpacity <= 0) {
            null
        } else {
            context.resolve(style.stroke, style, e) { box }?.let {
                Stroke(it, style.strokeOpacity, style.strokeWidth, style.cap, style.join, style.miterLimit, style.dashes, style.dashOffset)
            }
        }
        if (fill == null && stroke == null) return emptyList()
        val clip = context.clip(decls, e) { box }
        if (clip != null && clip.paths.isEmpty()) return emptyList()
        if (!context.count(e)) return emptyList()
        return listOf(Shape(path, transform, fill, stroke, opacity, clip))
    }

    companion object {
        private const val DISABLED = -1.0

        /** 描くときの入れ子の深さの上限（要素の入れ子と `use` を合わせたもの）。 */
        private const val MAX_RENDER_DEPTH = 128

        fun parse(
            bytes: ByteArray,
            currentColor: Color,
        ): SvgDocument.ParseResult {
            if (bytes.size > SvgDocument.MAX_BYTES) {
                return SvgDocument.ParseResult(null, listOf(Issue(Issue.Code.TOO_LARGE, "", "bytes")))
            }
            val root = try {
                SvgXml.parse(text(bytes))
            } catch (e: SvgXmlException) {
                return SvgDocument.ParseResult(null, listOf(Issue(e.code, "", e.detail)))
            }
            if (root.name != "svg") return SvgDocument.ParseResult(null, listOf(Issue(Issue.Code.NOT_SVG, root.location.toString(), root.name)))
            return SvgBuilder(root, currentColor).build()
        }

        /** バイト列を文字列にする。UTF-8 の BOM は外し、UTF-16 の BOM があれば UTF-16 で読む。壊れた並びは U+FFFD。 */
        private fun text(bytes: ByteArray): String {
            fun at(i: Int) = if (i < bytes.size) bytes[i].toInt() and 0xFF else -1
            return when {
                at(0) == 0xEF && at(1) == 0xBB && at(2) == 0xBF -> bytes.decodeToString(3, bytes.size)
                // 奇数個のバイトの最後の 1 つは捨てる（Swift と同じ）。
                at(0) == 0xFE && at(1) == 0xFF -> String(bytes, 2, (bytes.size - 2) and 1.inv(), Charsets.UTF_16BE)
                at(0) == 0xFF && at(1) == 0xFE -> String(bytes, 2, (bytes.size - 2) and 1.inv(), Charsets.UTF_16LE)
                else -> bytes.decodeToString()
            }
        }
    }
}
