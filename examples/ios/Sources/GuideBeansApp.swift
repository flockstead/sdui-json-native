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
