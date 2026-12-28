package io.github.flockstead.sdui.testcli

import java.io.ByteArrayOutputStream
import java.io.PrintStream

/** コマンドを回した結果（終わりの番号と、出した文字）。 */
internal class Run(val code: Int, val out: String, val err: String)

/** `sdui-test.jar <args>` と同じ入口を回す。 */
internal fun runCli(vararg args: String): Run {
    val out = ByteArrayOutputStream()
    val err = ByteArrayOutputStream()
    val code = SduiTestCli.run(args.toList(), PrintStream(out, true, "UTF-8"), PrintStream(err, true, "UTF-8"))
    return Run(code, out.toString("UTF-8"), err.toString("UTF-8"))
}
