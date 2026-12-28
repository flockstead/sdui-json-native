import MapKit
import SduiNative
import SduiNativeCore
import SwiftUI
import UIKit
import XCTest

/// 同梱の地図（`SduiMapKitMap`）で動かした位置と縮尺（仕様 13 節「地図」）。
@MainActor
final class MapKitMapTests: XCTestCase {
    private func mapView(in view: UIView) -> MKMapView? {
        view as? MKMapView ?? view.subviews.lazy.compactMap { self.mapView(in: $0) }.first
    }

    /// 枠の大きさが変わっても保ち、`latitude` の値が変わったら戻す（縮尺も `props` の値に戻る）。
    func testKeepsMovedPlaceWhenResized() throws {
        try XCTSkipIf(ProcessInfo.processInfo.environment["SDUI_PAUSE_ANIMATIONS"] == "1", "スクショの run では地図のプロバイダを使わない")
        try turnOnAccessibility()
        let document = try SduiDocument.parse(Data("""
        {"version":1,"state":{"width":300,"height":150,"latitude":35.68},"body":{"type":"column","children":[
          {"type":"map","props":{"latitude":"${state.latitude}","longitude":139.76,"zoom":12,"width":"${state.width}","height":"${state.height}"}},
          {"type":"button","props":{"title":"高く"},"onTap":{"type":"setState","path":"height","value":200}},
          {"type":"button","props":{"title":"もっと高く"},"onTap":{"type":"setState","path":"height","value":300}},
          {"type":"button","props":{"title":"広く"},"onTap":{"type":"setState","path":"width","value":350}},
          {"type":"button","props":{"title":"別の店"},"onTap":{"type":"setState","path":"latitude","value":36}}]}}
        """.utf8))
        try render(view: SduiView(document: document).sduiMapProvider { AnyView(SduiMapKitMap(state: $0)) }) { window in
            let map = try XCTUnwrap(Self.waitFor(seconds: 5) { self.mapView(in: window) })
            @MainActor func expect(_ latitude: Double, _ longitude: Double, zoom: Double, _ size: CGSize, _ message: String) {
                @MainActor func zoomNow() -> Double { log2(360 * map.bounds.width / map.region.span.longitudeDelta / 256) }
                let settled = Self.waitUntil(seconds: 5) {
                    map.bounds.size == size && abs(map.region.center.latitude - latitude) < 0.002
                        && abs(map.region.center.longitude - longitude) < 0.002 && abs(zoomNow() - zoom) < 0.05
                }
                Self.wait(seconds: 0.2)
                XCTAssertTrue(settled && abs(zoomNow() - zoom) < 0.05, "\(message): \(map.region) \(zoomNow()) \(map.bounds.size)")
            }
            @MainActor func press(_ title: String) throws {
                XCTAssertTrue(try XCTUnwrap(AccessibilityTree.element(labeled: title, in: window)).accessibilityActivate())
            }
            expect(35.68, 139.76, zoom: 12, CGSize(width: 300, height: 150), "初め")
            try press("高く")
            expect(35.68, 139.76, zoom: 12, CGSize(width: 300, height: 200), "動かす前に高くした後")
            var region = map.region
            region.center = CLLocationCoordinate2D(latitude: 35.6, longitude: 139.9)
            region.span.latitudeDelta /= 2
            region.span.longitudeDelta /= 2
            map.setRegion(region, animated: false)
            expect(35.6, 139.9, zoom: 13, CGSize(width: 300, height: 200), "動かした後")
            try press("広く")
            try press("もっと高く")
            expect(35.6, 139.9, zoom: 13, CGSize(width: 350, height: 300), "続けて大きくした後")
            try press("別の店")
            expect(36, 139.76, zoom: 12, CGSize(width: 350, height: 300), "緯度が変わった後")
        }
    }
}
