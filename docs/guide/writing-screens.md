# 画面の JSON の書き方（入門）

並べる・動かす・取ってきたデータを出す・ほかの画面へ移る、の順に、商品の一覧の画面を 1 つ作りながら覚えます。読み終わると、[部品カタログの JSON](../../tools/editor/samples/catalog/) を読んで真似できるようになります。細かい決まりは [仕様](../spec/schema-v1.md) にあります。

試すときは、[導入ガイド](getting-started.md) の 2 節の `hello.json` を、ここの JSON に入れ替えてください（4 節からは、データを返す fetcher も要ります）。

## 1. 並べる

画面はノードの木です。ノードは `type`（部品の種類）・`props`（その部品への指定）・`children`（中に並べるノード）でできています。いちばん外側は `version` と `body` です。

```json
{
  "version": 1,
  "body": {
    "type": "column",
    "props": { "padding": 16, "spacing": 12, "width": "fill" },
    "children": [
      { "type": "text", "props": { "text": "今日のおすすめ", "fontSize": 24, "fontWeight": "bold" } },
      {
        "type": "row",
        "props": { "spacing": 8, "alignment": "center" },
        "children": [
          { "type": "icon", "props": { "name": "star", "size": 20, "color": "#C8873A" } },
          { "type": "text", "props": { "text": "リネンのシャツ" } },
          { "type": "spacer" },
          { "type": "text", "props": { "text": "¥4,900", "color": "#666666" } }
        ]
      }
    ]
  }
}
```

並べる部品は次の 4 つから始めます。

| `type` | 並べ方 |
| --- | --- |
| `column` | 縦に並べる |
| `row` | 横に並べる |
| `stack` | 重ねる（後に書いたものが手前） |
| `scroll` | 入りきらない中身をスクロールさせる |

- 間は `spacing`、内側の余白は `padding`、揃えは `alignment`（`start`・`center`・`end`）です。
- 幅と高さは、書かなければ中身の大きさです。親いっぱいに広げるときは `"width": "fill"` と書きます。
- 左右は `left`・`right` でなく `start`・`end` と書きます（右から左に書く言語で入れ替わります）。
- `padding`・`background`・`cornerRadius`・`border`・`opacity` などの見た目は、どの部品にも書けます（[仕様 12 節](../spec/schema-v1.md)）。

## 2. 値を持って、動かす

画面の中で変わる値は `state` に置きます。文字列の中に `${…}` と書くと、その値を読みます。押したときなどの動きは `on…` に書きます。

```json
{
  "version": 1,
  "state": { "quantity": 1 },
  "body": {
    "type": "column",
    "props": { "padding": 16, "spacing": 12 },
    "children": [
      { "type": "text", "props": { "text": "数量：${state.quantity}" } },
      {
        "type": "button",
        "props": { "title": "増やす", "disabled": "${state.quantity >= 5}" },
        "onTap": { "type": "setState", "path": "quantity", "value": "${state.quantity + 1}" }
      },
      {
        "type": "button",
        "props": { "title": "減らす", "disabled": "${state.quantity <= 1}" },
        "onTap": { "type": "setState", "path": "quantity", "value": "${state.quantity - 1}" }
      },
      {
        "type": "text",
        "props": { "text": "お 1 人さま 5 点までです", "color": "#B3261E" },
        "visible": "${state.quantity >= 5}"
      }
    ]
  }
}
```

- `setState` の `path` には、`state.` を書きません（`"quantity"`。中の値は `"form.email"` のように点でつなぐ）。読むときは `state.` を付けます。
- 文字列が `${…}` だけなら、値の型が残ります（`"${state.quantity + 1}"` は数の 2）。ほかの文字と混ぜると文字になります。
- 出す・出さないは `visible` です。偽になるのは `false` と `null` だけで、`0` や空の文字は真です。数で分けるときは `${state.quantity > 0}` のように比べて書きます。
- 選び分けは `${条件 ? 値 : 値}`、`null` のときの代わりは `${値 ?? 代わり}` です。
- 動きをいくつも続けるときは、`onTap` に配列で並べます。上から順に実行し、失敗したらそこで止まります。

