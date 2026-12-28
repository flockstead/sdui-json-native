#if canImport(SwiftUI)
@_spi(Renderer) import SduiNativeCore
import SwiftUI

/// `slider`（仕様 13.1 節）。書く値・`onChange` を実行するかはコアの `Slider` が決める。指で動かしている間は `write` で `bind` に
/// 書き続け、指を離したときに、初めて書く直前の値から変わっていれば `finish`（`onChange`）を呼ぶ。読み上げの「増やす」「減らす」では
/// 1 段動かしてすぐ `finish` を呼ぶ。
///
/// - 1 つの値: iOS の標準の `Slider`。刻みは `bind` に書く前にコアで合わせ、つまみは書いた値の位置に出す。
/// - 範囲: iOS 16 に標準の部品が無いので、標準の `Slider` と同じ形（高さ 4pt の溝と、白い丸い 28pt のつまみ 2 つ）を自前で描く。
struct SduiSliderView: View {
    /// 読み上げる欄の名前（`accessibilityLabel`）。範囲では、2 つのつまみのどちらもこの名前で読む。
    let name: String?
    let slider: SduiComponent.Slider
    /// 出す位置。1 つの値なら `min...値`、範囲なら `下限...上限`（`Slider.value`・`Slider.bounds` で決めたもの）。
    let shown: ClosedRange<Double>
    /// 今の `bind` の値。描き直しを待たずに Store から読み直す（速く動かしたときに古い値で比べない）。
    let latest: () -> JsonValue
    let write: (JsonValue) -> Void
    let finish: () -> Void
    /// 動かし始めの値に戻して離した（`finish` を呼ばない）とき。
    let release: () -> Void

    /// 初めて書く直前の値（書いていなければ `nil`。触っている間にほかが値を変えただけでは、`finish` を呼ばない）。
    @State private var start: JsonValue?
    /// 指で動かしている間（`onEditingChanged` が真の間）。
    @State private var editing = false
    /// 指を離したら増やして、標準の `Slider` を作り直す（刻みの中で離して書かなかったとき、つまみを `bind` の値の位置に戻す）。
    @State private var revision = 0

    private var enabled: Bool { !slider.disabled && (slider.bind != nil || slider.showsValue) && slider.max > slider.min }

    var body: some View {
        Group {
            if slider.isRange {
                SduiRangeSlider(
                    name: name, slider: slider, shown: shown, enabled: enabled, latest: latest, write: write, finish: finish, release: release
                )
            } else {
                single
            }
        }
        .disabled(!enabled)
    }

    private var single: some View {
        let binding = Binding<Double>(
            get: { shown.upperBound },
            set: { raw in
                if let next = slider.slide(to: raw, current: latest()) {
                    if start == nil { start = latest() }
                    write(next)
                }
                // 指で動かしていないのに値が来た（キーボードなど）。同じ順番の中で動かし始めの合図が来なければ、1 段の操作として終える。
                if !editing { DispatchQueue.main.async { if !editing { end() } } }
            }
        )
        // 作り直すための .id が list の行の印になると、どの行も同じ印になって 1 行しか描かれないので、ZStack で包む。
        return ZStack {
            Slider(
                value: binding,
                in: slider.min...Swift.max(slider.max, slider.min + 1),
                onEditingChanged: { isEditing in
                    editing = isEditing
                    if !isEditing {
                        end()
                        revision += 1
                    }
                }
            )
            .id(revision)
        }
        .tint(slider.tint?.swiftUI)
        // OS のつまみの読み上げの操作は、下の操作に届かないことがある。範囲のつまみと同じく、自分の要素として読む。
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(SwiftUI.Text(verbatim: name ?? ""))
        .accessibilityValue(SwiftUI.Text(verbatim: JsonNumberFormat.canonical(shown.upperBound)))
        .accessibilityAdjustableAction { nudge($0) }
    }

    /// 動かし終えた。書いていて、書く前の値から変わっていれば `onChange`。
    private func end() {
        if let start {
            if SduiComponent.Slider.shouldRunOnChange(atStart: start, atEnd: latest()) { finish() } else { release() }
        }
        start = nil
    }

    private func nudge(_ direction: AccessibilityAdjustmentDirection) {
        // 読み上げの操作は、使えないときも届きうるので、ここでも断る（範囲のつまみと同じ）。
        guard enabled, let up = direction.isUp, let next = slider.nudge(nil, up: up, current: latest()) else { return }
        write(next)
        finish()
    }
}

private extension AccessibilityAdjustmentDirection {
    /// 増やす向きか。知らない向きなら `nil`。
    var isUp: Bool? {
        switch self {
        case .increment: true
        case .decrement: false
        @unknown default: nil
        }
    }
}

/// 範囲のスライダー。押した所に近いつまみ（2 つが重なっていれば、最初に動かした向き）を動かす。標準の `Slider` と同じく、押して離した
/// だけでは動かさず、縦に動かし始めたら親のスクロールに譲る。
private struct SduiRangeSlider: View {
    let name: String?
    let slider: SduiComponent.Slider
    let shown: ClosedRange<Double>
    let enabled: Bool
    let latest: () -> JsonValue
    let write: (JsonValue) -> Void
    let finish: () -> Void
    /// 動かし始めの値に戻して離した（`finish` を呼ばない）とき。
    let release: () -> Void

    @Environment(\.layoutDirection) private var layoutDirection
    /// 動かしている操作（押し始めた所・初めて書く直前の値（書いていなければ `nil`）・動かしているつまみ。重なっていてまだ決まっていなければ `nil`）。
    /// `ignored` は縦に動かし始めた操作（何もしない）。
    @State private var drag: (origin: CGPoint, start: JsonValue?, thumb: SduiSliderThumb?, ignored: Bool)?
    /// 指で動かしている間。操作が取り消されて `onEnded` が来なくても偽に戻るので、そこで終えたものとして扱う。
    @GestureState private var touching = false

