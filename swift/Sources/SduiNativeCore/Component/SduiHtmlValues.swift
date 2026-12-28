/// 属性の値の読み方。
extension SduiHtml {
    /// URL の前後の空白と、中のタブ・改行を外す（ブラウザと同じ）。`//` で始まれば `https:` を足す。
    static func address(_ text: String) -> String {
        var scalars = text.unicodeScalars.map(\.value)[...]
        while let first = scalars.first, first <= blank { scalars.removeFirst() }
        while let last = scalars.last, last <= blank { scalars.removeLast() }
        let url = scalars.filter { $0 != tab && $0 != newline && $0 != carriageReturn }
        return (url.starts(with: [slash, slash]) ? "https:" : "") + string(url)
    }

    /// `href`。空・スクリプトを動かす URL はリンクにしない（`nil`）。
    static func link(_ href: String) -> String? {
        let url = address(href)
        let scalars = url.unicodeScalars.map(\.value)
        let scheme = scalars.firstIndex(of: 0x3A).map { string(scalars[..<$0].map { 0x41...0x5A ~= $0 ? $0 + 0x20 : $0 }) } ?? ""
        return url.isEmpty || scheme == "javascript" || scheme == "vbscript" || scheme == "data" ? nil : url
    }

    /// `start`・`value` の整数（前の空白と符号を読み、後ろの文字は捨てる）。読めない・10 桁以上は `nil`。
    static func integer(_ text: String) -> Int64? {
        var rest = text.unicodeScalars.map(\.value).drop(while: isWhite)
        let minus = rest.first == dash
        if minus || rest.first == 0x2B { rest.removeFirst() }
        let digits = rest.prefix(while: isDigit)
        guard (1...9).contains(digits.count), let n = Int64(string(digits)) else { return nil }
        return minus ? -n : n
    }

    /// `style` の `width: 100px` のように、px で書いた大きさ（小数は切り捨て）。無い・px でなければ `nil`。
    static func stylePixels(_ style: String, _ name: String) -> Int? {
        for declaration in style.unicodeScalars.split(separator: ";") {
            let parts = declaration.split(separator: ":", maxSplits: 1)
            guard parts.count == 2 else { continue }
            let key = trimmed(lowered(parts[0]))
            let value = trimmed(lowered(parts[1]))
            guard key.elementsEqual(name.unicodeScalars.map(\.value)), value.suffix(2) == [0x70, 0x78] else { continue }
            if let n = pixels(string(value)) { return n }
        }
        return nil
    }

    /// マス・`tr` の横の揃え（`style` の `text-align`、無ければ `align`）。読めなければ `nil`。
    static func align(_ attributes: [String: String]) -> SduiAlignment? {
        // CSS と同じく、後に書いたものが勝つ。
        for declaration in (attributes["style"] ?? "").unicodeScalars.split(separator: ";").reversed() {
            let parts = declaration.split(separator: ":", maxSplits: 1)
            guard parts.count == 2, trimmed(lowered(parts[0])).elementsEqual("text-align".unicodeScalars.map(\.value)) else { continue }
            if let align = alignNamed(parts[1]) { return align }
        }
        return alignNamed((attributes["align"] ?? "").unicodeScalars[...])
    }

    private static func alignNamed(_ text: Substring.UnicodeScalarView) -> SduiAlignment? {
        // 後ろの `!important` は捨てる。
        switch string(lowered(text).drop(while: isWhite).prefix { 0x61...0x7A ~= $0 }) {
        case "left", "start", "justify": .start
        case "center": .center
        case "right", "end": .end
        default: nil
        }
    }

    static func trimmed(_ scalars: [UInt32]) -> ArraySlice<UInt32> {
        var rest = scalars.drop(while: isWhite)
        while let last = rest.last, isWhite(last) { rest.removeLast() }
        return rest
    }

    static func lowered(_ text: Substring.UnicodeScalarView) -> [UInt32] {
        text.map { 0x41...0x5A ~= $0.value ? $0.value + 0x20 : $0.value }
    }

    /// `width`・`height` の px。`50%` は読まない。読めない・6 桁以上は `nil`。
    static func pixels(_ text: String) -> Int? {
        let rest = trimmed(text.unicodeScalars.map(\.value))
        let digits = rest.prefix(while: isDigit)
        guard (1...5).contains(digits.count), rest.last != 0x25 else { return nil }
        return Int(string(digits))
    }
}
