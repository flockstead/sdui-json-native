# 2 画面の小さなアプリ

一覧から詳細へ移る小さなアプリです。画面の移動・データの取得・独自の部品・テーマが入っています。4 つのファイルを写すと、サーバが無くても動きます。[導入ガイド](getting-started.md) の `HelloScreen` が動いてから始めてください。

| ファイル | 置く所 |
| --- | --- |
| `beans.json`・`bean.json` | iOS はアプリのターゲットに足す。Android は `app/src/main/assets/guide-beans/` |
| `GuideBeansApp.swift` | iOS のアプリのターゲット |
| `GuideBeansApp.kt` | Android の `app/src/main/kotlin/` の下（先頭に自分の `package` を書く） |

Android は、画面の移動と上のバーの部品を足します（Material 3 に依存します）。iOS は `SduiNative` だけで動きます。

```kotlin
// app/build.gradle.kts
dependencies {
    implementation("io.github.ryusei1026:sdui-json-native-compose-navigation:0.4.0")
}
```

## 画面の JSON

一覧（`beans.json`）です。行を押すと、`navigate` で `bean` の画面へ移り、`params` を渡します。

<!-- examples/shared/guide-beans/beans.json -->
```json
{
  "version": 1,
  "navigation": { "title": "コーヒー豆" },
  "data": {
    "beans": { "request": { "endpoint": "beans" } }
  },
  "body": {
    "type": "async",
    "source": "beans",
    "loading": { "type": "skeleton", "props": { "shape": "text", "lines": 3, "padding": 16 } },
    "error": {
      "type": "column",
      "props": { "padding": 16, "spacing": 8 },
      "children": [
        { "type": "text", "props": { "text": "読み込めませんでした" } },
        { "type": "button", "props": { "title": "もう一度" }, "onTap": { "type": "reload", "source": "beans" } }
      ]
    },
    "content": {
      "type": "list",
      "props": { "items": "${data.beans.value.items}", "key": "id", "spacing": 12, "padding": 16 },
      "template": {
        "type": "row",
        "props": { "style": "@style/card", "spacing": 8, "alignment": "center", "width": "fill" },
        "onTap": { "type": "navigate", "route": "bean", "params": { "id": "${item.id}", "name": "${item.name}" } },
        "children": [
          { "type": "text", "props": { "text": "${item.name}", "width": "fill" } },
          { "type": "text", "props": { "text": "${formatCurrency(item.price, 'JPY')}", "color": "@color/price" } }
        ]
      },
      "empty": { "type": "text", "props": { "text": "豆はまだありません" } }
    }
  }
}
```

詳細（`bean.json`）です。渡された値を `env.route` で読みます。`myapp.stars` は、下のコードで登録するアプリの部品です。

<!-- examples/shared/guide-beans/bean.json -->
```json
{
  "version": 1,
  "navigation": { "title": "${env.route.name}" },
  "data": {
    "bean": { "request": { "endpoint": "bean", "params": { "id": "${env.route.id}" } } }
  },
  "body": {
    "type": "async",
    "source": "bean",
    "loading": { "type": "skeleton", "props": { "shape": "text", "lines": 3, "padding": 16 } },
    "error": {
      "type": "column",
      "props": { "padding": 16, "spacing": 8 },
      "children": [
        { "type": "text", "props": { "text": "${data.bean.error.message}" } },
        { "type": "button", "props": { "title": "もう一度" }, "onTap": { "type": "reload", "source": "bean" } }
      ]
    },
    "content": {
      "type": "column",
      "props": { "padding": 16, "spacing": 12, "width": "fill" },
      "children": [
        { "type": "myapp.stars", "props": { "value": "${data.bean.value.stars}", "label": "評価 5 点中 ${data.bean.value.stars} 点" } },
        { "type": "text", "props": { "text": "${data.bean.value.note}" } },
        { "type": "text", "props": { "text": "${formatCurrency(data.bean.value.price, 'JPY')}", "fontSize": 20, "color": "@color/price" } },
        { "type": "button", "props": { "title": "一覧に戻る" }, "onTap": { "type": "back" } }
      ]
    }
  }
}
```

- `navigation.title` は上のバーの題です。戻るボタンはホストが付けます。
- 名前を `params` で渡しているので、詳細を取りに行っている間も題が出ます。
- `@style/card`・`@color/price` は、下のコードのテーマの名前です。

## iOS