よく使うアクションです。全部は [仕様 1.3 節](../spec/schema-v1.md) にあります。

| `type` | すること |
| --- | --- |
| `setState` | `state` に書く |
| `if` | `condition` が真なら `then`、そうでなければ `else` |
| `navigate`・`back` | ほかの画面へ移る・戻る |
| `request` | アプリに取得や送信を頼む（結果は `onSuccess`・`onFailure`） |
| `reload` | データを取り直す |
| `setData` | 取り直さずに、データの値を差し替える（カートに入れた応答が、新しいカートを返すときなど） |
| `openURL`・`share`・`toast`・`alert` | リンク・共有・短い知らせ・確認 |
| `custom` | アプリが用意した処理を名前で呼ぶ |

## 3. 入力する

入力の部品は、`bind` に書いた `state` の場所を読み書きします。`setState` を書かなくても、打つたびに値が入ります。

```json
{
  "version": 1,
  "state": { "keyword": "", "inStock": false },
  "body": {
    "type": "column",
    "props": { "padding": 16, "spacing": 12, "width": "fill" },
    "children": [
      { "type": "textField", "props": { "bind": "keyword", "placeholder": "商品を探す", "submitLabel": "search" } },
      { "type": "toggle", "props": { "bind": "inStock", "label": "在庫のあるものだけ" } },
      {
        "type": "text",
        "props": { "text": "「${state.keyword}」で探します" },
        "visible": "${!isEmpty(trim(state.keyword))}"
      }
    ]
  }
}
```

ほかに `picker`（選ぶ）・`slider`（つまみ）・`datePicker`（日付）・`calendar`（期間）があります。

## 4. 取ってきたデータを出す

サーバの値は `data` に名前を付けて宣言します。`request` の中身は、そのままアプリの fetcher に渡ります。書き方はアプリと決めてください（ここでは `endpoint` と `params`）。結果は `data.<名前>.value` に入ります。

```json
{
  "version": 1,
  "data": {
    "products": { "request": { "endpoint": "products", "params": { "category": "shirts" } } }
  },
  "body": {
    "type": "async",
    "source": "products",
    "loading": { "type": "skeleton", "props": { "shape": "text", "lines": 3, "padding": 16 } },
    "error": {
      "type": "column",
      "props": { "padding": 16, "spacing": 8 },
      "children": [
        { "type": "text", "props": { "text": "読み込めませんでした" } },
        { "type": "button", "props": { "title": "もう一度" }, "onTap": { "type": "reload", "source": "products" } }
      ]
    },
    "content": {
      "type": "list",
      "props": { "items": "${data.products.value.items}", "key": "id", "spacing": 12, "padding": 16 },
      "template": {
        "type": "row",
        "props": { "spacing": 8, "width": "fill" },
        "children": [
          { "type": "text", "props": { "text": "${item.name}" } },
          { "type": "spacer" },
          { "type": "text", "props": { "text": "${formatCurrency(item.price, 'JPY')}" } }
        ]
      },
      "empty": { "type": "text", "props": { "text": "商品はまだありません" } }
    }
  }
}
```

この画面は、fetcher が次の形の JSON を返すと動きます（決まった答えを返す fetcher の書き方は [2 画面の小さなアプリ](small-app.md)）。

```json
{ "items": [{ "id": "p-1", "name": "リネンのシャツ", "price": 4900 }] }
```

- `async` は、読み込み中・失敗・届いた後を出し分けます。3 つとも書いてください。
- 一度届いた後の読み直し（絞り込みを変えた・引っ張って更新した）に失敗すると、`async` は `error` でなく、前の内容を出し続けます。絞り込む前の商品が、新しい条件の下に並んだままになります。前の内容だと分かるように、知らせとボタンを `async` の前に置いてください。

  ```json
  {
    "type": "row",
    "visible": "${data.products.status == 'error' && data.products.value != null}",
    "props": { "spacing": 8, "width": "fill", "padding": { "horizontal": 16 } },
    "children": [
      { "type": "text", "props": { "text": "通信できず、前の内容を表示しています", "width": "fill" } },
      { "type": "button", "props": { "title": "再読み込み" }, "onTap": { "type": "reload", "source": "products" } }
    ]
  }
  ```

