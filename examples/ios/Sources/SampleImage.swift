import ImageIO
import SduiNative
import SduiNativeSVG
import SwiftUI

/// sdui-json-native の `image` を描く、サンプルの画像ローダー（ライブラリは画像を取得しない。本物のアプリでは自分のローダーを使う）。
/// 取得できるまで・取得できなかったときは何も描かない（Android のサンプルの `SampleImage` と同じ）。
///
/// SVG は `SduiNativeSVG` で、画面の倍率に合わせて描く（中身で見分ける。拡張子は見ない。Android のサンプルと同じ）。
///
/// 動く画像（GIF・アニメーション WebP）は繰り返し再生する。端末の「視差効果を減らす」が有効なときは再生せず 1 コマ目で止め、
/// 画面から外れた（`onDisappear`）後・アプリが前にいない間は止める（Android のサンプルと同じ決まり）。
/// 繰り返す回数は、Android のサンプルと同じくファイルに書かれた回数に従う。
struct SampleImage: View {
    let image: SduiComponent.Image

    var body: some View {
        if let text = image.url, let url = URL(string: text) {
            // 枠の大きさは JSON が決める。画像は枠に重ねて描き、fill ではみ出した分を枠で切る
            // （画像そのものを枠に置くと、fill の画像の大きさで枠が広がり、下の部品に被る）。
            Color.clear
                // URL が替わったら作り直す（一覧で枠を使い回しても、前の画像も、遅れて届いた前の画像も出さない）。
                .overlay { SampleImageContent(url: url, fill: image.contentMode == .fill).id(url) }
                .clipped()
                .accessibilityElement()
                .accessibilityLabel(image.alt ?? "")
                .accessibilityHidden(image.alt == nil)
        }
    }
}

/// 取得して描く本体。静止画は 1 枚、動く画像は今のコマを描く。
private struct SampleImageContent: View {
    let url: URL
    let fill: Bool

    @State private var loaded: SampleLoadedImage?
    /// 動く画像の今のコマ（再生していないときは 1 コマ目）。
    @State private var frame: CGImage?
    @State private var visible = false
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.displayScale) private var displayScale
    @Environment(\.scenePhase) private var scenePhase

    var body: some View {
        // まだ何も描かない間も `task` が走るよう、空にならない入れ物に付ける。
        ZStack { content }
            .task { await load() }
            .task(id: playing) { await play() }
            .onAppear { visible = true }
            .onDisappear { visible = false }
    }

    @ViewBuilder private var content: some View {
        switch loaded {
        case .still(let image):
            Image(uiImage: image).resizable().aspectRatio(contentMode: fill ? .fill : .fit)
        case .animated:
            if let frame {
                Image(decorative: frame, scale: 1).resizable().aspectRatio(contentMode: fill ? .fill : .fit)
            }
        case nil:
            EmptyView()
        }
    }

    /// 動く画像を再生してよいか。
    private var playing: Bool {
        guard case .animated = loaded else { return false }
        return visible && !reduceMotion && scenePhase == .active
    }

    private func load() async {
        guard loaded == nil else { return }
        do {
            // 取得の覚え（URLCache）は URLSession の既定に任せる。
            let (data, response) = try await URLSession.shared.data(from: url)
            // 404 などの本文が画像でも（「画像がありません」の絵など）、その商品の画像として描かない。
            if let status = (response as? HTTPURLResponse)?.statusCode, !(200 ..< 300).contains(status) {
                print("SduiNative: cannot load image: \(url) (HTTP \(status))")
                return
            }
            guard let decoded = await SampleLoadedImage.decode(data, scale: displayScale) else {
                print("SduiNative: cannot decode image: \(url)")
                return
            }
            if case .animated(let animated) = decoded { frame = animated.first }
            loaded = decoded
        } catch {
            // 画面の外へ流れて取り消されただけなら、失敗ではない（URLSession は CancellationError でなく URLError を投げる）。
            guard !Task.isCancelled else { return }
            print("SduiNative: cannot load image: \(url) \(error)")
        }
    }

    /// 再生してよい間だけ、ImageIO にコマを進めさせる。止める（`playing` が変わる・画面から外れる）と、このタスクが取り消される。
    private func play() async {
        guard playing, case .animated(let animated) = loaded else { return }
        let stop = SampleAnimationStop { image in frame = image }
        // ImageIO はコマごとに、メインのキューでこの関数を呼ぶ（CGAnimateImageDataWithBlock の決まり）。
        // 関数が捕まえるのは stop（メインの actor の型）だけにする。
        let status = CGAnimateImageDataWithBlock(animated.data as CFData, nil) { _, image, finished in
            MainActor.assumeIsolated {
                if stop.stopped {
                    finished.pointee = true
                } else {
                    stop.onFrame(image)
                }
            }
        }
        guard status == noErr else {
            print("SduiNative: cannot animate image: \(url) (\(status))")
            return
        }
        // 取り消されるまで待つ（取り消されると眠りはすぐ終わる）。取り消されたら、次のコマで ImageIO に止めさせる。
        try? await Task.sleep(nanoseconds: .max)
        stop.stopped = true
    }
}

