/// 文字列を正規化せず、コードポイントの並びで比べます。Swift の `==` は正規等価で比べるので、NFD の「か + U+3099」と「が」が
/// 同じになります。キー・id・URL・表示中の文字を Kotlin と同じに見分けるときに使います。
@_spi(Renderer) public func sameText(_ a: String, _ b: String) -> Bool {
    a.unicodeScalars.elementsEqual(b.unicodeScalars)
}

/// ``sameText(_:_:)-(String,_)`` と同じ。どちらも `nil` なら同じとみなします。
@_spi(Renderer) public func sameText(_ a: String?, _ b: String?) -> Bool {
    switch (a, b) {
    case (nil, nil): true
    case let (a?, b?): sameText(a, b)
    default: false
    }
}
