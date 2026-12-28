package io.github.flockstead.sdui.compose

import java.io.ByteArrayOutputStream
import java.nio.CharBuffer
import java.nio.charset.CodingErrorAction
import java.util.zip.DataFormatException
import java.util.zip.Deflater
import java.util.zip.Inflater

/**
 * `Bundle` に置く長い文字列（画面の `state`）を縮める。
 *
 * 履歴に積んだ画面の数だけ `state` を保存するので、そのまま置くと、大きい `state` の画面を何十枚も積んだときに OS の上限（1 回の
 * やり取りで約 1 MB）を超え、アプリが裏に回った所で落ちる。`Bundle` の文字列は 1 文字 2 バイトで、初めの `state` と今の
 * `state` はほとんど同じなので、縮めるとふつうは 1〜2 割になる。
 */
internal object SduiSavedText {
    /** これより短い文字列は、縮めずにそのまま置く。 */
    private const val MIN_LENGTH = 256
    private const val CHUNK = 4_096

    /** `Bundle` に置く値（短ければ [text] のまま、長ければ縮めたバイト列）。 */
    fun pack(text: String): Any {
        if (text.length < MIN_LENGTH) return text
        val deflater = Deflater()
        try {
            deflater.setInput(utf8(text))
            deflater.finish()
            val out = ByteArrayOutputStream()
            val chunk = ByteArray(CHUNK)
            while (!deflater.finished()) out.write(chunk, 0, deflater.deflate(chunk))
            return out.toByteArray()
        } finally {
            deflater.end()
        }
    }

    /** UTF-8 のバイト列。対のないサロゲートは、JSON を読むときと同じ U+FFFD にする（`toByteArray` は `?` にする）。 */
    private fun utf8(text: String): ByteArray {
        val encoder = Charsets.UTF_8.newEncoder().onMalformedInput(CodingErrorAction.REPLACE).replaceWith("\uFFFD".toByteArray(Charsets.UTF_8))
        val bytes = encoder.encode(CharBuffer.wrap(text))
        return ByteArray(bytes.remaining()).also { bytes.get(it) }
    }

    /**
     * [pack] した値を文字列に戻す。値が無い・知らない型なら `null`。壊れていれば空の文字列（読む側が「読めない」と報告する）。
     * 戻した長さが [maxBytes] を超えたら、そこで止める（読む側が「大きすぎる」と報告する）。
     */
    fun unpack(saved: Any?, maxBytes: Int): String? = when (saved) {
        is String -> saved
        is ByteArray -> inflate(saved, maxBytes)
        else -> null
    }

    private fun inflate(bytes: ByteArray, maxBytes: Int): String {
        val inflater = Inflater()
        try {
            inflater.setInput(bytes)
            val out = ByteArrayOutputStream()
            val chunk = ByteArray(CHUNK)
            while (!inflater.finished() && out.size() <= maxBytes) {
                val count = inflater.inflate(chunk)
                // 途中で切れている（続きの入力が無い）。
                if (count == 0 && !inflater.finished()) return ""
                out.write(chunk, 0, count)
            }
            return out.toString(Charsets.UTF_8.name())
        } catch (_: DataFormatException) {
            return ""
        } finally {
            inflater.end()
        }
    }
}
