#if canImport(SwiftUI)
@_spi(Renderer) import SduiNativeCore
import Foundation
import XCTest
@_spi(Renderer) @testable import SduiNative

/// `datePicker` の暦の部品と受け渡す日付の変換（仕様 13.1 節）。端末のどのタイムゾーンでも日がずれないこと。
final class SduiDateConversionTests: XCTestCase {
    func testRoundTripWithinThePickableRange() throws {
        for text in ["1582-10-15", "1582-10-16", "1900-02-28", "2000-02-29", "2024-02-29", "2026-11-21", "2026-12-31", "9999-12-31"] {
            let day = try XCTUnwrap(SduiDate(parsing: text))
            XCTAssertEqual(SduiDateConversion.day(SduiDateConversion.date(day))?.description, text)
        }
    }

    /// 日付の境目に近い UTC+14・UTC-12 でも、真夜中に夏時間へ変わる日（時計が 0 時から 1 時へ飛ぶ）でも同じ日。
    func testTheDayIsTheSameInAnyTimeZone() throws {
        for zone in ["Pacific/Kiritimati", "Etc/GMT+12", "Asia/Tokyo", "America/Santiago", "Africa/Cairo", "America/St_Johns"] {
            var calendar = SduiDateConversion.calendar
            calendar.timeZone = try XCTUnwrap(TimeZone(identifier: zone))
            for text in ["1582-10-15", "1900-01-01", "2026-04-24", "2026-09-06", "2026-11-21", "9999-12-31"] {
                let day = try XCTUnwrap(SduiDate(parsing: text))
                XCTAssertEqual(SduiDateConversion.day(SduiDateConversion.date(day, in: calendar), in: calendar)?.description, text, zone)
            }
        }
    }

    /// 暦の部品は渡した暦のタイムゾーンで「今日」の印を付けるので、端末のタイムゾーンの暦を渡す。
    func testTheCalendarUsesTheDeviceTimeZone() {
        XCTAssertEqual(SduiDateConversion.calendar.identifier, .gregorian)
        XCTAssertEqual(SduiDateConversion.calendar.timeZone.identifier, TimeZone.current.identifier)
    }
}
#endif
