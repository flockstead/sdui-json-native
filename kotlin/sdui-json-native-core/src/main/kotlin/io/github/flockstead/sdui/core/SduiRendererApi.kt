package io.github.flockstead.sdui.core

/**
 * ライブラリのレンダラ（sdui-json-native-compose など）が使う API の印。安定を約束せず、マイナー版でも変わります。
 *
 * 画面の JSON を読んだ中身（ノード・部品の props・データソースの状態など）の型に付いています。アプリが使うのは
 * `SduiView`・`SduiAppActions`・`SduiTheme` のような印の無い型で足ります。それでも使うときは
 * `@OptIn(SduiRendererApi::class)` を付け、版を上げるたびに直す前提で使ってください。Swift では同じ型に
 * `@_spi(Renderer)` が付いています。
 */
@RequiresOptIn(
    message = "sdui-json-native のレンダラのための API です。安定を約束せず、マイナー版でも変わります。",
    level = RequiresOptIn.Level.ERROR,
)
@Retention(AnnotationRetention.BINARY)
@Target(AnnotationTarget.CLASS, AnnotationTarget.FUNCTION, AnnotationTarget.PROPERTY, AnnotationTarget.TYPEALIAS)
public annotation class SduiRendererApi
