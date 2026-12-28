/// `list`・`grid` の項目のうち、`template` の `visible` が真で描くもの（仕様 14.1 節）。隠した項目は並びから外すので、
/// 描く並びと、端に近づいたか（`onEndReached`・`onStartReached`）を数える添字をここで決める。
/// 表は `schema/samples/lists/shown.json`。Kotlin の同じ名前の型と同じ。
package struct SduiShownItems: Sendable {
    /// 隠したものを含めた項目の数。
    package let count: Int
    /// 描く項目の番号（並びの順）。
    package let indices: [Int]
    /// 番号 → 描く並びの中の位置。何も隠していなければ `nil`（番号のまま）。
    private let places: [Int: Int]?

    /// `hidden` は隠した項目の番号。範囲の外の番号は無いものとみなす。
    package init(count: Int, hidden: Set<Int> = []) {
        let count = max(0, count)
        let indices = hidden.isEmpty ? Array(0 ..< count) : (0 ..< count).filter { !hidden.contains($0) }
        self.count = count
        self.indices = indices
        places = indices.count == count
            ? nil
            : Dictionary(uniqueKeysWithValues: indices.enumerated().map { ($0.element, $0.offset) })
    }

    private func place(_ index: Int) -> Int? {
        if let places { return places[index] }
        return index >= 0 && index < count ? index : nil
    }

    /// 番号 `index` の項目を描くか。
    package func isShown(_ index: Int) -> Bool { place(index) != nil }

    /// 末尾に近いかを数える添字（描いている項目だけを末尾から数える。末尾の項目が `count - 1`）。描かない項目は `nil`。
    package func endIndex(_ index: Int) -> Int? { place(index).map { count - indices.count + $0 } }

    /// 先頭に近いかを数える添字（描いている項目だけを先頭から数える）。描かない項目は `nil`。
    package func startIndex(_ index: Int) -> Int? { place(index) }
}
