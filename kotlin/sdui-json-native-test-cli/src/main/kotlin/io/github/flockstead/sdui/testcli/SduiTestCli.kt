package io.github.flockstead.sdui.testcli

import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.JsonValueParseException
import io.github.flockstead.sdui.core.SduiIssue
import io.github.flockstead.sdui.core.document.SduiComponentLibrary
import io.github.flockstead.sdui.core.document.SduiDocument
import io.github.flockstead.sdui.core.document.SduiDocumentException
import io.github.flockstead.sdui.core.testing.SduiScreenTest
import io.github.flockstead.sdui.core.testing.SduiScreenTestResult
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeoutOrNull
import java.io.File
import java.io.FileDescriptor
import java.io.FileOutputStream
import java.io.IOException
import java.io.PrintStream
import kotlin.system.exitProcess

/**
 * 画面 JSON のユニットテスト（仕様 `docs/spec/screen-tests.md`）を、画面のフォルダとテストのフォルダから回すコマンド。
 *
 * ```
 * java -jar sdui-test.jar <画面のフォルダ> <テストのフォルダ> [--json] [--data <データの契約>] [--component-library <部品の束>]
 * ```
 *
 * テストのフォルダの下の `*.json`（入れ子のフォルダも）を 1 つずつ読む。ファイルは `{"screen": "<画面の名前>", "tests": [テスト…]}` で、
 * 画面は `<画面のフォルダ>/<画面の名前>.json`。全部通れば 0、落ちたテストがあれば 1、引数・ファイルの誤りは 2 で終わる。
 * `--data` はデータの契約（`schema/data-contract.schema.json`）。当たるデータソースは、テストに書かなければ見本の応答で始める。
 * `--component-library` は部品の束（仕様 1.6 節。配信の `/v1/components/<アプリ>`）。画面が使う `@component/…` をここから展開する。
 *
 * 1 つ目の引数が `explore` なら、画面の状態をたどる検査（[ExploreCommand]、`docs/spec/screen-explore.md`）を回す。
 * `contract` なら、本番の API の応答がデータの契約の見本と同じ形かを比べる（[ContractCommand]）。
 */
public object SduiTestCli {
    /** 終わりの番号: 全部通った。 */
    public const val PASSED: Int = 0

    /** 終わりの番号: 落ちたテストがある。 */
    public const val FAILED: Int = 1

    /** 終わりの番号: 引数・ファイルが読めない。 */
    public const val USAGE: Int = 2

    /** 1 つのテストの時間切れ（ミリ秒）。偽の取得・ハンドラは待たないので、届くのは実行器の不具合のときだけ。 */
    private const val TIMEOUT_MS = 10_000L

    /** [args] で回し、終わりの番号を返す（[exitProcess] は呼ばない）。 */
    public fun run(args: List<String>, out: PrintStream, err: PrintStream): Int = try {
        when (args.firstOrNull()) {
            "explore" -> ExploreCommand.run(args.drop(1), out)
            "contract" -> ContractCommand.run(args.drop(1), out)
            else -> runTests(args, out, err)
        }
    } catch (e: CliFailure) {
        err.println(e.message)
        USAGE
    }

    private fun runTests(args: List<String>, out: PrintStream, err: PrintStream): Int {
        val input = CliInput.parse(args, VALUE_OPTIONS, USAGE_TEXT)
        val paths = input.paths
        if (paths.size != 2) throw CliFailure(USAGE_TEXT)
        val screens = File(paths[0])
        val tests = File(paths[1])
        for (dir in listOf(screens, tests)) {
            if (!dir.isDirectory) throw CliFailure("フォルダが無い: $dir")
        }
        val contract = input.contract()
        val library = input.library(input.libraryJson())
        // 束の中身の誤りは画面のパースでは報告されない（束を読んだ側が出す）。落ちにはせず、注意として出す。
        if (library.issues.isNotEmpty()) {
            err.println("注意 部品の束: ${library.issues.size} 件の報告（${library.issues.take(3).joinToString { "${it.code.rawValue} ${it.location}" }}）")
        }
        val files = jsonFiles(tests)
        if (files.isEmpty()) throw CliFailure("テストのファイル（*.json）が無い: $tests")
        val outcomes = mutableListOf<Outcome>()
        for (file in files) {
            val relative = file.relativeTo(tests).invariantSeparatorsPath
            val loaded = load(file, relative, screens, library)
            for ((index, written) in loaded.tests.withIndex()) {
                val test = contract?.withDefaults(loaded.document, written) ?: written
                val result = runBlocking { withTimeoutOrNull(TIMEOUT_MS) { SduiScreenTest.run(loaded.document, test) } }
                outcomes += Outcome(relative, loaded.screen, index, result, loaded.document.issues)
            }
        }
        if (input.json) printJson(outcomes, out) else printText(outcomes, out)
        return if (outcomes.all { it.result?.passed == true }) PASSED else FAILED
    }

