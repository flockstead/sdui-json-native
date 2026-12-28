extension SduiStore {
    /// 部品の操作で決まった `value` を、`bind` の先 `path` に書く。描画の部品と同じく、書けないパス（途中が配列・文字列など）には書かずに、
    /// `bind` を書いた場所 `location` の `invalidProp` を `report` に渡して `false` を返す（呼ぶ側はイベントを走らせない）。`what` は報告の文の「何を」。
    func writeBound(_ value: JsonValue, at path: JsonPath, location: String, what: String, report: (SduiIssue) -> Void) -> Bool {
        do {
            try set(value, at: path)
            return true
        } catch {
            report(SduiIssue(.invalidProp, at: location, "cannot write the \(what): \(error)"))
            return false
        }
    }
}
