# 公開の前に画面を検査する

画面の JSON の誤りの多くは、アプリを落とさずに黙って崩れます（知らないキーは読み飛ばし、読めない式は `null` になる）。`check-screens` は、画面のフォルダを読んで、そうした所を公開の前に知らせます。配信（[`tools/hosting`](../../tools/hosting/README.md)）が置くときに見るのは JSON の形（JSON Schema）と大きさだけなので、公開の前に回してください。

## 回し方

Node 22.18 以上と pnpm 11。このリポジトリを手元に置き、直下で依存を入れます（アプリに足すものはありません。画面のフォルダは、アプリの中の場所をそのまま渡せます）。

```sh
pnpm install --frozen-lockfile
cd tools/editor
pnpm check-screens <画面のフォルダ>
pnpm check-screens samples/catalog --app samples/catalog.app.json --theme samples/catalog.theme.json
```

ファイル名（`<画面名>.json`）が画面名です。見つけたものがあれば、場所と一緒に出して 1 で終わります。

`navigate` の行き先は、同じフォルダの画面から探します。アプリが自分で描く画面へ移るときは「行き先の画面 … が公開する画面の中に無い」と出るので、能力宣言の `routes` に書いて `--capabilities` で渡してください（`{ "version": 1, "routes": { "product": {} } }`。下の「能力宣言」）。

## 見つけるもの

| 種類 | 例 |
| --- | --- |
| スキーマに合わない | `padding` に `leading` と書く。`row` の `alignment` に `${state.wide ? 'top' : 'center'}` と書く（式の中でも、分かれ道の先に直接書いた文字は見る）。渡した骨格・部品の束・テーマも見る |
| 式のつもりの、ただの文字 | `visible: "state.open"`（いつも出る）、`if` の `condition: "state.n > 0"`（いつも真）、`state` の初めの値に書いた `"${env.route.id}"`（そのままの文字が入る）、`{{state.name}}`（そのままの文字が出る）、`bind: "state.name"`（`state` の下のパスなので `name` と書く）、`path: "lines[0].qty"`（書く先はドットだけで区切るので `lines.0.qty` と書く） |
| 知らない名前・キー | `button` の `title` を `label` と書く、`children` を `chidren`、`onTap` を `onTapp`、`navigate` の `params` を `parms`、綴りの違う部品・アクションの `type`。`onClick`（`onTap`）・`gap`（`spacing`）のような、ほかの道具の名前には正しい名前を添える |
| `state` の書き忘れ・使い忘れ | 書かれていない `state` を読む式、`setState` で書くだけで誰も読まない `state`（`cuont` のような綴り違い） |
| 行き先・指す先が無い | 無い画面への遷移、`reload`・`loadMore`・`setData`・`async` の `source` に無いデータソース、`focus`・`scrollTo`・`swipeCard` の先に無い部品、`actions` に無い `call` の名前 |
| 結果・引数の食い違い | 開いた画面が返さないキーを読む `onResult`（`result.nmae`）、部品が宣言していない引数（`args.subtitel`）、`argTypes` の宣言に合わない引数、開いた画面が読む `env.route.id` を誰も渡さない（`--app` を渡したとき） |
| 必ず `null` になる式 | 構文の誤り、知らない関数、どこにも無い名前（`state.` を書き忘れた `${count}`、一覧の見出しの `${section}`）、引数の数の違い、ノードに書いた `data` をそのノードの子孫でない所（自分の `props`・`onTap` など）から読む式 |
| 型の合わない式 | `'¥' + state.price`（数と文字の `+`）、`state.qty > '3'`、`state.qty == '1'`、`visible: "${state.count}"`（偽は `null` と `false` だけで、`0`・`''`・空の配列は真） |
| 見えない所の `item`・`result` | 一覧の外や部品の中で読む `${item.name}`、`onSuccess` の外で読む `${result}`（いつも `null`）。JSON を文字として見せるなら `$${item.name}` と書く |
| 付けていない名前の `let` | 囲む部品の `let` に無い名前（`let.slae`）、`let` を書いた部品自身の `visible` から読む自分の名前、互いに読み合って値が決まらない名前 |
| 1 回前の値 | 一覧の行の中の入力の `onChange` で、変えた欄を `item` から読む `${item.qty}`（`item` は描いたときの値のまま。`${state.rows[index].qty}` と書く） |
| 走らないイベント | `scroll`・`list`・入力など枠を押せない部品の `onTap`、複数行の `textField` の `onSubmit`（`submitLabel` を書けば走る）、`bind` の無い `pager`・`table` の `onChange` と `table` の `sortable` |
| 入力の範囲と値 | `max` が `min` 以下の `slider`（いつも動かせない）、選択肢の無い `picker`、`min` より前の `max`、`picker` の選択肢に無い `state` の初めの値や `setState` の値（何も選ばれていない表示になる）、`controls` も `autoplay` も無い `video`（再生できない） |
| 書いても効かない所のキー | 項目のある `menu` と一緒の `onTap`、横の `list` の `onRefresh`、`sheet` でない `navigate` の `detents`、`column` に書いた文字の色、`onExpire` の無い `expiresAt` |
| 表示の書き忘れ | 読み込み中・失敗・空の表示が無い |
| 送信の失敗の書き忘れ | 成功したら「入れました」と出すのに `onFailure` の無い `request`（失敗すると何も起きない。わざとなら `onFailure: []`）、送る前に `true` にして `disabled` で読む `state` を、失敗したときに戻さない（押せないままになる） |
| 色とトークン | テーマに無い `@color/brnd`、すぐ後ろの地とほとんど同じ色の文字・アイコン（`--theme` を渡したとき） |
| 読み上げ | 名前の無い押せる部品（アイコンだけの `button` など） |

