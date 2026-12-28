import Foundation
@testable import SduiNativeCore
import XCTest

/// 動画・共有の URL の読み方。`URL(string:)` が断るか（iOS 16）は OS の版で違うので、読み直すときの文字を見る。
final class UrlTextTests: XCTestCase {
    func testEscapesOnlyWhatAUrlCannotHold() {
        for (text, expected) in [
            ("https://example.com/a/b.mp4?x=1&y=%E3%81%82#t", "https://example.com/a/b.mp4?x=1&y=%E3%81%82#t"),
            ("https://example.com/夏 祭り.mp4", "https://example.com/%E5%A4%8F%20%E7%A5%AD%E3%82%8A.mp4"),
            ("https://example.com/か\u{3099}❤️", "https://example.com/%E3%81%8B%E3%82%99%E2%9D%A4%EF%B8%8F"),
            ("a\"<>\\^`{|}\u{7F}\n", "a%22%3C%3E%5C%5E%60%7B%7C%7D%7F%0A"),
            ("", ""),
        ] {
            XCTAssertEqual(SduiUrlText.escaped(text), expected)
            XCTAssertEqual(SduiUrlText.escaped(expected), expected, "2 回変えている")
        }
    }

    func testReadsUrlsWithJapaneseAndSpaces() {
        XCTAssertEqual(SduiUrlText.url("https://example.com/夏 祭り.mp4")?.absoluteString, "https://example.com/%E5%A4%8F%20%E7%A5%AD%E3%82%8A.mp4")
        for (text, expected) in [
            ("https://example.com/a?name=春&q=T%26C", "https://example.com/a?name=%E6%98%A5&q=T%26C"),
            ("mailto:a@example.com?subject=お問い合わせ&body=T%26C", "mailto:a@example.com?subject=%E3%81%8A%E5%95%8F%E3%81%84%E5%90%88%E3%82%8F%E3%81%9B&body=T%26C"),
            ("https://example.com/%E5%A4%8F 祭.mp4", "https://example.com/%E5%A4%8F%20%E7%A5%AD.mp4"),
            ("https://example.com?u=https://example.com/夏", "https://example.com?u=https://example.com/%E5%A4%8F"),
            ("https://example.com", "https://example.com"),
        ] {
            XCTAssertEqual(SduiUrlText.url(text)?.absoluteString, expected)
        }
        XCTAssertEqual(SduiUrlText.url("https://日本語.example/夏")?.path, "/夏")
        XCTAssertEqual(SduiUrlText.url("https://example.com/a.mp4")?.scheme, "https")
    }
}
