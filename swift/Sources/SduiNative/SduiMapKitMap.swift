#if canImport(SwiftUI) && canImport(MapKit)
@_spi(Renderer) import SduiNativeCore
import MapKit
import SwiftUI

/// `map` を MapKit で描く、同梱の地図のプロバイダ（仕様 13 節「地図」）。
///
/// 地図の絵は MapKit が Apple の地図から取得する（ライブラリの既定では使わず、アプリが ``View/sduiMapProvider(_:)`` で選んだときだけ）。
/// 範囲は真ん中と縮尺から ``SduiMapCamera`` で決め、`interactive` なら指で動かせる。動かした位置と縮尺は描き直しても・枠の大きさが
/// 変わっても保ち、真ん中・縮尺の値が変わったときにその位置へ戻す。ピンの重なりの順は MapKit が決める。
/// iOS 17 以降の `Map { Annotation }` へは、下限を上げるときに移す。
///
/// ```swift
/// .sduiMapProvider { state in AnyView(SduiMapKitMap(state: state)) }
/// ```
public struct SduiMapKitMap: View {
    let state: SduiMapState
    /// 地図が最後に見せていた範囲と、そのときの枠の大きさ・`props`。`nil` か、`props` が変わっていれば `props` の範囲を見せる。
    @State private var shown: (region: MKCoordinateRegion, size: CGSize, props: Camera)?
    @State private var resize = SduiMapResize()

    public init(state: SduiMapState) {
        self.state = state
    }

    public var body: some View {
        GeometryReader { proxy in
            let camera = Camera(map: state.map)
            let size = proxy.size
            let current = visibleRegion(camera, size: size)
            let _ = resize.update(size: size, region: current)
            let region = Binding<MKCoordinateRegion>(
                get: { current },
                set: { next in
                    // 大きさの決まる前の範囲（幅 0）は覚えない（決まった後に props の範囲で描き直す）。
                    // 大きさが変わってから範囲を渡し直すまでに来るのは、前の大きさの地図の範囲なので覚えない。
                    guard size.width > 0, size.height > 0, next.span.longitudeDelta > 0, resize.accepts(size) else { return }
                    shown = (next, size, camera)
                }
            )
            Map(
                coordinateRegion: region, interactionModes: state.map.interactive ? .all : [],
                annotationItems: state.map.pins
            ) { pin in
                MapAnnotation(
                    coordinate: CLLocationCoordinate2D(latitude: pin.coordinate.latitude, longitude: pin.coordinate.longitude),
                    anchorPoint: CGPoint(x: 0.5, y: 1)
                ) {
                    SduiMapPinButton(pin: pin, tap: state.tapPin)
                }
            }
            #if os(iOS)
            .background(SduiMapResizeProbe(size: size, resize: resize))
            #endif
        }
    }

    /// 大きさ `size` の枠に見せる範囲。大きさだけが変わったときは、見せていた真ん中と縮尺を保つ。
    private func visibleRegion(_ props: Camera, size: CGSize) -> MKCoordinateRegion {
        guard let shown, shown.props == props else { return props.region(size: size) }
        return shown.size == size ? shown.region : Camera(shown.region, size: shown.size).region(size: size)
    }

    /// 真ん中と縮尺。
    struct Camera: Equatable {
        let center: SduiMapCoordinate
        let zoom: Double

        init(map: SduiComponent.Map) {
            center = map.center
            zoom = map.zoom
        }

        /// 大きさ `size` の枠に `region` が見えているときの真ん中と縮尺（``region(size:)`` の逆）。
        init(_ region: MKCoordinateRegion, size: CGSize) {
            center = SduiMapCoordinate(latitude: region.center.latitude, longitude: region.center.longitude)
            zoom = log2(Double(size.width) * 360 / region.span.longitudeDelta / SduiMapCamera.worldSize(zoom: 0))
        }

        /// 大きさ `size` の枠に見える範囲（仕様 13 節の縮尺）。
        func region(size: CGSize) -> MKCoordinateRegion {
            let latitude = Swift.min(Swift.max(center.latitude, -SduiMapCamera.maxLatitude), SduiMapCamera.maxLatitude)
            return MKCoordinateRegion(
                center: CLLocationCoordinate2D(latitude: latitude, longitude: center.longitude),
                // MapKit は範囲を真ん中 ± 幅の半分で読むので、±90 度を超えないように収める（メルカトルの幅は上下で対称でない）。
                span: MKCoordinateSpan(
                    latitudeDelta: Swift.min(
                        SduiMapCamera.latitudeSpan(latitude: latitude, zoom: zoom, height: Double(size.height)), 2 * (90 - abs(latitude))
                    ),
                    longitudeDelta: SduiMapCamera.longitudeSpan(zoom: zoom, width: Double(size.width))
                )
            )
        }
    }
}

/// 枠の今の大きさと、そこに見せたい範囲。描き直しを起こさずに ``SduiMapResizeProbe`` へ渡す。
@MainActor
private final class SduiMapResize {
    private(set) var size: CGSize?
    private(set) var region = MKCoordinateRegion()
    /// 範囲を渡し終えた大きさ。`nil` は渡し直さないとき（iOS のほか）。
    var settled: CGSize?

    func update(size: CGSize, region: MKCoordinateRegion) {
        self.size = size
        self.region = region
    }

    /// 大きさ `size` で描いた地図の返す範囲を、見せている範囲として覚えてよいか。
    func accepts(_ size: CGSize) -> Bool {
        self.size == size && (settled == nil || settled == size)
    }
}

#if os(iOS)
/// 地図の後ろに敷く、見えない `UIView`。枠が大きくなるとき、SwiftUI の `Map` は前の大きさの地図に範囲を渡すので、縮尺が引きになる。
/// 大きさが変わったら、地図が新しい大きさになった後に範囲を渡し直す。
private struct SduiMapResizeProbe: UIViewRepresentable {
    let size: CGSize
    let resize: SduiMapResize

    func makeUIView(context _: Context) -> UIView {
        let view = UIView()
        view.isUserInteractionEnabled = false
        resize.settled = size
        return view
    }

    func updateUIView(_ view: UIView, context _: Context) {
        guard resize.settled != size else { return }
        Task {
            // 地図が新しい大きさになるまで、長くても 1 秒ほど待つ。待つ間にまた変わったら、新しいほうに任せる。
            for _ in 0 ..< 60 {
                guard resize.size == size, resize.settled != size else { return }
                if let map = map(behind: view) {
                    resize.settled = size
                    return map.setRegion(resize.region, animated: false)
                }
                try? await Task.sleep(nanoseconds: 16_000_000)
            }
            resize.settled = size
        }
    }

    /// `view` と同じ所にある、大きさ `size` になった地図。
    private func map(behind view: UIView) -> MKMapView? {
        var rest: [UIView] = view.window.map { [$0] } ?? []
        while let next = rest.popLast() {
            guard let map = next as? MKMapView else {
                rest += next.subviews
                continue
            }
            let frame = map.convert(map.bounds, to: view)
            let near = abs(frame.midX - view.bounds.midX) < 1 && abs(frame.midY - view.bounds.midY) < 1
            if near, abs(frame.width - size.width) < 1, abs(frame.height - size.height) < 1 { return map }
        }
        return nil
    }
}
#endif
#endif
