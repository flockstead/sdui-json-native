# 取り込み方と版

sdui-json-native をアプリに取り込む方法と、版の付け方です。

ライセンスは [Apache License 2.0](../../LICENSE) です。

## 版

- 版は [SemVer](https://semver.org/lang/ja/) で付けます（例: `0.2.0`、`1.0.0-beta.1`）。Swift の `SduiNative.version`、Kotlin の `SduiNative.VERSION`、Maven の成果物の版（`kotlin/gradle.properties` の `VERSION_NAME`）はいつも同じです。
- Git のタグは版そのもの（`0.2.0`。前に `v` を付けない）にします。SwiftPM はタグを版として読みます。
- `1.0.0` までは、`0.x` の `x` が上がるときに公開 API が変わりえます。画面の JSON の互換性は、ライブラリの版ではなく JSON の `version`（[仕様](../spec/schema-v1.md)）で決まります。
- レンダラのための API の印（Swift は `@_spi(Renderer)`、Kotlin は `@SduiRendererApi`）が付いた型・関数は、上の約束の外です。マイナー版でも、移行の手順なしに変わります。画面の JSON を読んだ中身（`SduiNode`・部品ごとの props・`SduiStyle` などの見た目・`SduiStore` など）と、描画のテストの道具（`SduiLayoutRecorder`）に付いています。`SduiView`・`SduiAppActions`・`SduiTheme`・`SduiProps`・画像や動画や地図の描画が受け取る型など、アプリに組み込むための型には付いていません。
  - それでも使うときは、Swift はそのファイルに `@_spi(Renderer) import SduiNativeCore`（描画のテストの道具 `SduiLayoutRecorder`・`sduiLayoutRecording` は `@_spi(Renderer) import SduiNative`）、Kotlin はその宣言に `@OptIn(SduiRendererApi::class)` を書きます。
- 約束する型にも、項目と値は増えます。次の書き方なら、増えてもアプリのコードはそのまま作れます。
  - 初期化子・関数の引数は名前を付けて渡します。Kotlin の `data class` は、項目を足すと `copy`・分解宣言（`val (a, b) = …`）の形が変わるので、分解宣言は使いません。
  - 列挙・`sealed` の型（`SduiAction`・`SduiActionResult`・`SduiIssue.Code` など）を分けるときは、`default`（Kotlin は `else`）を書きます。
  - Android で、このライブラリを使う自分のライブラリを配っているときは、ライブラリの版を上げたら作り直します（引数を足した関数は、作り直さないとつながりません）。
- 変わったことは [CHANGELOG](../../CHANGELOG.md) に書きます。

## iOS（Swift Package Manager）

タグで取り込みます。

```swift
dependencies: [
    .package(url: "https://github.com/flockstead/sdui-json-native.git", from: "0.4.0"),
],
targets: [
    .target(name: "MyApp", dependencies: [.product(name: "SduiNative", package: "sdui-json-native")]),
]
```

SVG の画像を描くときは、`.product(name: "SduiNativeSVG", package: "sdui-json-native")` も足します（同じパッケージの SVG の読み手 `MiniSVG` を含みます。外部のライブラリには依存しません）。使い方は [アプリの受け持ち](app-responsibilities.md) の「画像とフォント」です。

まだ版にしていない変更を試すときは `branch: "main"` か `revision: "<commit>"` を使います。Xcode のプロジェクトでは File > Add Package Dependencies… に同じ URL を入れ、Dependency Rule で版を選びます。

## Android（Gradle）

Maven Central から取ります（この名前では `0.2.0` から）。まだ出していない変更を試すときは、次の 2 つのどちらかで取り込みます。依存の書き方は同じです（版だけが違います）。

- [composite build](#composite-buildincludebuild)：sdui-json-native のソースを直しながらアプリで試す。
- [`mavenLocal`](#mavenlocal)：手元で公開したものを読む。

配布名（groupId）は `io.github.ryusei1026`、コードで `import` するパッケージ名は `io.github.flockstead.sdui` です。

```kotlin
dependencies {
    implementation("io.github.ryusei1026:sdui-json-native-compose:0.4.0")
    // UI に依存しないコアだけを使うとき（サーバ・テスト・別のレンダラ）
    // implementation("io.github.ryusei1026:sdui-json-native-core:0.4.0")
}
```

`sdui-json-native-compose` は `sdui-json-native-core` を `api` で含むので、Compose で描くなら `sdui-json-native-compose` だけで足ります。minSdk は 24 です。

**アプリの Kotlin は 2.2.0 以上**です（`kotlin/gradle/libs.versions.toml` の `kotlin-floor`）。sdui-json-native は新しい Kotlin でビルドしますが、2.2 の言語・API の版で作り、`kotlin-stdlib` と `kotlinx.*` も 2.2 から読める版を引きます。CI が 2.2.0 のコンパイラで、公開する成果物を使うコードを毎回作って確かめています。`sdui-json-native-compose` が引く Compose 1.12 は、アプリに `compileSdk` 37 以上と Android Gradle Plugin 9.1.0 以上も求めます（この AGP は Kotlin を 2.2.10 以上にします。足りないと `checkDebugAarMetadata` で止まります）。`Module was compiled with an incompatible version of Kotlin` で止まるときは、エラーに出た jar を `./gradlew :app:dependencyInsight --configuration debugCompileClasspath --dependency <名前>` で引き、どの依存が新しい版を連れてきたかを見てください。

画面のタイトルとボタン（`navigation`）を Material 3 のトップバーで描くときは、`io.github.ryusei1026:sdui-json-native-compose-navigation` も足します（`sdui-json-native-compose` を含み、Material 3 に依存します。`sdui-json-native-compose` だけなら Material には依存しません）。
`video` を Media3（ExoPlayer）で再生するときは、`io.github.ryusei1026:sdui-json-native-compose-video` も足し、`SduiConfiguration(videoProvider = { state -> SduiMedia3Video(state) })` で渡します（`sdui-json-native-compose` を含み、Media3 に依存します）。
`map` を Google の地図で描くときは、`io.github.ryusei1026:sdui-json-native-compose-map` も足し、`SduiConfiguration(mapProvider = { state -> SduiGoogleMap(state) })` で渡します（`sdui-json-native-compose` を含み、Maps SDK for Android と maps-compose に依存します）。API キーはアプリのマニフェストの `com.google.android.geo.API_KEY` に置きます。
SVG の画像を描くときは、`io.github.ryusei1026:sdui-json-native-compose-svg` も足します（同じリポジトリの SVG の読み手 `minisvg`・`minisvg-android` を含みます。外部のライブラリにも `sdui-json-native-compose` にも依存しません）。

### composite build（`includeBuild`）

このリポジトリ全体を手元（または Git のサブモジュール）に置き、アプリの `settings.gradle.kts` で `kotlin/` を取り込みます。sdui-json-native のソースを直しながらアプリで試せます。取り込んだビルドはテストの表（`schema/`）とサンプルアプリ（`examples/android`）も読むので、`kotlin/` だけを写しても動きません。

```kotlin
// settings.gradle.kts
includeBuild("../sdui-json-native/kotlin")
```

Gradle は `io.github.ryusei1026:sdui-json-native-compose` を、取り込んだビルドの `:sdui-json-native-compose` に置き換えます（書いた版は使われません）。

- アプリの Android Gradle Plugin は、sdui-json-native と同じ版（`kotlin/gradle/libs.versions.toml` の `agp`）にしてください。Gradle は、ビルドどうしで AGP の版が違うと同期を止めます。
- sdui-json-native の `compileSdk`（`kotlin/sdui-json-native-compose/build.gradle.kts`）の SDK が要ります。

AGP の版を合わせられないときは、次の `mavenLocal` を使います。

### `mavenLocal`

sdui-json-native を手元の Maven のリポジトリ（`~/.m2/repository`）に公開して、アプリから読みます。公開する前に、sdui-json-native の `kotlin/` が Android SDK を見つけられるようにします（環境変数 `ANDROID_HOME` か、`kotlin/local.properties` の `sdk.dir`）。

```sh
(cd kotlin && ./gradlew :sdui-json-native-core:publishToMavenLocal :sdui-json-native-serialization:publishToMavenLocal :sdui-json-native-compose:publishToMavenLocal :sdui-json-native-compose-navigation:publishToMavenLocal :sdui-json-native-compose-video:publishToMavenLocal :sdui-json-native-compose-map:publishToMavenLocal :sdui-json-native-compose-svg:publishToMavenLocal :minisvg:publishToMavenLocal :minisvg-android:publishToMavenLocal)
```

```kotlin
// settings.gradle.kts
dependencyResolutionManagement {
    repositories {
        google()
        mavenCentral()
        mavenLocal { content { includeGroup("io.github.ryusei1026") } }
    }
}
```

`mavenLocal` は手元の機械にしか無いので、CI でアプリをビルドするなら、CI でも先に公開するか composite build を使います。`includeGroup` で、sdui-json-native 以外を手元のリポジトリから読まないようにしています。