    static let thumbSize: CGFloat = 28
    static let trackHeight: CGFloat = 4

    var body: some View {
        GeometryReader { proxy in
            let width = proxy.size.width
            ZStack(alignment: .topLeading) {
                Capsule().fill(SduiProgressView.defaultTrack)
                    .frame(width: width, height: Self.trackHeight)
                    .offset(y: (Self.thumbSize - Self.trackHeight) / 2)
                let lower = x(shown.lowerBound, width), upper = x(shown.upperBound, width)
                Rectangle().fill(slider.tint?.swiftUI ?? .accentColor)
                    .frame(width: abs(upper - lower), height: Self.trackHeight)
                    .offset(x: Swift.min(lower, upper), y: (Self.thumbSize - Self.trackHeight) / 2)
                thumb(.lower, value: shown.lowerBound, at: lower)
                thumb(.upper, value: shown.upperBound, at: upper)
            }
            // 位置は左からの座標で決めてあるので、置き始めも左にする（`offset` は書字方向で返らず、右から左の画面では右の端から
            // さらに右へずれて、枠の外に描かれる）。
            .environment(\.layoutDirection, .leftToRight)
            .contentShape(Rectangle())
            .sduiHorizontalPan(isEnabled: enabled, SduiHorizontalPanHandlers(
                changed: { changed(from: $0, to: $1, horizontal: true, width: width) }, ended: { _, _, _ in ended() }, cancelled: ended
            )) {
                $0.gesture(
                    DragGesture(minimumDistance: 4)
                        .updating($touching) { _, touching, _ in touching = true }
                        .onChanged { changed(from: $0.startLocation, to: $0.location, horizontal: false, width: width) }
                        .onEnded { _ in ended() }
                )
            }
            .onChange(of: touching) { if !$0 { ended() } }
        }
        .frame(height: Self.thumbSize)
        // 使えないときに薄くするのは SduiNodeView（背景・枠線を含めて。dimsWhenDisabled）。
    }

    private func thumb(_ thumb: SduiSliderThumb, value: Double, at center: CGFloat) -> some View {
        Circle()
            .fill(Color.white)
            .overlay(Circle().stroke(Color.black.opacity(0.04), lineWidth: 0.5))
            .shadow(color: .black.opacity(0.15), radius: 4, y: 2)
            .frame(width: Self.thumbSize, height: Self.thumbSize)
            .offset(x: center - Self.thumbSize / 2)
            // 下限・上限のつまみを、この順に別の要素として値を読む。
            .accessibilityElement()
            .accessibilityLabel(SwiftUI.Text(verbatim: name ?? ""))
            .accessibilityValue(SwiftUI.Text(verbatim: JsonNumberFormat.canonical(value)))
            .accessibilityAdjustableAction { direction in
                guard enabled, let up = direction.isUp, let next = slider.nudge(thumb, up: up, current: latest()) else { return }
                write(next)
                finish()
            }
    }

    /// 位置 `value` のつまみの中心の横の座標（左から）。中心は、両端からつまみの半分だけ内側を動く。
    private func x(_ value: Double, _ width: CGFloat) -> CGFloat {
        let span = slider.max - slider.min
        let fraction = span > 0 ? CGFloat(Swift.min(Swift.max((value - slider.min) / span, 0), 1)) : 0
        let along = Self.thumbSize / 2 + fraction * Swift.max(width - Self.thumbSize, 0)
        return layoutDirection == .rightToLeft ? width - along : along
    }

    /// 横の座標 `x` の位置（`min`〜`max`）。
    private func value(_ x: CGFloat, _ width: CGFloat) -> Double {
        let usable = Swift.max(width - Self.thumbSize, 1)
        let along = layoutDirection == .rightToLeft ? width - x : x
        let fraction = Swift.min(Swift.max((along - Self.thumbSize / 2) / usable, 0), 1)
        return slider.min + Double(fraction) * (slider.max - slider.min)
    }

    /// 指が `start` から `location` に動いた。`horizontal` は、横に動いたと分かってから始まる指か。
    private func changed(from start: CGPoint, to location: CGPoint, horizontal: Bool, width: CGFloat) {
        guard enabled else { return }
        if let current = drag, current.origin != start {
            // 前の操作は取り消された（onEnded が来なかった）。終えたものとして扱う。
            ended()
        }
        if drag == nil {
            let now = slider.bounds(of: latest(), location: "", report: nil)
            drag = (
                start, nil,
                SduiComponent.Slider.nearestThumb(
                    at: Double(start.x), lower: Double(x(now.lowerBound, width)), upper: Double(x(now.upperBound, width))
                ),
                !horizontal && abs(location.y - start.y) > abs(location.x - start.x)
            )
        }
        guard var current = drag, !current.ignored else { return }
        if current.thumb == nil {
            current.thumb = SduiComponent.Slider.thumb(
                movingBy: Double(location.x - start.x), rightToLeft: layoutDirection == .rightToLeft
            )
            drag = current
        }
        guard let thumb = current.thumb else { return }
        if let next = slider.slide(thumb, to: value(location.x, width), current: latest()) {
            if current.start == nil {
                current.start = latest()
                drag = current
            }
            write(next)
        }
    }

    private func ended() {
        guard let current = drag else { return }
        drag = nil
        guard !current.ignored, let start = current.start else { return }
        if SduiComponent.Slider.shouldRunOnChange(atStart: start, atEnd: latest()) { finish() } else { release() }
    }
}
#endif
