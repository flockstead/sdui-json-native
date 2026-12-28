#if canImport(SwiftUI)
import SwiftUI
import XCTest
@testable import SduiNative

/// 端末の「視差効果を減らす」では、`animation`・`transition` などの動きを付けずに切り替える（仕様 12 節）。Android は OS が止める
/// （`SduiReduceMotionTest`）。
@MainActor
final class SduiReduceMotionTests: XCTestCase {
    override func tearDown() async throws {
        SduiMotion.reducedForTests = nil
    }

    func testAnimationIsDroppedUnderReduceMotion() {
        SduiMotion.reducedForTests = false
        XCTAssertEqual(SduiMotion.unlessReduced(.default), .default)
        SduiMotion.reducedForTests = true
        XCTAssertNil(SduiMotion.unlessReduced(.default))
    }
}
#endif
