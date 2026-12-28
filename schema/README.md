# schema

SwiftUI / Jetpack Compose の両実装で共有する JSON Schema・サンプル・テスト表です。仕様は [`docs/spec/schema-v1.md`](../docs/spec/schema-v1.md)。

- `sdui.schema.json`: 画面ドキュメント v1 の JSON Schema
- `samples/documents/`: 画面ドキュメントの見本。両方のテストが「問題（issue）なしで読める」ことを確かめる
- `samples/expressions/`: 式言語のテスト表（`scope` と、`template`・`expect`・`issues` の行。`strings` があれば `t()` の文言の表）
- `samples/actions/`: アクション列の実行のテスト表（実行後の `state`・アプリへの呼び出し・報告。行の `strings` は `t()` の文言の表）
- `samples/data/`: データソース 1 つの状態の移り変わりのテスト表（出来事・指示・`data.<名前>` に出す値）
- `samples/scopes/`: 式を評価する場所（表示・各イベント・`call` の先・部品の中・一覧の行など）ごとに読める値を、端末で画面を描いて比べる表（両 OS のレンダラのテストが読む）
- `samples/state-kept/`: 回転・裏に回る・別の画面から戻るなどの操作の前と後で、部品の様子も走ったイベントも変わらないことの表（両 OS のレンダラのテストが、全部の行に全部の操作をかける）。能力表の部品は、どれかの行に必ず出す。`style-switches.json` は、式で付いたり消えたりするスタイルの値で中身を作り直さないことの表。`rearranges.json` は、並べ方を決める指定（折り返し・高さ・並べ替え）を式で替えても子を作り直さないことの表
- `samples/root-background/`: 画面のいちばん外のノードの背景の色（`SduiDocument.rootBackground`）を、端末のライト・ダークごとに決める表
- `samples/renderer-api/`: レンダラのための API の印（Swift の `@_spi(Renderer)`、Kotlin の `@SduiRendererApi`）を付けた型の表。両実装のテストが、自分のソースの印と比べる
- `samples/hidden/`: 別のタブ・モーダル・シート・次の画面・アプリの裏で見えなくなった画面が、見えない間に何をしてよいか（読み直し・遅れて届いた `focus`・`swipeCard`・`scrollTo`・`onExpire`・`onAppear`・`reloadOn`）の表。書き方はファイルの `description`。Android は `SduiHiddenScreenTest`、iOS は `HiddenScreenTests` が読む（iOS のモーダルはタブのバーを覆うので、`modalTab` は見ない）
  - `ops`: 操作。`kind` は、画面が見えたまま（`stays`）・見えたまま並べ方が変わって戻る（`reshapes`）・上を覆われる（`covers`）・一度消えて出直す（`leaves`）・新しいプロセスで始まる（`restarts`）。`fires` は走ってよいイベント、`iosSkip` は iOS でかけない理由
  - `rows`: `screen` の画面を `touch` の順に触ってから比べる。`tap`（その文字・読み上げの名前を押す）・`tapAt`・`doubleTapAt`（画面 400×400 の中の点）・`drag`（始点と終点）・`action`（`on` の文字の部品の読み上げの操作）・`increment`（読み上げの操作でスライダーを 1 段増やす）・`type`・`select`（入力欄に打つ・選ぶ）。触った後に出ているはずの文字を `shows` に書ける。値を持たない部品は `untouched: true`
  - `differs`: 変わってよい操作と、その理由。変わってよいのは選んでいる欄（`focus`）・開いた一覧（`popup`）だけで、入力した文字などの値は残ること。`picture`: 値が絵にしか出ない。`alone`: フォーカス・重ねた窓を使うので 1 つずつ出す。`ios`: iOS での触り方（`touch`）か、触れない理由（`skip`）
  - ここに書けないもの：引っ張って更新の印（Android は `SduiRefreshRecreateTest`）、動画の再生と位置（`SduiVideoViewTest`）、画面の履歴と結果の受け渡し（`SduiNavigationRecreateTest`）
- `samples/screen-life/`: 画面を開く・閉じる・タブを移る・回転する・アプリを裏に回す操作の組み合わせで、どの画面の `onAppear`・`onDisappear` が走り、どの画面が定期に取得し直し、どの画面が残るかの表（`tools/gen_screen_life.py` が作る）。両 OS のレンダラのテストが、`op` を順にかけて比べる。
- `samples/navigation-bursts/`: 画面を開く・閉じる・タブを移る操作を、間を置かずに続けたときの、画面の出入りの表。レンダラのテストが、続けた後に出ている画面と `onAppear`・`onDisappear` を比べる。
- `samples/panel-stack/`: パネル・積む画面・モーダル・シート・タブ・回転の組み合わせで、いちばん手前に出るものの表（`tools/gen_panel_stack.py` が作る）。画面の様子のそれぞれで、できる操作を 1 回はかける道順で、`steps` の `op` を順にかけ、そのたびに `front` と比べる。両 OS のレンダラのテストが読む。
- `samples/spoken/`: 部品ごとに、読み上げの名前・役割・印と、使えないときに押せない・打てない・イベントが走らないことの表（両 OS のレンダラのテストが読む）。能力表の部品は、どれかの行に必ず出し、`disabled` を持つ部品は `unusable` のある行にも出す
  - `reads`: 読み上げる要素を、出る順に。`name`・`role`（Android の役割の名前。iOS のテストが iOS の読み方に写す）・`header`・`selected`・`disabled`・`on`・`value`・`actions`。`some: true` の行は、書いた要素が出ていることだけを見る。`outside: true` は、部品が使えなくても使えるままのまわりの要素
  - `use`: 使えるときに触る順（`tap`・`longPress`・`increment`（何番目のつまみか）・`type`）と、走るはずのイベント `fires`。`opened` は 1 つ目で開いた一覧の読み方
  - `unusable`: 使えなくするやり方。`disabled`・`bind`（`bind` を外す）・`range`（`max` を `min` にする）・`held`（一覧を開いた・欄を選んだところで使えなくする）。どれも、同じ触り方で何も起きないこと（`bind` を外すと placeholder が出る部品は、触る名前を `unbound` に書く）
  - `ios`: iOS だけの違い（行の `use`・`fires`・`some` と `why`、要素の `skip` は理由。`anyWords` は、OS が端末の言語の言葉を足すので名前と値を比べない）
