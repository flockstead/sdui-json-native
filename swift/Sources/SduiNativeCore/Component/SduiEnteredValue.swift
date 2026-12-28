/// `value` を書いた入力（仕様 13.1 節「サーバの値を映す」）が、入れた値を見せておく間の様子。Kotlin の `SduiEnteredValue` と同じ。
///
/// 部品は `shown` があればそれを、無ければ `value` の式の値を出す。入れた値は `onChange` の列が終わる（`settled()`）まで見せ、
/// 終わったら `value` の式の値に戻る（列が取り直していれば新しい値、失敗して何も変わっていなければ元の値）。
/// 表は `schema/samples/entered-value/basic.json`。
@_spi(Renderer) public struct SduiEnteredValue: Sendable, Hashable {
    /// 入れた値を `onChange` の列で読む一時スコープの名前（`${value}`）。
    public static let scope = "value"

    /// `value` の式の値の代わりに見せる値。`nil` なら式の値を見せる。
    public let shown: JsonValue?
    /// 動かし始める前の `shown`（slider を指で動かしている間だけ）。
    private let before: JsonValue?
    private let isMoving: Bool

    public init() {
        self.init(shown: nil)
    }

    private init(shown: JsonValue?, before: JsonValue? = nil, isMoving: Bool = false) {
        self.shown = shown
        self.before = before
        self.isMoving = isMoving
    }

    /// 指で動かしている間の値（slider）。まだ `onChange` は実行しない。
    public func moved(_ value: JsonValue) -> SduiEnteredValue {
        SduiEnteredValue(shown: value, before: isMoving ? before : shown, isMoving: true)
    }

    /// 動かし始めた所に戻して離した（`onChange` は実行しない）。前に見せていたものに戻る。
    public func released() -> SduiEnteredValue {
        isMoving ? SduiEnteredValue(shown: before) : self
    }

    /// `value` を入れて `onChange` を実行した。`accepted` が偽（`concurrency: "drop"` で捨てられた）なら、前に見せていたものに戻る。
    public func entered(_ value: JsonValue, accepted: Bool) -> SduiEnteredValue {
        SduiEnteredValue(shown: accepted ? value : isMoving ? before : shown)
    }

    /// `onChange` の列が全部終わった。指で動かしている間なら、その値は見せ続ける。
    public func settled() -> SduiEnteredValue {
        isMoving ? SduiEnteredValue(shown: shown, before: nil, isMoving: true) : SduiEnteredValue()
    }
}
