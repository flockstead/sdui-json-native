/// 読み手が見る文字の種類。
extension SduiHtml {
    static func string(_ scalars: some Sequence<UInt32>) -> String {
        var view = String.UnicodeScalarView()
        for value in scalars { if let scalar = Unicode.Scalar(value) { view.append(scalar) } }
        return String(view)
    }

    static func isLetter(_ c: UInt32?) -> Bool {
        guard let c else { return false }
        return 0x61...0x7A ~= c || 0x41...0x5A ~= c
    }

    static func isDigit(_ c: UInt32) -> Bool { 0x30...0x39 ~= c }

    /// HTML の空白（全角の空白・改行しない空白は文字のまま残す）。
    static func isWhite(_ c: UInt32) -> Bool { c == blank || c == tab || c == newline || c == carriageReturn || c == 0x0C }

    static let tab: UInt32 = 0x09
    static let newline: UInt32 = 0x0A
    static let carriageReturn: UInt32 = 0x0D
    static let blank: UInt32 = 0x20
    static let bang: UInt32 = 0x21
    static let quote: UInt32 = 0x22
    static let hash: UInt32 = 0x23
    static let amp: UInt32 = 0x26
    static let apostrophe: UInt32 = 0x27
    static let dash: UInt32 = 0x2D
    static let slash: UInt32 = 0x2F
    static let semicolon: UInt32 = 0x3B
    static let less: UInt32 = 0x3C
    static let equals: UInt32 = 0x3D
    static let greater: UInt32 = 0x3E
    static let question: UInt32 = 0x3F
}