- `samples/render/`: 乱数の画面を描いて見つけた、アプリが落ちる画面を縮めたもの。両 OS のレンダラのテスト（`SduiRenderScreensTest`・`RenderScreensTests`）が描き、`taps` のボタンを順に押しても落ちないことを確かめる。`issue` は直した Issue の番号
- `samples/datascope/`: ノードに書いた `data` の見える範囲のテスト表（内側が優先・名前から引く持ち主と置き場所）
- `samples/reload-on/`: `reloadOn` が、1 つのアクション列の中の途中の値を数えないことのテスト表（続けて書いた値と、その後に始まる取得）
- `samples/network-walks/`: 通信の途中で押す・戻る・出直す・返事が前後する・切れるを組み合わせた道順（1 枚の画面と、操作の列）。両実装のコアのテスト（`NetworkWalkTest`・`NetworkWalkTests`）が描かずにたどり、二重の送信・消えない読み込み中・押せないままのボタンが無いかを見る
- `samples/inputs/`: 入力系コンポーネントの値の読み方（表示する文字列・オンか）と、入力の受け付け（`maxLength`）・打たれた入力の扱い（`accept`: 変換中かで表示を戻すか）・pager の今のページ（`page`・`settle`）のテスト表。`slider.json` はスライダーの値の位置・動かしたときに書く値・`onChange` を実行するか
- `samples/events/`: 連打の扱い（`concurrency`・`debounceMs`）のテスト表（イベントの列と、各イベントで出る指示）
- `samples/lists/`: 一覧の末尾に近づいたとき（`onEndReached`）に実行するかの判定（`SduiEndReachedGate`）と、`endThreshold` の読み方のテスト表
- `samples/components/`: コンポーネントの `props`（スタイル以外）の解釈のテスト表（`type`・評価済みの `props` と、解釈した結果・報告。`list` / `grid` の項目とキーも）
- `samples/async/`: `async` ノードが描くスロットのテスト表（`data.<source>` の値と、`content` / `loading` / `error`）
- `samples/state/`: `state` の保存と復元のテスト表（保存する文字列・戻す値・報告）
- `samples/style/`: `props` に書くスタイル（余白・大きさ・色・枠線・文字）の解釈のテスト表（評価済みの `props` と、解釈した結果・報告）
- `samples/json/`: JSON そのもののパースのテスト表（`ok` は値が一致、`error` は失敗）
- `samples/parse/`: パースのテスト表（入力と、`outline()` の行・issue の集合、またはパースの失敗）
- `samples/theme/`: テーマの JSON（`{colors, spaces, radii, typography, styles, defaults}`）の読み方と、名前付きのスタイル（`defaults`・`props.style`）を `props` に重ねた結果のテスト表
- `samples/compat/v1/`: 配信済みの JSON と、そのときの `outline()`（`outlines.expect`）の凍結（仕様 17 節）。消さず、書き換えない（`SHA256SUMS` と `tools/check_samples.py` の `FROZEN` で確かめる）。両実装のテストが「報告なしで読め、`outline()` が変わらない」ことを確かめる
- `samples/paths/`: パスの分け方のテスト表（`path` と `segments`。読めないものは `null`）
- `types/sdui.d.ts`: サーバで画面の JSON を組み立てるための TypeScript の型。`python3 schema/tools/gen_types.py` がスキーマから作る（手で書き換えない）。`--check` で最新か・見本と表の入力が型に合うかを `tsc` で確かめる（型がスキーマより厳しくて断る行は `STRICTER` に理由を書いて除く）。アプリのカスタムコンポーネント・アクションは `declare module` で `SduiAppNodes` / `SduiAppActions` に足す
- `tools/`: 機械的に作るテスト表（上限の境界・Unicode・アクション・データソースなど）の生成スクリプト。`python3 schema/tools/gen_limits.py schema/samples/expressions/limits.json` のように使う。表に直に足した行は、作り直しても残す（`table_rows.py` の `write_table`）。`components/basic.json`・`inputs.json`・`collections.json`・`style.json` のように台本の無い表は、直に書く

`python3 schema/tools/check_samples.py`（`pip install jsonschema` が要る）は、見本とテスト表の入力をスキーマにかけ、スキーマと両実装の読み方がずれていないかを確かめます。報告の無い入力はスキーマに通り、形の誤り（`invalidNode`・`invalidAction` など）や `invalidProp` を報告する入力はスキーマに通らないこと。報告は場所ごとに突き合わせます。実行時の値で決まる報告（テーマに無いトークン・`items` の中身で決まるキー）だけは、スクリプトの `RUNTIME_ONLY` に理由を書いて除きます（スキーマはその場所を断らないこと）。新しい表は、スクリプトで読むか `SKIPPED` に理由を書きます。

表に行を足すと、Swift (`swift/Tests/SduiNativeCoreTests`) と Kotlin (`kotlin/sdui-json-native-core/src/test`) の両方のテストで自動的に対象になります。期待値は仕様から決め、どちらかの実装の出力を貼り付けないでください。
