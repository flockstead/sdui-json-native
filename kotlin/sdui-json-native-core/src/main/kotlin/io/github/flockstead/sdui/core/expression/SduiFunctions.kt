package io.github.flockstead.sdui.core.expression

import io.github.flockstead.sdui.core.JsonValue

/**
 * 式から呼べる、アプリが登録する純粋関数。
 *
 * 同じ引数には同じ値を返し、副作用を持たないものにしてください（描画のたびに何度も呼ばれます）。
 * 組み込み関数と同じ名前は登録できますが、組み込み関数が優先されます。
 */
public class SduiFunction(public val name: String, private val body: (List<JsonValue>) -> JsonValue) {
    internal fun call(args: List<JsonValue>): JsonValue = body(args)
}

/** アプリが登録した関数の表。 */
public class SduiFunctions(functions: List<SduiFunction> = emptyList()) {
    private val table: Map<String, SduiFunction> = functions.associateBy { it.name }

    public operator fun get(name: String): SduiFunction? = table[name]
}

/** 組み込み関数。引数の型が合わないときは `null` を返します。 */
internal object SduiBuiltinFunctions {
    /** 報告を出すので、評価器が直接扱う組み込み関数（[SduiPattern]）。 */
    const val MATCHES: String = "matches"

    /** 文言の表（スコープ）を引くので、評価器が直接扱う組み込み関数（16 節）。 */
    const val TRANSLATE: String = "t"

    /** 長すぎる結果を報告するので、評価器が直接扱う組み込み関数（5.4 節）。 */
    const val REPLACE: String = "replace"

    /**
     * `replace(s, a, b)`: `s` の中の `a` を、前から重ならずに全部 `b` に置き換えた文字列（UTF-16 のコード単位で比べ、正規化しない）。
     * 引数が 3 つの文字列でなければ `null`（[JsonValue.Null]）。`a` が空なら `s` のまま。結果が [SduiTemplate.MAX_LENGTH]（UTF-16）を
     * 超えるなら Kotlin の `null`（評価器が `evaluationStepLimit` を報告して `null` にする）。
     */
    fun replace(args: List<JsonValue>): JsonValue? {
        if (args.size != 3) return JsonValue.Null
        val s = (args[0] as? JsonValue.Str)?.value ?: return JsonValue.Null
        val a = (args[1] as? JsonValue.Str)?.value ?: return JsonValue.Null
        val b = (args[2] as? JsonValue.Str)?.value ?: return JsonValue.Null
        if (a.isEmpty()) return JsonValue.Str(s)
        val out = StringBuilder(minOf(s.length, SduiTemplate.MAX_LENGTH))
        var i = 0
        forEachMatch(s, a) { j ->
            if (out.length + (j - i) + b.length > SduiTemplate.MAX_LENGTH) return null
            out.append(s, i, j).append(b)
            i = j + a.length
            true
        }
        if (out.length + (s.length - i) > SduiTemplate.MAX_LENGTH) return null
        out.append(s, i, s.length)
        return JsonValue.Str(out.toString())
    }

    /** 長すぎる結果を報告するので、評価器が直接扱う組み込み関数（5.4 節）。 */
    const val ENCODE_URL: String = "encodeURL"

    /**
     * `encodeURL(x)`: URL の一部（`?` より後ろの値など）に入れられる形の文字列。ASCII の英数字と `-_.!~*'()` 以外を、UTF-8 の
     * バイトごとの `%XX`（大文字）にする（JavaScript の `encodeURIComponent` と同じ。組になっていないサロゲートは U+FFFD とみなす）。
     * 数値・bool は埋め込みと同じ文字にしてから。ほかは `null`（[JsonValue.Null]）。長すぎるときは [replace] と同じ。
     */
    fun encodeURL(args: List<JsonValue>): JsonValue? {
        val value = args.singleOrNull()
        if (value !is JsonValue.Str && value !is JsonValue.Number && value !is JsonValue.Bool) return JsonValue.Null
        val text = SduiTemplate.embed(value)
        val out = StringBuilder(minOf(text.length, SduiTemplate.MAX_LENGTH))
        var k = 0
        while (k < text.length) {
            val point = text.codePointAt(k)
            k += Character.charCount(point)
            if (isPlainInUrl(point)) {
                out.append(point.toChar())
            } else {
                val scalar = if (point in 0xD800..0xDFFF) REPLACEMENT else point
                for (byte in String(Character.toChars(scalar)).toByteArray(Charsets.UTF_8)) {
                    val b = byte.toInt() and 0xFF
                    out.append('%').append(HEX[b shr 4]).append(HEX[b and 0xF])
                }
            }
            if (out.length > SduiTemplate.MAX_LENGTH) return null
        }
        return JsonValue.Str(out.toString())
    }