`state` の型は、初めの値と、`setState`・`bind` が書く値から推します。`data` の型は `--data` の見本の応答から推します。`env` の型は見ません。

## アプリに合わせる

渡すほど、見つけられるものが増えます。

| 選択肢 | 渡すもの |
| --- | --- |
| `--app` | アプリの骨格（タブ・リンク） |
| `--theme` | アプリのテーマ |
| `--component-library` | 部品の束 |
| `--functions`・`--components`・`--actions` | アプリが登録した式の関数・カスタムコンポーネント・アクションの名前（`--components rating,badge`）。渡さないと、組み込みでないものを全部知らせる |
| `--library` | 届く一番古いアプリのライブラリの版（`0.1.0`）。それより新しい部品・props・値を使う所を知らせる。画面ごと（渡せば骨格・束・テーマも）に要る版は `--min-library` で出る。部品の束とテーマのスタイルに書いた分は、`--component-library`・`--theme` も渡すと見る |
| `--capabilities` | アプリの能力宣言（下） |
| `--data` | データの契約（下） |
| `--tests`・`--explore` | [画面のテスト](../spec/screen-tests.md) と [状態をたどる検査](../spec/screen-explore.md) も 1 回で回す |

### 能力宣言（`--capabilities`）

アプリが受ける `custom` の名前と `params`、カスタムコンポーネントの `props`、関数の引数の数、画面の行き先、`env` のキー、登録したアイコンの名前を 1 つの JSON に書きます（書式は [`schema/app-capabilities.schema.json`](../../schema/app-capabilities.schema.json)、見本は [`examples/shared/capabilities.json`](../../examples/shared/capabilities.json)）。宣言に無い名前・キーの書き忘れ・型の違いを知らせます。`--functions` などと `--library` は宣言から決まります。

宣言がアプリのコードとずれないように、アプリのユニットテストで比べます。

- **Android**: `SduiAppCapabilities.declaration(actions = serializer<AppAction>(), routes = serializer<AppRoute>(), …)` で `custom`・`routes` を型から作り、`SduiAppCapabilities.differences(置いた宣言, serializer<AppAction>())` が空なことを確かめます（見本は `examples/android` の `CapabilitiesContractTest`）。
- **iOS**: enum の case は列挙できないので宣言は手で書き、`SduiAppCapabilities.differences(置いた宣言, actions: AppAction.self, names: [case の名前の全部])` が空なことを確かめます（見本は `examples/ios` の `CapabilitiesContractTests`）。

### データの契約（`--data`）

データソースの `request` ごとに、見本の応答を書いた JSON です（書式は [`schema/data-contract.schema.json`](../../schema/data-contract.schema.json)、見本は [`examples/shared/data-contract.json`](../../examples/shared/data-contract.json)）。見本に無いパスを読む式（`data.cart.value.total` の綴り違い、`list` の項目の `item.…`、部品に渡した `args.…`、`request` の `onSuccess` の `result.…`）を知らせます。見本の `null` は「返さないことがある」を表します。

