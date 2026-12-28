/// 画面の `state` に `given.state` を重ねる。オブジェクトどうしは入れ子まで重ね、ほか（`null` を含む）は置き換える。画面のユニットテストと状態をたどる検査で同じ。
/// 正規等価なキーが既にあれば、その綴りのまま重ねる（`Dictionary` の添字。Store の書き込みと同じ）。
func mergeGivenState(_ base: JsonValue, _ over: [String: JsonValue]) -> JsonValue {
    var out = base.objectValue ?? [:]
    for (key, value) in over { out[key] = merge(out[key], value) }
    return .object(out)
}

private func merge(_ base: JsonValue?, _ over: JsonValue) -> JsonValue {
    guard case let .object(b)? = base, case let .object(o) = over else { return over }
    var out = b
    for (key, value) in o { out[key] = merge(out[key], value) }
    return .object(out)
}
