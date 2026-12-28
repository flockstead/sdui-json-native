package io.github.flockstead.sdui.testcli

import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.JsonValueParseException
import io.github.flockstead.sdui.core.document.SduiComponentLibrary
import io.github.flockstead.sdui.core.document.SduiDocumentException
import java.io.File
import java.io.IOException

/** 引数・ファイルの誤り。[SduiTestCli.run] が [message] をエラー出力に書いて [SduiTestCli.USAGE] で終わる。 */
internal class CliFailure(override val message: String) : Exception(message)

/** 読んだ引数。[options] は値を取るオプション、[paths] はオプションでない引数。 */
internal class CliInput(val options: Map<String, String>, val paths: List<String>, val json: Boolean) {
    /** `--data` のデータの契約。書いていなければ `null`。 */
    fun contract(): DataContract? = options["--data"]?.let(::readContract)

    /** `--component-library` の部品の束の JSON。書いていなければ `null`。 */
    fun libraryJson(): JsonValue? = options["--component-library"]?.let { readJson(File(it), "部品の束") }

    /** [json]（[libraryJson]）を部品の束として読む。`null` なら空の束。 */
    fun library(json: JsonValue?): SduiComponentLibrary = try {
        json?.let(SduiComponentLibrary::parse) ?: SduiComponentLibrary.EMPTY
    } catch (e: SduiDocumentException) {
        throw CliFailure("部品の束のルートが読めない（${options["--component-library"]}）: ${e.message}")
    }

    companion object {
        /** [args] を読む。[valueOptions] は値を取るオプションの名前。知らないオプション・値の欠け・重なりは [usage] を付けて断る。 */
        fun parse(args: List<String>, valueOptions: Set<String>, usage: String): CliInput {
            val options = HashMap<String, String>()
            val paths = mutableListOf<String>()
            var json = false
            var i = 0
            while (i < args.size) {
                val arg = args[i]
                when {
                    arg == "--json" -> json = true
                    arg in valueOptions -> {
                        val value = args.getOrNull(i + 1)
                        if (value == null || value.startsWith("--") || arg in options) throw CliFailure(usage)
                        options[arg] = value
                        i++
                    }
                    arg.startsWith("--") -> throw CliFailure("$usage\n知らないオプション: $arg")
                    else -> paths += arg
                }
                i++
            }
            return CliInput(options, paths, json)
        }
    }
}

/** データの契約のファイルを読む。 */
internal fun readContract(path: String): DataContract = DataContract.parse(readJson(File(path), "データの契約")).getOrElse {
    throw CliFailure("データの契約が読めない（$path）: ${it.message}")
}

/** JSON のファイルを読む。[label] は誤りの文に出す名前。 */
internal fun readJson(file: File, label: String): JsonValue = try {
    JsonValue.parse(file.readBytes())
} catch (e: IOException) {
    throw CliFailure("${label}が読めない（${file.path}）: ${e.message}")
} catch (e: JsonValueParseException) {
    throw CliFailure("${label}が JSON として読めない（${file.path}）: ${e.message}")
}

/** フォルダの下（入れ子も）の `*.json` を、フォルダからのパスの順に並べる。 */
internal fun jsonFiles(folder: File, ignoreCase: Boolean = false): List<File> =
    folder.walkTopDown().filter { it.isFile && it.extension.equals("json", ignoreCase) }.sortedBy { it.relativeTo(folder).invariantSeparatorsPath }.toList()