- `loadMore` で続きを読む一覧は、続きの失敗を `data.<名前>.moreError` で読めます。`footer` に「もう一度」のボタン（`loadMore`）を出すと、下の端で止まりません。
- `list` は、`items` の 1 つごとに `template` を描きます。その中では `item`（その項目）と `index`（0 からの番号）を読めます。
- `key` には、項目を見分けるキーの名前を書きます。並びが変わっても、行の状態が正しい項目に付いていきます。
- 商品の説明のように HTML で届く文字は、`{ "type": "html", "props": { "text": "${data.product.value.description}" } }` で描きます（0.3.0 から）。

### 同じ式に名前を付ける

同じ式を何か所にも書くときは、囲む部品の `let` に名前を付けて、`let.名前` で読みます（0.4.0 から）。直す所が 1 か所になります。

```json
{
  "type": "column",
  "let": { "sale": "${item.price - item.discount}" },
  "children": [
    { "type": "text", "props": { "text": "${formatNumber(let.sale)} 円" } },
    { "type": "text", "visible": "${let.sale >= 5000}", "props": { "text": "送料無料" } }
  ]
}
```

- 名前は、書いた部品とその中から読めます。書いた部品自身の `visible` からは読めないので、出し分けに使うときは囲む部品に書きます。
- 並べた名前どうしも読めます。`"item": "${data.item.value}"` と `"left": "${let.item.stock}"` を並べられ、書く順は問いません。自分と同じ名前（`"v": "${let.v + 1}"`）だけは、囲む部品の `v` を読みます。
- `let` の値は、いつも今の `state`・`data` から計算します。押したら変わる値は `state` に置いてください。

### 行を指で並べ替える

`list` に `reorder` を書くと、行を長押しして動かせます（0.3.0 から）。離すと、新しい並びを `state` に書き、`onReorder` を実行します。

```json
{
  "version": 1,
  "state": { "tasks": [{ "id": "t-1", "name": "水やり" }, { "id": "t-2", "name": "買い物" }] },
  "body": {
    "type": "list",
    "props": { "items": "${state.tasks}", "key": "id", "reorder": { "bind": "tasks", "locale": "ja" }, "spacing": 8, "padding": 16 },
    "onReorder": { "type": "request", "request": { "endpoint": "saveOrder", "tasks": "${state.tasks}" } },
    "template": { "type": "text", "props": { "text": "${item.name}", "width": "fill", "padding": 12 } }
  }
}
```

- `bind` は、`items` と同じ `state` の配列を指します。`data` の配列は、先に `state` へ写します。
- 読み上げでは、行の操作の一覧から「上へ」「下へ」を選べます。言葉は `locale` で決まり、書かなければ英語です。

## 5. ほかの画面へ移る

`navigate` の `route` に画面の名前を、`params` に渡す値を書きます。

```json
{
  "version": 1,
  "body": {
    "type": "button",
    "props": { "title": "詳しく見る" },
    "onTap": { "type": "navigate", "route": "product", "params": { "id": "p-1" } }
  }
}
```

開いた画面では、渡した値を `env.route` で読みます（`"${env.route.id}"`）。`env` はアプリが渡す読み取り専用の値で、JSON からは書けません。どの名前でどの画面を開くかは、アプリが決めます。`SduiNavigationHost` を使うと、画面の履歴と戻る操作まで任せられます（写して動く例は [2 画面の小さなアプリ](small-app.md)、細かい決まりは[アプリが受け持つこと](app-responsibilities.md) の 8 節）。

### 画面の上のバー

題とボタンは、画面の `navigation` に書きます。描くのは `SduiNavigationHost` です。

