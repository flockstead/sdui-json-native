/// Markdown の読み手が使う文字の種類。どれも ASCII と全角の空白だけで決め、Unicode の版に依らない。
extension SduiMarkdown {
    static let nl: UInt32 = 0x0A
    static let tab: UInt32 = 0x09
    static let space: UInt32 = 0x20
    static let ideographicSpace: UInt32 = 0x3000
    static let hash: UInt32 = 0x23
    static let star: UInt32 = 0x2A
    static let underscore: UInt32 = 0x5F
    static let tilde: UInt32 = 0x7E
    static let dash: UInt32 = 0x2D
    static let plus: UInt32 = 0x2B
    static let dot: UInt32 = 0x2E
    static let colon: UInt32 = 0x3A
    static let backtick: UInt32 = 0x60
    static let backslash: UInt32 = 0x5C
    static let less: UInt32 = 0x3C
    static let greater: UInt32 = 0x3E
    static let bracketOpen: UInt32 = 0x5B
    static let bracketClose: UInt32 = 0x5D
    static let parenOpen: UInt32 = 0x28
    static let parenClose: UInt32 = 0x29
    static let digit0: UInt32 = 0x30
    static let digit9: UInt32 = 0x39

    static func isSpace(_ c: UInt32) -> Bool { c == space || c == tab || c == nl || c == ideographicSpace }
    static func isAsciiLetter(_ c: UInt32) -> Bool { (0x61...0x7A).contains(c) || (0x41...0x5A).contains(c) }
    static func isAlnum(_ c: UInt32) -> Bool { isAsciiLetter(c) || (digit0...digit9).contains(c) }
    static func isPunct(_ c: UInt32) -> Bool {
        (0x21...0x2F).contains(c) || (0x3A...0x40).contains(c) || (0x5B...0x60).contains(c) || (0x7B...0x7E).contains(c)
    }
    static func isBlank(_ line: [UInt32]) -> Bool { line.allSatisfy { $0 == space || $0 == tab } }

    static func trim(_ line: [UInt32]) -> [UInt32] {
        var a = 0
        var b = line.count
        while a < b, line[a] == space || line[a] == tab { a += 1 }
        while b > a, line[b - 1] == space || line[b - 1] == tab { b -= 1 }
        return Array(line[a..<b])
    }

    static func string<S: Sequence>(_ cps: S) -> String where S.Element == UInt32 {
        var s = String.UnicodeScalarView()
        // 入力の Unicode scalar をそのまま戻すだけなので、どれも Unicode.Scalar になる。
        for c in cps { if let scalar = Unicode.Scalar(c) { s.append(scalar) } }
        return String(s)
    }
}
