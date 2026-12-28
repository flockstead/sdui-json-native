/// 失敗を足す（何の確かめか・確かめた先・説明）。
typealias ScreenTestFail = (SduiScreenTestFailure.Check, String, String) -> Void

/// UTF-16 の順に並べる（Kotlin の `String` の並びと同じ。失敗の並びを両実装でそろえる）。
func utf16Sorted<S: Sequence>(_ keys: S) -> [String] where S.Element == String {
    keys.sorted(by: JsonValue.utf16Less)
}

/// 画面のテストの `setData` が書ける名前（仕様 11.5 節。引き方は画面と同じく、その場所から見える `data`）。`screen` は画面の `data` と
/// `given.data`・`data` の手順で値を渡した名前、`path` は手順で指したノードまでの道（`onResult` は画面の `data` で走るので空）。
@MainActor
final class ScreenTestDataReach {
    /// コードポイントの並びで引く。
    private var screen: Set<[Unicode.Scalar]> = []
    var path: [SduiNode] = []

    func add(_ names: some Sequence<String>) {
        for name in names { screen.insert(Array(name.unicodeScalars)) }
    }

    func sees(_ name: String) -> Bool {
        screen.contains(Array(name.unicodeScalars)) || path.contains { $0.data.exactValue(forKey: name) != nil }
    }
}

/// 末尾が項目の番号（`[0]`・`[12]`。先頭の 0 は 0 だけ）か。画面のユニットテストの実行器が `id[番号]` と読む形。Kotlin の `INDEX_SUFFIX` と同じ。
func endsWithIndex(_ name: String) -> Bool {
    let scalars = Array(name.unicodeScalars)
    guard scalars.last == "]", let open = scalars.lastIndex(of: "[") else { return false }
    let digits = scalars[(open + 1)..<(scalars.count - 1)]
    guard !digits.isEmpty, digits.allSatisfy({ $0.value >= 0x30 && $0.value <= 0x39 }) else { return false }
    return digits.count == 1 || digits.first != "0"
}

/// ノードの `props` の `key` が定数ならその値。式なら `nil`。
func constantProp(_ node: SduiNode, _ key: String) -> JsonValue? {
    switch node.propsBinding {
    case let .constant(value): return value[key]
    case let .object(fields):
        if case let .constant(value)? = fields[key] { return value }
        return nil
    default: return nil
    }
}

/// 画面のテストの `expect.text` が比べる、ノードに出る文字。`props` は評価した `props`。`spans` のある `text` は、描くときと同じく
/// `text` を使わず、部分の `text` をつなぐ（読めない部分は空文字。仕様 13.6 節）。無ければ `text`・`title`・`label` の順に引く。
func screenTestText(type: String, props: [String: JsonValue]) -> JsonValue {
    guard type == "text", let spans = props.exactValue(forKey: "spans")?.arrayValue else {
        return ["text", "title", "label"].lazy.compactMap { props.exactValue(forKey: $0) }.first ?? .null
    }
    return .string(spans.prefix(SduiTextSpan.maxSpans).map { span in
        switch span.objectValue?.exactValue(forKey: "text") {
        case let text? where text.stringValue != nil || text.numberValue != nil || text.boolValue != nil: SduiTemplate.embed(text)
        default: ""
        }
    }.joined())
}