```json
{
  "version": 1,
  "state": { "liked": false },
  "navigation": {
    "title": "こもれび珈琲",
    "titleImage": { "url": "https://cdn.example.com/logo.png", "aspectRatio": 4 },
    "leadingActions": [
      { "id": "menu", "label": "メニュー", "icon": "menu", "onTap": { "type": "navigate", "route": "menu", "presentation": "sheet" } }
    ],
    "actions": [
      { "id": "like", "label": "お気に入り", "icon": "${state.liked ? 'heart.fill' : 'heart'}", "onTap": { "type": "setState", "path": "liked", "value": "${!state.liked}" } }
    ]
  },
  "body": { "type": "text", "props": { "text": "本日のおすすめ", "padding": 16 } }
}
```

- `actions` は右、`leadingActions` は左のボタンです。戻るボタンがあれば、その右に並びます。
- `titleImage` は、題の代わりに出す画像です。`title` も書きます。読み上げと、`url` が空・画像ローダーが無いときに使います。取得に失敗したときの絵は、アプリの画像ローダーが決めます（`alt` に題が届くので、それを描けば題の文字になります）。
- `leadingActions` と `titleImage` は 0.3.0 からです。前の版のアプリでは出ません。

書きかけの入力がある画面は、閉じる前に確かめられます。

```json
"navigation": {
  "title": "レビューを書く",
  "confirmLeave": {
    "when": "${state.draft != ''}",
    "title": "書いた内容を破棄しますか？",
    "leave": "破棄する",
    "stay": "編集に戻る"
  }
}
```

- `when` が真の間だけ、戻るボタン・×・シートを払う操作・Android の戻る操作で確認が出ます。
- `back` アクションでは出ません。保存や投稿が終わったら、そのまま `back` で閉じてください。
- 初めの値がサーバから来る画面は、`${state.name != data.profile.value.name}` のように、元の値と比べます。
- 0.4.0 からです。前の版のアプリでは、確かめずに閉じます。

### 入力した言葉で Web のページを開く

```json
{ "type": "openURL", "url": "https://www.example.com/search?q=${encodeURL(state.keyword)}" }
```

打った文字を URL に入れるときは、`encodeURL` で包みます。包まないと、「T&C」は途中で切れ、「50%」は URL として開けません。決まった日本語を入れるときも `${encodeURL('春')}` と書きます。`encodeURL` は 0.4.0 からです。

## 6. 同じものを何度も書かない

- **画面の中で使い回す形** は、`components` に部品として書き、`@component/<名前>` で使います。中では、渡した値を `args` で読みます。値の種類・選択肢・必須かは `argTypes` に書けます。公開前の検査が、合わない値を渡している所を知らせます（[仕様](../spec/schema-v1.md) の 1.6 節）。
- **色・余白・文字の決まり** は、画面に直接書かずにテーマへ置き、`@color/…`・`@space/…`・`@typography/…` で参照します。テーマを替えると、全部の画面が一度に変わります（[導入ガイド](getting-started.md) の「テーマ」）。

ここまでを 1 つにまとめた画面です。

