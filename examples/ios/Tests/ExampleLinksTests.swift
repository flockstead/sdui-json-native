@testable import SduiExample
import XCTest

/// 見本のアプリの一覧の URL（`examples/shared/links.json`）。公開したアプリ（`app:<アプリ名>`）は履歴に積めないので、名前を引いて全画面で出す。
final class ExampleLinksTests: XCTestCase {
    func testAppLinksNameThePublishedApp() {
        XCTAssertEqual(publishedAppName(for: "sdui-example://catalog"), "catalog")
    }

    func testScreenAndUnknownLinksAreLeftToTheHost() {
        for url in ["sdui-example://home", "sdui-example://catalog-icon", "sdui-example://nothing", ""] {
            XCTAssertNil(publishedAppName(for: url), url)
        }
    }
}
