import Foundation

/// JSON に書いた URL の文字を読む（動画・共有）。
///
/// 日本語・空白の入った URL を、iOS 16 の `URL(string:)` は `nil` にする。iOS 17 以降は受け付けるが、書けない文字のある部分を `%` ごと
/// 変えるので、`%XX` と混ざった URL（`?name=春&q=T%26C`）は 2 回変わる。版で違わないように、先に書けない文字だけを `%XX` にする。
package enum SduiUrlText {
    package static func url(_ text: String) -> URL? {
        // ホストの日本語は `%XX` でなく OS の読み方（iOS 17 以降は punycode）に任せる。
        let start = hostEnd(text)
        return URL(string: text[..<start] + escaped(String(text[start...]))) ?? URL(string: escaped(text))
    }

    /// `//` の後ろのホストの終わり。ホストの無い URL（`mailto:` など）は先頭。
    private static func hostEnd(_ text: String) -> String.Index {
        guard let slashes = text.range(of: "//"), !text[..<slashes.lowerBound].contains(where: { "/?#".contains($0) }) else { return text.startIndex }
        return text[slashes.upperBound...].firstIndex { "/?#".contains($0) } ?? text.endIndex
    }

    /// URL に書けない文字（ASCII でない文字・空白・`"<>\^`{|}`・制御文字）だけを、UTF-8 の `%XX` にする。`%` は変えない（もう変えて
    /// ある URL を 2 回変えないように）。
    package static func escaped(_ text: String) -> String {
        let hex = Array("0123456789ABCDEF".utf8)
        let illegal = Set(" \"<>\\^`{|}".utf8)
        var out: [UInt8] = []
        for byte in text.utf8 {
            if byte > 0x20, byte < 0x7F, !illegal.contains(byte) {
                out.append(byte)
            } else {
                out += [0x25, hex[Int(byte >> 4)], hex[Int(byte & 0xF)]]
            }
        }
        return String(decoding: out, as: UTF8.self)
    }
}