```json
{
  "version": 1,
  "state": { "liked": [] },
  "data": {
    "products": { "request": { "endpoint": "products", "params": { "category": "shirts" } } }
  },
  "components": {
    "productRow": {
      "args": { "id": "", "name": "", "price": 0 },
      "body": {
        "type": "row",
        "props": { "spacing": 12, "alignment": "center", "padding": 12, "width": "fill", "background": "#F6F2EC", "cornerRadius": 12 },
        "onTap": { "type": "navigate", "route": "product", "params": { "id": "${args.id}" } },
        "children": [
          {
            "type": "column",
            "props": { "spacing": 4 },
            "children": [
              { "type": "text", "props": { "text": "${args.name}", "fontWeight": "semibold", "color": "#2B2118" } },
              { "type": "text", "props": { "text": "${formatCurrency(args.price, 'JPY')}", "color": "#6B5B4B" } }
            ]
          },
          { "type": "spacer" },
          {
            "type": "icon",
            "props": {
              "name": "${contains(state.liked, args.id) ? 'heart.fill' : 'heart'}",
              "size": 24,
              "color": "#B3261E",
              "accessibilityLabel": "お気に入り"
            },
            "onTap": { "type": "setState", "path": "liked", "value": "${toggle(state.liked, args.id)}" }
          }
        ]
      }
    }
  },
  "body": {
    "type": "async",
    "source": "products",
    "loading": { "type": "skeleton", "props": { "shape": "text", "lines": 3, "padding": 16 } },
    "error": {
      "type": "column",
      "props": { "padding": 16, "spacing": 8 },
      "children": [
        { "type": "text", "props": { "text": "読み込めませんでした" } },
        { "type": "button", "props": { "title": "もう一度" }, "onTap": { "type": "reload", "source": "products" } }
      ]
    },
    "content": {
      "type": "list",
      "props": { "items": "${data.products.value.items}", "key": "id", "spacing": 12, "padding": 16 },
      "template": {
        "type": "@component/productRow",
        "args": { "id": "${item.id}", "name": "${item.name}", "price": "${item.price}" }
      },
      "empty": { "type": "text", "props": { "text": "商品はまだありません" } }
    }
  }
}
```

## 7. 専用のキーが無いときの書き方