<!-- examples/ios/Sources/GuideBeansApp.swift -->
```swift
import SduiNative
import SwiftUI

/// アプリ全体。移動・戻る・上のバーは `SduiNavigationHost` が受け持つ。
struct GuideBeansApp: View {
    /// JSON で開く画面の名前。ここに無い `route` は開かずに報告する。
    private static let screens: Set<String> = ["beans", "bean"]

    var body: some View {
        SduiNavigationHost(root: "beans", canOpen: { Self.screens.contains($0) }) { entry, _ in
            GuideBeansScreen(route: entry.route, params: entry.params)
        }
        .sduiDataFetcher(BeansFetcher())
        .sduiTheme(beansTheme)
        .sduiComponents(beansComponents)
        .sduiIssueReporter { issue in print("SDUI: \(issue)") } // 本番では集計に送る
    }
}

/// 1 つの画面。JSON は同梱の <route>.json。`navigate` の `params` は、`env.route` として渡す。
private struct GuideBeansScreen: View {
    let params: JsonValue
    /// 描き直すたびに読まないように、画面ごとに 1 回だけ読む。
    @StateObject private var file: BeansFile

    init(route: String, params: JsonValue) {
        self.params = params
        _file = StateObject(wrappedValue: BeansFile(route: route))
    }

    var body: some View {
        switch file.document {
        case let .success(document):
            SduiView(document: document, env: ["route": params])
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        case let .failure(error):
            Text(String(describing: error))
        }
    }
}

@MainActor
private final class BeansFile: ObservableObject {
    let document: Result<SduiDocument, any Error>

    init(route: String) {
        document = Result {
            guard let url = Bundle.main.url(forResource: route, withExtension: "json") else { throw SduiError("\(route).json is not bundled") }
            return try SduiDocument.parse(Data(contentsOf: url))
        }
    }
}

/// 取得。ここでは決まった答えを返す。本物のアプリでは API を呼び、応答の本文を `JsonValue.parse` で読んで返す。
struct BeansFetcher: SduiDataFetcher {
    private static let beans: [JsonValue] = [
        ["id": "b-1", "name": "深煎りブレンド", "price": 680, "stars": 5, "note": "苦みが強く、牛乳に合います。"],
        ["id": "b-2", "name": "浅煎りエチオピア", "price": 920, "stars": 4, "note": "花のような香りです。"],
    ]

    func fetch(_ request: JsonValue) async throws -> JsonValue {
        switch request["endpoint"]?.stringValue {
        case "beans":
            return ["items": .array(Self.beans)]
        case "bean":
            guard let bean = Self.beans.first(where: { $0["id"] == request["params"]?["id"] }) else { throw SduiError("この豆は見つかりません") }
            return bean
        default:
            throw SduiError("unknown request")
        }
    }
}

/// アプリの部品。JSON の `type` に書いた名前で引く。組み込みと重ならないように、アプリの接頭辞を付ける。
@MainActor
let beansComponents: SduiComponents = {
    var components = SduiComponents()
    components.register("myapp.stars") { node in
        let value = node.props.integer("value", in: 0...5) ?? 0
        return AnyView(
            Text(String(repeating: "★", count: value) + String(repeating: "☆", count: 5 - value))
                .font(.system(size: 20))
                .foregroundColor(Color(red: 0xC8 / 255, green: 0x87 / 255, blue: 0x3A / 255))
                .accessibilityLabel(node.props.text("label") ?? "")
        )
    }
    return components
}()

/// アプリのデザインの値。同じ形の JSON を `SduiTheme.parse` で読めば、サーバから配ることもできる。
let beansTheme = SduiTheme.parse(
    [
        "colors": [
            "card": ["light": "#F6F2EC", "dark": "#2B2723"],
            "price": ["light": "#B3261E", "dark": "#FFB4AB"],
        ],
        "styles": [
            "card": ["background": "@color/card", "cornerRadius": 12, "padding": 16],
        ],
    ],
    report: { issue in print("SDUI: \(issue)") }
)
```

`GuideBeansApp()` をアプリの入口の `WindowGroup` に置きます。

## Android