    private const val HEX = "0123456789ABCDEF"
    private const val REPLACEMENT = 0xFFFD

    private fun isPlainInUrl(point: Int): Boolean =
        point in 0x30..0x39 || point in 0x41..0x5A || point in 0x61..0x7A || (point < 0x80 && point.toChar() in "-_.!~*'()")

    val TABLE: Map<String, (List<JsonValue>) -> JsonValue> = mapOf(
        "length" to ::length,
        "isEmpty" to ::isEmpty,
        "lowercase" to { args -> mapString(args) { perCodePoint(it) { cp -> cp.lowercase() } } },
        "uppercase" to { args -> mapString(args) { perCodePoint(it) { cp -> cp.uppercase() } } },
        "trim" to { args -> mapString(args) { trim(it) } },
        "halfwidth" to { args -> mapString(args) { halfwidth(it) } },
        "contains" to ::contains,
        "toNumber" to ::toNumber,
        "substring" to ::substring,
    )

    /**
     * `substring(s, from)`・`substring(s, from, to)`: コードポイントで数えた `from` 番目から `to` 番目の手前までの文字列（`slice` の文字版）。
     *
     * 負の添字は末尾から数える。範囲の外は端に収め、`to` が `from` 以下なら空文字。添字が整数でない・`s` が文字列でなければ `null`。
     */
    private fun substring(args: List<JsonValue>): JsonValue {
        if (args.size != 2 && args.size != 3) return JsonValue.Null
        val s = (args[0] as? JsonValue.Str)?.value ?: return JsonValue.Null
        val range = SduiArrayFunctions.range(args, s.codePointCount(0, s.length)) ?: return JsonValue.Null
        if (range.isEmpty()) return JsonValue.Str("")
        val start = s.offsetByCodePoints(0, range.first)
        return JsonValue.Str(s.substring(start, s.offsetByCodePoints(start, range.count())))
    }

    /** 数値はそのまま。文字列は前後の空白を除いて `-?[0-9]+(\.[0-9]+)?`（ASCII の数字だけ）なら数値。ほかは `null`。 */
    internal fun toNumber(args: List<JsonValue>): JsonValue {
        if (args.size != 1) return JsonValue.Null
        return when (val v = args[0]) {
            is JsonValue.Number -> v
            is JsonValue.Str -> {
                val t = trim(v.value)
                if (!DECIMAL.matches(t)) return JsonValue.Null
                val n = t.toDoubleOrNull() ?: return JsonValue.Null
                if (n.isFinite()) JsonValue.Number(n) else JsonValue.Null
            }
            else -> JsonValue.Null
        }
    }

    /** `-?[0-9]+(\.[0-9]+)?`（`[0-9]` は ASCII だけ）。 */
    private val DECIMAL = Regex("-?[0-9]+(\\.[0-9]+)?")

    /** 文字列はコードポイントの数、配列・オブジェクトは要素の数。 */
    private fun length(args: List<JsonValue>): JsonValue {
        if (args.size != 1) return JsonValue.Null
        return when (val v = args[0]) {
            is JsonValue.Str -> JsonValue.Number(v.value.codePointCount(0, v.value.length).toDouble())
            is JsonValue.Array -> JsonValue.Number(v.items.size.toDouble())
            is JsonValue.Object -> JsonValue.Number(v.fields.size.toDouble())
            else -> JsonValue.Null
        }
    }

    /** `null`・空文字列・空の配列・空のオブジェクトなら `true`。 */
    private fun isEmpty(args: List<JsonValue>): JsonValue {
        if (args.size != 1) return JsonValue.Null
        return JsonValue.Bool(
            when (val v = args[0]) {
                JsonValue.Null -> true
                is JsonValue.Str -> v.value.isEmpty()
                is JsonValue.Array -> v.items.isEmpty()
                is JsonValue.Object -> v.fields.isEmpty()
                else -> false
            },
        )
    }