| したいこと | 書き方 |
| --- | --- |
| 最小の幅を決める（短い文字のタブも同じ幅より小さくしない） | `minWidth` を書く（`{ "type": "column", "props": { "minWidth": 88, "alignment": "center" }, … }`）。0.2.0 まででも動かすなら、`stack` に、文字と、幅だけの空の `column`（`{ "type": "column", "props": { "width": 88, "height": 1 } }`）を重ねる。`stack` は大きいほうの幅になる |
| タブレットで中身を広げすぎない | 画面の `column` に `alignment: "center"` を書き、中の `column` に `"width": "fill", "maxWidth": 600` を書く |
| 横に並べた 2 つの幅を 1:2 や 40% で決める | 残りを分け合う子に `weight` を書く。1:2 は `"width": "fill"` の 2 つ目に `"weight": 2`、40% は `"width": "fill", "weight": 2` の隣に `{ "type": "spacer", "props": { "weight": 3 } }` |
| 写真の右上に「NEW」、左下に値段のように、別々の角へ重ねる | `stack` の子に `stackAlignment` を書く。`{ "type": "text", "props": { "text": "NEW", "stackAlignment": "topEnd" } }`・`"stackAlignment": "bottomStart"`。書かない子は `stack` の `alignment` |
| 写真の中の決まった場所に、商品の印をサーバの数だけ重ねる | 写真の上に `width`・`height` を `fill` にした `stack` を重ね、`items` と `template` を書く。場所は `template` の `"stackAlignment": { "x": "${item.x}", "y": "${item.y}" }`（0〜1 の割合。印の真ん中が来る所） |
| 見出しの右に並べ替えの `picker` を小さく置く、スイッチを文字の隣に付ける | `picker`・`datePicker`・`toggle` に `"width": "hug"` を書く（書かないと横に広がる）。`row` に見出し（`width: "fill"`）、`picker`（`width: "hug"`）の順に並べる |
| カートで選んだ商品の小計を足す | `"${sum(filter(state.cart, 'on', true), 'subtotal')}"`（税・割引まで入れた支払額はサーバで計算する） |
| カートの ＋・－ で数を変えてサーバに送る | 送っている間は、ほかの ＋・－ も送らず、レジにも進めないようにする（1 つのボタンの連打は自動で止まるが、別のボタンは止まらず、変わる前の数から計算して送る）。`onTap` に `{ "type": "if", "condition": "${!state.busy}", "then": { "do": [{ "type": "setState", "path": "busy", "value": true }, { "type": "request", "request": { "endpoint": "cart.update", "line": "${item.line}", "qty": "${item.qty + 1}" } }, { "type": "reload", "source": "cart" }], "finally": { "type": "setState", "path": "busy", "value": false } } }` を書き、レジのボタンに `"disabled": "${state.busy}"` を書く |
| 在庫のある店だけ・○円以下だけのように、等しいのほかの条件で絞る（数・空の表示も絞った後になる） | `"${filter(data.shops.value, 'stock', '!=', 'out')}"`・`"${filter(state.items, 'price', '<=', 5000)}"`。読んだ `id` に無いものは `"${filter(data.news.value, 'id', 'notIn', state.readIds)}"`。条件を重ねるには `filter` の中に `filter` を書く |
| 設定の画面で、サーバにある値をスイッチにそのまま出し、切り替えたら送る | `toggle`・`picker`・`slider`・`datePicker` に、`bind` の代わりに `"value": "${data.settings.value.push}"` を書く。選んだ値は `onChange` の中の `${value}` で読む（`request` で送り、`onSuccess` で `reload`）。送り終わるまで選んだ値を見せ、失敗したら元の値に戻る |
| 選んだサイズを「S・M・L」のように 1 つの文にする | `"${join(state.sizes, '・')}"`。項目の中の値なら `"${join(state.cart, '、', 'name')}"` |
| 選んだ項目の理由が全部入っているか確かめる | `"${!contains(pick(state.reason, state.selected), null)}"`（理由を `reason.${item.id}` に書いておく）。数の合計なら `sum(pick(state.count, state.selected))` |
| 「すべて選ぶ」でまとめてチェックを付ける | `{ "type": "setState", "path": "selected", "value": "${pluck(data.favorites.value, 'id')}" }`（外すのは `[]`） |
| 入れた言葉を含むものだけに絞る | `"${filter(data.questions.value, 'title', 'contains', state.query)}"`（`state.query` が空なら全部） |
| スタンプの枠のように、数だけ決まったものを並べる | `items` に `"${range(1, 10)}"` を書き、`"${item <= data.card.value.count}"` で押した印を出し分ける |
| 色×サイズの表のように、項目ごとに入れた数を足す | 数を `qty.${item.id}` に書き、合計は `"${sum(values(state.qty))}"` |
| ポイント・割引を円に丸めて計算する | `"${floor(state.total * 0.01)}"`（四捨五入は `round`、切り上げは `ceil`）。見せるだけなら `formatNumber(x, 0)` |
| 「あと 1,200 円で送料無料」のように、足りない分を出す（足りたら 0 で止める） | `"${max(3000 - state.total, 0)}"`。上限で止めるなら `min`（`"${min(state.count, 99)}"`） |
| 数を入れた商品だけを、確かめる画面に並べる | 数を `qty.${item.id}` に書き、`"items": "${filter(data.products.value, 'id', 'in', keys(state.qty))}"`。`id` が文字列のときに使える（数の `id` は合わない）。0 に戻した商品も残るので、`template` で `"visible": "${state.qty[item.id] > 0}"` と隠す |
| 全角で入れた郵便番号・電話番号も受け付ける | `"${matches(halfwidth(state.zip), '[0-9]{3}-?[0-9]{4}')}"` |
| 「S,M,L」の 1 つの文字を選択肢に分ける | `"${split(item.sizes, ',')}"` |
| サーバの店の一覧（`{id, name}`）を選択肢にする | `picker` に `"options": "${data.stores.value}", "valueKey": "id", "labelKey": "name"` を書く |
| タブが全部入れば幅を等分し、入らなければ横に流す | `firstFit` に、`row`（子は `width: "fill"`）、横の `scroll` の順に並べる。入る最初の 1 つだけを描く（`{ "type": "firstFit", "children": [{ "type": "row", … }, { "type": "scroll", "props": { "axis": "horizontal" }, … }] }`） |
| 大きな文字でも、商品を横に流す棚の値段が隠れないようにする | 高さを数で決めた横の `list` でなく、横の `scroll`（`height` は書かない）に、`items`・`template` を書いた `row` を置く。高さが中身に合わせて伸びる（`{ "type": "scroll", "props": { "axis": "horizontal" }, "children": [{ "type": "row", "props": { "items": "${data.products.value}", "key": "id", "alignment": "start", "spacing": 12 }, "template": { … } }] }`）。並べて置くので、数が多い棚は横の `list` にする |
| 大きな文字でも、行の右の金額や「すべて見る」が潰れないようにする | 間に `spacer` を置かず、左の文字に `"width": "fill"` を書く。左の文字が先に折り返す |
| 横に流れるタブで、選んだタブを真ん中に寄せる | 横の `scroll`・`list` に `id` を付け、`{ "type": "scrollTo", "target": "tabs", "key": "…", "align": "center" }` を送る |
| 数の決まっていない小さなもの（色の丸など）を横に並べる | `row` に `items` と `template` を書く（`{ "type": "row", "props": { "items": "${item.colors}", "spacing": 4 }, "template": { "type": "column", "props": { "width": 12, "height": 12, "cornerRadius": 6, "background": "${item}" } } }`）。折り返すなら `wrap: true`。100 個を超える・スクロールさせるなら `list` |
| 広い端末ではカードの列を増やす | `row` に `wrap: true` と `minColumnWidth` を書き、カードは `width: "fill"` にする（`{ "type": "row", "props": { "wrap": true, "minColumnWidth": 160, "spacing": 12, "lineSpacing": 12 }, "children": [ … ] }`）。160 より狭くならない数だけ同じ幅の列に並ぶ。項目が多くてスクロールさせるなら、`grid` の `minColumnWidth`（0.2.0 までのアプリでは `columns` の数で並ぶので、両方書いておく） |
| 折り返したタグを真ん中に寄せる | `row` に `wrap: true` と `lineAlignment: "center"` を書く |
| 「SALE」の札を斜めに貼る・縦の札を画面の端に付ける | `rotation` に角度を書く（`"rotation": -8`。度で、時計回りが正。-360〜360）。並びの大きさは傾ける前のままなので、隣と重ならないように余白を空ける |
| 「M」と「フリー」のように、欧文と和文のチップの高さをそろえる | `text`・`button` に `lineHeight` と `"lineHeightMode": "box"` を書く。1 行だけでも `lineHeight` の高さになる（文字の大きさの 1.5 倍くらいから。書体の高さより小さい値では縮まない） |
| 選んだかどうかを丸い印で見せる（1 つだけ選ぶ行） | `{ "type": "icon", "props": { "name": "${state.pay == item.id ? 'radioSelected' : 'circle'}" } }` を行に置き、行の `onTap` で `setState` を書く |
| 画面のどこを引いても更新する | 画面全体を 1 つの縦の `scroll`・`list` にして、`onRefresh` を書く。上に固定する見出しは `sticky` にする |
| `pager` の点に地を付ける・形を変える | `showsIndicators: false` にし、`pager` の `bind` の番号を読む自分の点を `stack` で重ねる |
| 横に流れる `list` の下が大きく空くのを直す | `list` に `height` を数で書く（書かないと、縦の並びの残りの高さを全部取る）。項目が少なければ、横の `scroll` に並べると中身の高さになる |
| 荷物の追跡のように、丸と丸を縦の線でつなぐ | 1 段を `row` にし、左を `"height": "fill"` の `column`、その中に丸と `"width": 2, "height": "fill"` の線を置く。線は、右の文字の高さまで伸びる（`{ "type": "column", "props": { "width": 24, "height": "fill", "alignment": "center" }, "children": [丸, 線] }`） |
| 両 OS で同じ高さにする（タブ・ボタンなど） | `height` を数で書く。書かなければ「余白 + 文字の行の高さ」で、行の高さは書体で決まるので OS で違う（Android の日本語は欧文より高い） |