/// 読み込んだ画像。動く画像は、再生のために元のバイト列と 1 コマ目を持つ。
private enum SampleLoadedImage: Sendable {
    case still(UIImage)
    case animated(SampleAnimatedImage)

    /// 読み込む画像の長辺の上限（大きい写真で端末のメモリを使い切らないよう、読み込むときに縮める）。
    private static let maxSide = 2048

    /// 大きい画像の読み込みで画面を止めないよう、メインの外で読む。
    static func decode(_ data: Data, scale: CGFloat) async -> SampleLoadedImage? {
        await Task.detached(priority: .userInitiated) { SampleLoadedImage(data: data, scale: scale) }.value
    }

    /// SVG は `scale` に合わせて描いた静止画、2 コマ以上ある画像を動く画像、ほかを静止画として読む。読めなければ `nil`。
    private init?(data: Data, scale: CGFloat) {
        if SduiNativeSVG.isSVG(data) {
            guard let image = SduiNativeSVG.decode(data, scale: scale) else { return nil }
            self = .still(UIImage(cgImage: image, scale: scale, orientation: .up))
        } else if let source = CGImageSourceCreateWithData(data as CFData, nil), CGImageSourceGetCount(source) > 1,
           let first = CGImageSourceCreateImageAtIndex(source, 0, nil) {
            self = .animated(SampleAnimatedImage(data: data, first: first))
        } else if let small = Self.shrunk(data) {
            self = .still(UIImage(cgImage: small))
        } else if let image = UIImage(data: data) {
            self = .still(image)
        } else {
            return nil
        }
    }

    /// 長辺が ``maxSide`` を超える画像を、向きを直して縮めたもの。超えない・読めないなら `nil`。
    private static func shrunk(_ data: Data) -> CGImage? {
        guard let source = CGImageSourceCreateWithData(data as CFData, nil),
              let info = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
              let width = info[kCGImagePropertyPixelWidth] as? Int, let height = info[kCGImagePropertyPixelHeight] as? Int,
              max(width, height) > maxSide else { return nil }
        let options: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceThumbnailMaxPixelSize: maxSide,
        ]
        return CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary)
    }
}

private struct SampleAnimatedImage: Sendable {
    let data: Data
    let first: CGImage
}

/// 再生を止める合図と、コマを書き戻す先。読み書きはメインのキューだけ（ImageIO の呼び出しと、SwiftUI のタスク）。
@MainActor
private final class SampleAnimationStop {
    var stopped = false
    let onFrame: (CGImage) -> Void

    init(onFrame: @escaping (CGImage) -> Void) {
        self.onFrame = onFrame
    }
}