    /** 配列なら要素に含まれるか（`==` と同じ比較）、文字列なら部分文字列か。 */
    internal fun contains(args: List<JsonValue>): JsonValue {
        if (args.size != 2) return JsonValue.Null
        val (haystack, needle) = args
        return when {
            haystack is JsonValue.Array -> JsonValue.Bool(haystack.items.any { it.strictlyEquals(needle) })
            haystack is JsonValue.Str && needle is JsonValue.Str -> JsonValue.Bool(containsText(haystack.value, needle.value))
            else -> JsonValue.Null
        }
    }

    /**
     * `needle` が `haystack` の部分文字列か。KMP で、長さの和に比例する時間で決める（#444。String.contains は最悪で
     * 長さの積の時間かかり、長い文字列で評価が戻らなかった）。UTF-16 のコード単位で比べるが、UTF-16 は文字の途中から
     * 一致しない形なので、正しい文字列ならコードポイントで比べる Swift と同じ結果になる。
     */
    internal fun containsText(haystack: String, needle: String): Boolean {
        if (needle.length > haystack.length) return false
        if (needle.isEmpty()) return true
        var found = false
        forEachMatch(haystack, needle) {
            found = true
            false
        }
        return found
    }

    /**
     * [haystack] の中の [needle]（空でない）の始まりの位置を、前から重ならずに [visit] に渡す（`false` を返したら止める）。
     * KMP で、長さの和に比例する時間で探す（`contains`・`replace`・`split` が使う）。
     */
    internal inline fun forEachMatch(haystack: String, needle: String, visit: (Int) -> Boolean) {
        if (needle.isEmpty() || haystack.length < needle.length) return
        // fail[i]: needle[0..i] の、真の接頭辞かつ接尾辞であるもののうち最長の長さ。
        val fail = IntArray(needle.length)
        var k = 0
        for (i in 1 until needle.length) {
            while (k > 0 && needle[i] != needle[k]) k = fail[k - 1]
            if (needle[i] == needle[k]) k++
            fail[i] = k
        }
        k = 0
        for (i in haystack.indices) {
            while (k > 0 && haystack[i] != needle[k]) k = fail[k - 1]
            if (haystack[i] == needle[k]) k++
            if (k == needle.length) {
                if (!visit(i + 1 - k)) return
                k = 0
            }
        }
    }

    private inline fun mapString(args: List<JsonValue>, f: (String) -> String): JsonValue {
        val s = (args.singleOrNull() as? JsonValue.Str)?.value ?: return JsonValue.Null
        return JsonValue.Str(f(s))
    }

    /**
     * コードポイントごとに変換してつなぐ。文脈で変わる規則（ギリシャ語の語末の Σ → ς）を使わず、
     * Swift の `lowercased()` / `uppercased()` と同じ結果にするため。
     */
    private inline fun perCodePoint(s: String, f: (String) -> String): String {
        val out = StringBuilder(s.length)
        var k = 0
        while (k < s.length) {
            val cp = s.codePointAt(k)
            val n = Character.charCount(cp)
            out.append(f(s.substring(k, k + n)))
            k += n
        }
        return out.toString()
    }

    /** Unicode の White_Space に当たる文字（全角スペース U+3000 を含む）。Swift 側と同じ表。 */
    fun isWhitespace(c: Char): Boolean = when (c.code) {
        in 0x09..0x0D, 0x20, 0x85, 0xA0, 0x1680, in 0x2000..0x200A, 0x2028, 0x2029, 0x202F, 0x205F, 0x3000 -> true
        else -> false
    }

    /** 全角の英数字・記号（U+FF01〜U+FF5E）と全角スペース（U+3000）を、対応する ASCII の文字にする。カタカナなどほかの文字は変えない。 */
    private fun halfwidth(s: String): String = String(
        CharArray(s.length) {
            val c = s[it]
            when (c) {
                in '\uFF01'..'\uFF5E' -> (c.code - 0xFEE0).toChar()
                '\u3000' -> ' '
                else -> c
            }
        },
    )

    /** 前後の空白（[isWhitespace]）を除きます。 */
    fun trim(s: String): String = s.trim { isWhitespace(it) }
}