### 時間で動かす

決まった時刻に何かをするには、ノードに `expiresAt`（時刻）と `onExpire`（届いたら走らせるアクション）を書きます。時刻を `state` に置き、走るたびに書き換えると、くり返しになります。時刻は `env.now`（ミリ秒）に足して作り、1 秒ごとに見られます。

5 秒ごとに次へ進むバナーです。指でめくったら `onChange` で時刻を入れ直すので、めくった直後には動きません。

```json
{
  "version": 1,
  "state": { "page": 0, "turnAt": null, "banners": ["冬のセール", "新作のコート", "送料無料"] },
  "body": {
    "type": "pager",
    "props": { "items": "${state.banners}", "bind": "page", "width": "fill", "height": 160 },
    "template": { "type": "text", "props": { "text": "${item}", "padding": 16 } },
    "expiresAt": "${state.turnAt}",
    "onAppear": { "type": "setState", "path": "turnAt", "value": "${env.now + 5000}" },
    "onChange": { "type": "setState", "path": "turnAt", "value": "${env.now + 5000}" },
    "onExpire": [
      { "type": "setState", "path": "page", "value": "${((state.page ?? 0) + 1) % length(state.banners)}" },
      { "type": "setState", "path": "turnAt", "value": "${env.now + 5000}" }
    ]
  }
}
```