見本が本番の API と同じ形かは、本番（かステージング）の応答を `{"request": {…}, "response": <応答>}` の JSON に保存して比べます。

```sh
(cd kotlin && ./gradlew :sdui-json-native-test-cli:cliJar)
java -jar kotlin/sdui-json-native-test-cli/build/libs/sdui-test.jar contract <データの契約> <応答のファイルかフォルダ>
```

見本のキーが本番に無い・型が違う・見本が `null` でない所に本番が `null` を返す・当たる見本が無い、を知らせ、あれば 1 で終わります。本番にだけあるキーは見ません。

## アプリのテストでも読む

アプリに同梱する JSON は、アプリのユニットテストで `SduiDocument.parse` に通し、`issues` が空なことを確かめてください。コードは次の節にあります。

## 画面のテストを書く

「押すと数が増える」のような動きは、画面を描かずに JSON のテストで確かめられます。[導入ガイド](getting-started.md) の `hello.json` のテストは次の形です。`tap` や `text` では、部品を `id` で指します。

```json
{
  "screen": "hello",
  "tests": [
    {
      "name": "押すと数が増える",
      "steps": [
        { "expect": { "text": { "count": "0 回押しました" } } },
        { "tap": "plus" },
        { "expect": { "state": { "count": 1 }, "text": { "count": "1 回押しました" } } }
      ]
    }
  ]
}
```

`request` の返事やデータソースの値は `given` に書きます（ネットワークには出ません）。手順と確かめの全部は [仕様](../spec/screen-tests.md)、書き方の見本は [`tools/editor/screen-tests/`](../../tools/editor/screen-tests/) にあります。

回し方は 2 つあります。

**アプリのユニットテストで回す。** 実行器の `SduiScreenTest` はライブラリに入っているので、足すものはありません。Android は端末もエミュレータも要らない `app/src/test` のテストで動きます。下の例は、上の JSON を `app/src/test/screen-tests/hello.json` に置いたものです。

```kotlin
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.document.SduiDocument
import io.github.flockstead.sdui.core.testing.SduiScreenTest
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Test
import java.io.File

class ScreensTest {
    private fun document(name: String) = SduiDocument.parse(File("src/main/assets/$name.json").readText())

    @Test
    fun parsesWithoutIssues() {
        assertEquals(emptyList<Any>(), document("hello").issues)
    }

    @Test
    fun screenTestsPass() = runBlocking {
        val files = File("src/test/screen-tests").listFiles().orEmpty().sorted()
        val failures = files.flatMap { file ->
            val content = JsonValue.parse(file.readText())
            val screen = document(content["screen"]?.stringValue.orEmpty())
            content["tests"]?.arrayValue.orEmpty().flatMap { test ->
                val result = SduiScreenTest.run(screen, test)
                result.failures.map { "${file.name} ${result.name}: ${it.message}" }
            }
        }
        assertEquals(emptyList<String>(), failures)
    }
}
```

iOS はテストのターゲットに画面の JSON とテストの JSON（ここでは `hello-tests.json`）を足します。

```swift
import SduiNative
import XCTest

final class ScreensTests: XCTestCase {
    private func json(_ name: String) throws -> JsonValue {
        let url = try XCTUnwrap(Bundle(for: Self.self).url(forResource: name, withExtension: "json"))
        return try JsonValue.parse(Data(contentsOf: url))
    }

    @MainActor
    func testScreenTestsPass() async throws {
        let content = try json("hello-tests")
        let screen = try SduiDocument.parse(json(content["screen"]?.stringValue ?? ""))
        XCTAssertTrue(screen.issues.isEmpty)
        for test in content["tests"]?.arrayValue ?? [] {
            let result = await SduiScreenTest.run(screen, test: test)
            XCTAssertTrue(result.passed, result.failures.map(\.message).joined(separator: "\n"))
        }
    }
}
```

**コマンドで回す。** 画面を別のリポジトリで持つときなどは、検査と一緒に回せます。

```sh
pnpm check-screens <画面のフォルダ> --tests <テストのフォルダ>
```

Node を使わない CI では、JDK 17 以上だけで作れる jar を使います（Android SDK は要りません）。

```sh
(cd kotlin && ./gradlew :sdui-json-native-test-cli:cliJar)
java -jar kotlin/sdui-json-native-test-cli/build/libs/sdui-test.jar <画面のフォルダ> <テストのフォルダ>
```
