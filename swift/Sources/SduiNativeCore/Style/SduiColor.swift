/// 色（sRGB、各 0〜255）。
///
/// JSON では `#RGB`・`#RGBA`・`#RRGGBB`・`#RRGGBBAA` で書く。テーマのトークンで書く形は #14 で決める
/// （そのときも、コアが解決してからこの型で渡す）。
public struct SduiColor: Sendable, Hashable, CustomStringConvertible {
    public var red: UInt8
    public var green: UInt8
    public var blue: UInt8
    /// 不透明度。255 で不透明。
    public var alpha: UInt8

    public init(red: UInt8, green: UInt8, blue: UInt8, alpha: UInt8 = 255) {
        self.red = red
        self.green = green
        self.blue = blue
        self.alpha = alpha
    }

    /// `#RGB`・`#RGBA`・`#RRGGBB`・`#RRGGBBAA`（大文字小文字は問わない）を読みます。読めなければ `nil`。
    public static func parse(_ text: String) -> SduiColor? {
        let units = Array(text.utf16)
        guard units.first == 0x23 else { return nil } // "#"
        var digits: [Int] = []
        for u in units.dropFirst() {
            guard let d = hexValue(u) else { return nil }
            digits.append(d)
        }
        switch digits.count {
        case 3, 4:
            let v = digits.map { UInt8($0 * 17) }
            return SduiColor(red: v[0], green: v[1], blue: v[2], alpha: digits.count == 4 ? v[3] : 255)
        case 6, 8:
            let v = stride(from: 0, to: digits.count, by: 2).map { UInt8(digits[$0] * 16 + digits[$0 + 1]) }
            return SduiColor(red: v[0], green: v[1], blue: v[2], alpha: digits.count == 8 ? v[3] : 255)
        default:
            return nil
        }
    }

    /// `#RRGGBBAA`（大文字）。共有のテスト表はこの形で比べる。
    public var description: String {
        let hex = Array("0123456789ABCDEF")
        return "#" + String([red, green, blue, alpha].flatMap { [hex[Int($0 >> 4)], hex[Int($0 & 0xF)]] })
    }

    private static func hexValue(_ u: UInt16) -> Int? {
        switch u {
        case 0x30...0x39: Int(u - 0x30)
        case 0x41...0x46: Int(u - 0x41 + 10)
        case 0x61...0x66: Int(u - 0x61 + 10)
        default: nil
        }
    }
}
