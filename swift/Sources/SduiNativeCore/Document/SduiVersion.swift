/// 文書のルートの `version`（画面・アプリの骨格・部品の束で共通）。無ければ読める版 `supported`。1〜1,000,000 の整数でなければ
/// 報告して `supported`、`supported` より新しければ報告してその版。
func parseVersion(_ value: JsonValue?, supported: Int, issues: inout [SduiIssue]) -> Int {
    guard let value else { return supported }
    guard let n = value.numberValue, n == n.rounded(), n >= 1, n <= 1_000_000 else {
        issues.append(SduiIssue(.invalidVersion, at: "version", "version must be a positive integer"))
        return supported
    }
    let version = Int(n)
    if version > supported {
        issues.append(SduiIssue(.unsupportedVersion, at: "version", "version \(version) is newer than \(supported)"))
    }
    return version
}