<!-- examples/android/src/main/kotlin/io/github/flockstead/sdui/example/GuideBeansApp.kt -->
```kotlin
import android.util.Log
import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.unit.sp
import io.github.flockstead.sdui.compose.SduiComponents
import io.github.flockstead.sdui.compose.SduiConfiguration
import io.github.flockstead.sdui.compose.SduiView
import io.github.flockstead.sdui.compose.navigation.SduiNavigationHost
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.action.SduiDataFetcher
import io.github.flockstead.sdui.core.action.SduiError
import io.github.flockstead.sdui.core.document.SduiDocument
import io.github.flockstead.sdui.core.style.SduiTheme

/** JSON で開く画面の名前。ここに無い `route` は開かずに報告する。 */
private val guideBeansScreens = setOf("beans", "bean")

/** アプリ全体。移動・戻る・上のバーは [SduiNavigationHost] が受け持つ。 */
@Composable
fun GuideBeansApp() {
    SduiConfiguration(
        dataFetcher = BeansFetcher,
        theme = beansTheme,
        components = beansComponents,
        issueReporter = { issue -> Log.w("Sdui", issue.toString()) }, // 本番では集計に送る
    ) {
        SduiNavigationHost(root = "beans", canOpen = { it in guideBeansScreens }) { entry, _ ->
            GuideBeansScreen(entry.route, entry.params)
        }
    }
}

/** 1 つの画面。JSON は同梱の guide-beans/<route>.json。`navigate` の `params` は、`env.route` として渡す。 */
@Composable
private fun GuideBeansScreen(route: String, params: JsonValue) {
    val context = LocalContext.current
    val document = remember(route) {
        SduiDocument.parse(context.assets.open("guide-beans/$route.json").use { it.readBytes().decodeToString() })
    }
    SduiView(document, env = remember(params) { JsonValue.Object(mapOf("route" to params)) })
}

/** 取得。ここでは決まった答えを返す。本物のアプリでは API を呼び、応答の本文を `JsonValue.parse` で読んで返す。 */
object BeansFetcher : SduiDataFetcher {
    private val beans = JsonValue.parse(
        """
        [
          { "id": "b-1", "name": "深煎りブレンド", "price": 680, "stars": 5, "note": "苦みが強く、牛乳に合います。" },
          { "id": "b-2", "name": "浅煎りエチオピア", "price": 920, "stars": 4, "note": "花のような香りです。" }
        ]
        """,
    )

    override suspend fun fetch(request: JsonValue): JsonValue = when (request["endpoint"]?.stringValue) {
        "beans" -> JsonValue.Object(mapOf("items" to beans))
        "bean" -> beans.arrayValue.orEmpty().find { it["id"] == request["params"]?.get("id") } ?: throw SduiError("この豆は見つかりません")
        else -> throw SduiError("unknown request")
    }
}

/** アプリの部品。JSON の `type` に書いた名前で引く。組み込みと重ならないように、アプリの接頭辞を付ける。 */
val beansComponents: SduiComponents = SduiComponents().with("myapp.stars") { node ->
    val value = node.props.integer("value", 0..5) ?: 0
    val label = node.props.text("label").orEmpty()
    BasicText(
        text = "★".repeat(value) + "☆".repeat(5 - value),
        modifier = Modifier.clearAndSetSemantics { contentDescription = label },
        style = TextStyle(color = Color(0xFFC8873A), fontSize = 20.sp),
    )
}

/** アプリのデザインの値。JSON で書いてあるので、サーバから配ることもできる。読めない値は飛ばして報告する。 */
val beansTheme: SduiTheme = SduiTheme.parse(
    JsonValue.parse(
        """
        {
          "colors": {
            "card": { "light": "#F6F2EC", "dark": "#2B2723" },
            "price": { "light": "#B3261E", "dark": "#FFB4AB" }
          },
          "styles": {
            "card": { "background": "@color/card", "cornerRadius": 12, "padding": 16 }
          }
        }
        """,
    ),
    report = { issue -> Log.w("Sdui", issue.toString()) },
)
```

Activity の `setContent` に `GuideBeansApp()` を置きます。上のバーと画面の端の余白はホストが付けるので、`safeDrawingPadding()` で囲みません。

```kotlin
setContent { GuideBeansApp() }
```

バーと背景は、端末のライト・ダークに合う Material の標準の色です。いつもライトで見せるなら、テーマに `"appearance": "light"` を書きます。アプリの色にするときは、`implementation("androidx.compose.material3:material3")` を足し（版は導入ガイドの BOM で決まります）、`androidx.compose.material3.MaterialTheme` で `MaterialTheme(colorScheme = …) { GuideBeansApp() }` と囲みます。

## 動かす前に確かめる

綴り違いや無い行き先は、[check-screens](check-screens.md) で見つかります。独自の部品は名前を渡します。

```sh
pnpm check-screens <beans.json と bean.json のフォルダ> --components myapp.stars
```

## 画面を足すとき

1. JSON を 1 つ足し、名前をコードの画面の表（Swift は `screens`、Kotlin は `guideBeansScreens`）に足します。
2. 画面が読む `endpoint` を `BeansFetcher` に足します。
3. JSON をサーバから取るなら、`SduiView` を `SduiScreenView` に替えます（[導入ガイド](getting-started.md) の「サーバから画面を取得して描く」）。画面を足すたびにアプリを出し直さなくてよくなります（画面の表も、サーバの答えで決めます）。

下のタブ・ディープリンク・アプリが自分で描く画面との混ぜ方は、[アプリが受け持つこと](app-responsibilities.md) の 8 節にあります。
