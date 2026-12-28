package io.github.flockstead.sdui.core

import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals

/**
 * レンダラのための API の印（[SduiRendererApi]）が、共有の表 `schema/samples/renderer-api` と同じ型に付いているか。
 * Swift の `SduiRendererApiTests` と同じ表を読むので、片方の OS だけ印を付け忘れると赤になる。
 */
class SduiRendererApiTest {
    private val table = Samples.table("renderer-api/marked.json")

    private fun names(key: String): List<String> = checkNotNull(table[key]?.arrayValue) { key }.mapNotNull { it.stringValue }

    private val sources = File(Samples.root, "../../kotlin/sdui-json-native-core/src/main").walk()
        .filter { it.extension == "kt" }.map { it.readText() }.toList()

    /** [indent] だけ下がった所で宣言した公開の型の名前を、印が付いているかで分けたもの。 */
    private fun declared(indent: String): Map<Boolean, List<String>> {
        val pattern = Regex(
            "^((?:$indent@.*\\n)*)${indent}public (?:\\w+ )*?(?:class|interface|object|typealias) (\\w+)",
            RegexOption.MULTILINE,
        )
        return sources.flatMap { pattern.findAll(it) }
            .groupBy({ "@SduiRendererApi" in it.groupValues[1] }, { it.groupValues[2] })
            .mapValues { it.value.sorted() }
    }

    @Test
    fun markedTypesMatchTheSharedTable() {
        val types = declared("")
        assertEquals((names("types") + names("kotlinOnly")).sorted(), types[true])
        assertEquals((names("stable") + names("kotlinOnlyStable")).sorted(), types[false])
        assertEquals((names("components") + names("kotlinOnlyComponents")).sorted(), declared("    ")[true])
        val function = Regex("^ *@SduiRendererApi\\n *public (?:fun|val) (?:\\w+\\.)*(\\w+)", RegexOption.MULTILINE)
        val functions = sources.flatMap { function.findAll(it) }.map { it.groupValues[1] }.toSet()
        assertEquals(emptySet(), names("functions").toSet() - functions)
    }
}
