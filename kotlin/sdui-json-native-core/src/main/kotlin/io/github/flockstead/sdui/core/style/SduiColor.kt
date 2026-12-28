package io.github.flockstead.sdui.core.style

/**
 * 色（sRGB、各 0〜255）。範囲外の値は 0〜255 に丸めて持つ。
 *
 * JSON では `#RGB`・`#RGBA`・`#RRGGBB`・`#RRGGBBAA` で書く。テーマのトークンで書く形は #14 で決める
 * （そのときも、コアが解決してからこの型で渡す）。
 */
public class SduiColor(red: Int, green: Int, blue: Int, alpha: Int = 255) {
    public val red: Int = red.coerceIn(0, 255)
    public val green: Int = green.coerceIn(0, 255)
    public val blue: Int = blue.coerceIn(0, 255)

    /** 不透明度。255 で不透明。 */
    public val alpha: Int = alpha.coerceIn(0, 255)

    override fun equals(other: Any?): Boolean =
        other is SduiColor && other.red == red && other.green == green && other.blue == blue && other.alpha == alpha

    override fun hashCode(): Int = ((red * 31 + green) * 31 + blue) * 31 + alpha

    /** `#RRGGBBAA`（大文字）。共有のテスト表はこの形で比べる。 */
    override fun toString(): String =
        "#" + listOf(red, green, blue, alpha).joinToString("") { HEX[it shr 4].toString() + HEX[it and 0xF] }

    public companion object {
        private const val HEX = "0123456789ABCDEF"

        /** `#RGB`・`#RGBA`・`#RRGGBB`・`#RRGGBBAA`（大文字小文字は問わない）を読みます。読めなければ `null`。 */
        public fun parse(text: String): SduiColor? {
            if (!text.startsWith("#")) return null
            val digits = text.substring(1).map { hexValue(it) ?: return null }
            return when (digits.size) {
                3, 4 -> {
                    val v = digits.map { it * 17 }
                    SduiColor(v[0], v[1], v[2], if (digits.size == 4) v[3] else 255)
                }
                6, 8 -> {
                    val v = (digits.indices step 2).map { digits[it] * 16 + digits[it + 1] }
                    SduiColor(v[0], v[1], v[2], if (digits.size == 8) v[3] else 255)
                }
                else -> null
            }
        }

        private fun hexValue(c: Char): Int? = when (c) {
            in '0'..'9' -> c - '0'
            in 'A'..'F' -> c - 'A' + 10
            in 'a'..'f' -> c - 'a' + 10
            else -> null
        }
    }
}
