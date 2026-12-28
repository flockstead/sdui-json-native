package io.github.flockstead.sdui.core.document

import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.SduiIssue

/**
 * 文書のルートの `version`（画面・アプリの骨格・部品の束で共通）。無ければ読める版 [supported]。1〜1,000,000 の整数でなければ
 * 報告して [supported]、[supported] より新しければ報告してその版。
 */
internal fun parseVersion(value: JsonValue?, supported: Int, issues: MutableList<SduiIssue>): Int {
    if (value == null) return supported
    val n = value.numberValue
    if (n == null || n % 1.0 != 0.0 || n < 1 || n > 1_000_000) {
        issues += SduiIssue(SduiIssue.Code.INVALID_VERSION, "version", "version must be a positive integer")
        return supported
    }
    val version = n.toInt()
    if (version > supported) {
        issues += SduiIssue(SduiIssue.Code.UNSUPPORTED_VERSION, "version", "version $version is newer than $supported")
    }
    return version
}
