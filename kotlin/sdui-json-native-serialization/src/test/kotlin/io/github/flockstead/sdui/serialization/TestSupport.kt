package io.github.flockstead.sdui.serialization

import io.github.flockstead.sdui.core.JsonValue
import java.io.File
import kotlin.test.fail

/** 組から object を作る。 */
internal fun obj(vararg pairs: Pair<String, JsonValue>): JsonValue = JsonValue.Object(pairs.toMap())

/** 両 OS のテストが読む表（`schema/samples` の中の [path]）の行。 */
internal fun sampleCases(path: String): List<JsonValue> {
    val root = System.getProperty("sdui.samplesDir") ?: fail("sdui.samplesDir is not set")
    return JsonValue.parse(File(root, path).readBytes())["cases"]?.arrayValue ?: fail("cases are missing")
}