「カートから消しました・元に戻す」のように、数秒だけ出す押せる帯も同じ書き方です（`toast` は文字だけで、押せません）。消す前の値を帯と一緒に持ち、時刻が来たら帯ごと消します。

```json
{
  "version": 1,
  "state": { "cart": ["シャツ", "ズボン"], "removed": null },
  "body": {
    "type": "column",
    "props": { "width": "fill", "spacing": 12, "padding": 16 },
    "children": [
      { "type": "text", "props": { "text": "${length(state.cart)} 点" } },
      {
        "type": "button",
        "props": { "title": "全部消す" },
        "onTap": [
          { "type": "setState", "path": "removed", "value": { "cart": "${state.cart}", "until": "${env.now + 5000}" } },
          { "type": "setState", "path": "cart", "value": [] }
        ]
      },
      {
        "type": "row",
        "visible": "${state.removed != null}",
        "props": { "width": "fill", "spacing": 12, "padding": 12, "cornerRadius": 8, "background": "#E8EAED" },
        "expiresAt": "${state.removed.until}",
        "onExpire": { "type": "setState", "path": "removed", "value": null },
        "children": [
          { "type": "text", "props": { "text": "カートから消しました", "width": "fill" } },
          {
            "type": "button",
            "props": { "title": "元に戻す" },
            "onTap": [
              { "type": "setState", "path": "cart", "value": "${state.removed.cart}" },
              { "type": "setState", "path": "removed", "value": null }
            ]
          }
        ]
      }
    ]
  }
}
```

## 8. 思ったとおりに出ないとき

壊れた JSON でもアプリは落ちず、読めない所を飛ばして描き続けます。何も出ないときは、次を見ます。

- **ログ。** 開発のビルドでは、読めなかった所と理由がログに出ます。
- **`check-screens`。** 綴り違い・型の合わない式・書いても効かない所のキーを、動かす前に知らせます（[公開の前に画面を検査する](check-screens.md)）。
- **コードエディタの補完。** [`schema/sdui.schema.json`](../../schema/sdui.schema.json) をプロジェクトに写し、画面のフォルダに当てると、キーの候補と誤りが出ます。VS Code なら `.vscode/settings.json` に次のように書きます。

```json
{ "json.schemas": [{ "fileMatch": ["/app/src/main/assets/*.json"], "url": "./schema/sdui.schema.json" }] }
```

## 次に読むもの

- [部品カタログの JSON](../../tools/editor/samples/catalog/)：部品ごとの書き方と、動く見本（見本のアプリで開けます）
- [仕様](../spec/schema-v1.md)：13 節（部品）、12 節（見た目）、5 節（式と関数）、9〜11 節（アクションとデータ）
- [画面のテストを書く](check-screens.md#画面のテストを書く)：押したときの動きを、JSON で書いて確かめる