    /** 1 つのテストの結果。[result] が `null` なら時間切れ。 */
    private class Outcome(val file: String, val screen: String, val index: Int, val result: SduiScreenTestResult?, val parseIssues: List<SduiIssue>) {
        val label: String get() = result?.name ?: "#$index"
    }

    /** 1 つのテストのファイル。 */
    private class Loaded(val screen: String, val document: SduiDocument, val tests: List<JsonValue>)

    private fun load(file: File, relative: String, screens: File, library: SduiComponentLibrary): Loaded {
        fun fail(message: String): Nothing = throw CliFailure("$relative: $message")
        val value = try {
            JsonValue.parse(file.readBytes())
        } catch (e: IOException) {
            fail("読めない: ${e.message}")
        } catch (e: JsonValueParseException) {
            fail("JSON として読めない: ${e.message}")
        }
        val screen = value["screen"]?.stringValue ?: fail("screen（画面の名前）が無い")
        val tests = value["tests"]?.arrayValue ?: fail("tests（テストの配列）が無い")
        // 画面の名前でフォルダの外を指さない（`../` や絶対パスを断る）。
        val screenFile = File(screens, "$screen.json")
        val inside = screenFile.canonicalFile.toPath().startsWith(screens.canonicalFile.toPath())
        if (screen.isEmpty() || !inside) fail("画面の名前が不正: $screen")
        if (!screenFile.isFile) fail("画面が無い: $screenFile")
        val document = try {
            SduiDocument.parse(JsonValue.parse(screenFile.readBytes()), library)
        } catch (e: IOException) {
            fail("画面が読めない: ${e.message}")
        } catch (e: JsonValueParseException) {
            fail("画面が JSON として読めない: ${e.message}")
        } catch (e: SduiDocumentException) {
            fail("画面のルートが読めない: ${e.message}")
        }
        return Loaded(screen, document, tests)
    }

    private const val USAGE_TEXT = "使い方: java -jar sdui-test.jar <画面のフォルダ> <テストのフォルダ> [--json] [--data <データの契約>] [--component-library <部品の束>]"

    private val VALUE_OPTIONS = setOf("--data", "--component-library")

    private fun printText(outcomes: List<Outcome>, out: PrintStream) {
        val warned = mutableSetOf<String>()
        for (o in outcomes) {
            if (o.parseIssues.isNotEmpty() && warned.add(o.screen)) {
                out.println("注意 ${o.screen}: 画面の読み込みで ${o.parseIssues.size} 件の報告（${o.parseIssues.take(3).joinToString { "${it.code.rawValue} ${it.location}" }}）")
            }
            val result = o.result
            when {
                result == null -> out.println("NG  ${o.file} ${o.label}: 時間切れ")
                result.passed -> out.println("OK  ${o.file} ${o.label}")
                else -> {
                    out.println("NG  ${o.file} ${o.label}")
                    for (f in result.failures) {
                        val where = if (f.step < 0) "テスト" else "手順 ${f.step}"
                        out.println("    $where ${f.check.rawValue}${if (f.target.isEmpty()) "" else " ${f.target}"}: ${f.message}")
                    }
                }
            }
        }
        val failed = outcomes.count { it.result?.passed != true }
        out.println("${outcomes.size} 件中 ${outcomes.size - failed} 件が通り、$failed 件が落ちた")
    }

    private fun printJson(outcomes: List<Outcome>, out: PrintStream) {
        val list = outcomes.map { o ->
            val result = o.result
            val failures = result?.failures?.map { f ->
                JsonValue.Object(
                    linkedMapOf(
                        "step" to JsonValue.Number(f.step.toDouble()),
                        "check" to JsonValue.Str(f.check.rawValue),
                        "target" to JsonValue.Str(f.target),
                        "message" to JsonValue.Str(f.message),
                    ),
                )
            } ?: listOf(JsonValue.Object(mapOf("step" to JsonValue.Number(-1.0), "check" to JsonValue.Str("timeout"), "target" to JsonValue.Str(""), "message" to JsonValue.Str("時間切れ"))))
            JsonValue.Object(
                linkedMapOf(
                    "file" to JsonValue.Str(o.file),
                    "screen" to JsonValue.Str(o.screen),
                    "index" to JsonValue.Number(o.index.toDouble()),
                    "name" to (result?.name?.let { JsonValue.Str(it) } ?: JsonValue.Null),
                    "passed" to JsonValue.Bool(result?.passed == true),
                    "failures" to JsonValue.Array(failures),
                ),
            )
        }
        out.println(JsonValue.Object(mapOf("results" to JsonValue.Array(list))).canonicalJson)
    }
}

/** `java -jar sdui-test.jar` の入り口。 */
public fun main(args: Array<String>) {
    // 端末のロケールによらず UTF-8 で書く（日本語の名前・文言が化けないように）。
    val out = PrintStream(FileOutputStream(FileDescriptor.out), true, "UTF-8")
    val err = PrintStream(FileOutputStream(FileDescriptor.err), true, "UTF-8")
    exitProcess(SduiTestCli.run(args.toList(), out, err))
}
