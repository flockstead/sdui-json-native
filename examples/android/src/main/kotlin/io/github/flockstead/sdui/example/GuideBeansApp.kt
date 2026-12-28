package io.github.flockstead.sdui.example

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
