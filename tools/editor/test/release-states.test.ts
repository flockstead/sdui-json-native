// 公開の前の検査の 3（src/release-states.ts）。読み込み中・失敗・空のときの表示の書き忘れを見つける。
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Json } from "../src/json.ts";
import { checkRelease } from "../src/release-check.ts";
import { checkStates } from "../src/release-states.ts";

const found = (doc: unknown) => checkStates(doc as Json).map((i) => `${i.kind} ${i.path}`);
const source = { request: { endpoint: "items" } };

test("データソースを読むのに async も status・error を読む表示も無ければ知らせる", () => {
  assert.deepEqual(found({ data: { items: source }, body: { type: "text", props: { text: "${data.items.value.title}" } } }), ["loading /data/items"]);
  // async で包めば通す。
  assert.deepEqual(
    found({ data: { items: source }, body: { type: "async", source: "items", content: { type: "text", props: { text: "${data.items.value.title}" } } } }),
    [],
  );
  // status・error を読む表示があれば通す（visible で自分で出し分ける画面）。
  for (const read of ["${data.items.status == 'loading'}", "${data.items.error != null}"]) {
    assert.deepEqual(
      found({
        data: { items: source },
        body: { type: "column", children: [{ type: "progress", visible: read }, { type: "text", props: { text: "${data.items.value.title}" } }] },
      }),
      [],
    );
  }
  // 出し分けだけで読むもの（店の設定で出すバナーを、ほかの画面から貼ったとき）は言わない。
  const banner = { type: "text", visible: "${data.items.value.sale == true}", props: { text: "セール中 🎁" } };
  assert.deepEqual(found({ data: { items: source }, body: { type: "column", children: [banner] } }), []);
  assert.deepEqual(found({ data: { items: source }, body: { type: "column", children: [banner, { type: "text", props: { text: "${data.items.value.title}" } }] } }), ["loading /data/items"]);
  // 読まないデータソース（先に取るだけ）は見ない。ノードに書いたデータソースはその場所で知らせる。
  assert.deepEqual(found({ data: { items: source }, body: { type: "column" } }), []);
  assert.deepEqual(
    found({ body: { type: "column", children: [{ type: "text", data: { item: source }, props: { text: "${data.item.value}" } }] } }),
    ["loading /body/children/0/data/item"],
  );
});

test("画面の主な並び（自分でスクロールする縦の list・grid）の items がデータソースを読むのに empty が無ければ知らせる", () => {
  const list = (props: object, extra: object = {}) => ({ type: "list", props: { items: "${data.items.value}", ...props }, template: { type: "text" }, ...extra });
  const wrap = (body: unknown) => ({ data: { items: source }, body: { type: "async", source: "items", content: body } });
  assert.deepEqual(found(wrap(list({}))), ["empty /body/content"]);
  assert.deepEqual(found(wrap({ ...list({}), type: "grid" })), ["empty /body/content"]);
  assert.deepEqual(found(wrap(list({}, { empty: { type: "text", props: { text: "まだありません" } } }))), []);
  // 横の帯・縦の scroll の中の区切りの並び・state を読む並びは見ない。
  assert.deepEqual(found(wrap(list({ axis: "horizontal" }))), []);
  assert.deepEqual(found(wrap({ type: "scroll", child: { type: "column", children: [list({})] } })), []);
  assert.deepEqual(found(wrap({ type: "list", props: { items: "${data.items.value}" }, template: list({}), empty: { type: "text" } })), []);
  assert.deepEqual(found({ state: { rows: [] }, body: list({ items: "${state.rows}" }) }), []);
});

test("checkRelease も同じ報告を画面の名前付きで出す", () => {
  const issues = checkRelease([{ name: "home", document: { data: { items: source }, body: { type: "text", props: { text: "${data.items.value}" } } } as Json }]);
  assert.deepEqual(
    issues.map((i) => `${i.kind} ${i.screen} ${i.path}`),
    ["loading home /data/items"],
  );
});

test("式に付けた名前（let）を通して読むデータソースも、empty と status の書き忘れを見る", () => {
  const list = (items: string, extra: object = {}) => ({ type: "list", props: { items }, template: { type: "text" }, ...extra });
  const page = (names: object, ...children: unknown[]) => ({ data: { items: source }, body: { type: "column", let: names, children } });
  const shown = { type: "async", source: "items", content: { type: "text" } };
  assert.deepEqual(found(page({ rows: "${data.items.value}" }, shown, list("${let.rows.items}"))), ["empty /body/children/1"]);
  assert.deepEqual(found(page({ v: "${data.items.value}" }, shown, list("${let.v}", { empty: { type: "text" } }))), []);
  // 外側の名前を読む名前・自分に付けた名前も開く。データソースを読まない名前は見ない。
  assert.deepEqual(found(page({ v: "${data.items.value}" }, shown, { ...list("${let.w}"), let: { w: "${let.v.rows}" } })), ["empty /body/children/1"]);
  assert.deepEqual(found(page({ v: "${state.rows}" }, shown, list("${let.v}"))), []);
  // データソースそのものに付けた名前の status・error を読む表示は、出し分けとみなす。値に付けた名前の status は別の物。
  const text = (value: string) => ({ type: "text", props: { text: value } });
  assert.deepEqual(found(page({ feed: "${data.items}" }, text("${let.feed.status}"))), []);
  assert.deepEqual(found(page({ v: "${data.items.value}" }, text("${let.v.status}"))), ["loading /data/items"]);
});

test("コンポーネントの中の一覧は、使う所がどれもスクロールの中なら empty を求めない", () => {
  const list = { type: "grid", props: { items: "${data.items.value}" }, template: { type: "text" } };
  const page = (body: unknown, more = {}) => ({ data: { items: source }, components: { rank: { body: { type: "async", source: "items", content: list } }, ...more }, body });
  const use = { type: "@component/rank" };
  assert.deepEqual(found(page({ type: "scroll", children: [use] })), []);
  assert.deepEqual(found(page({ type: "column", children: [use] })), ["empty /components/rank/body/content"]);
  assert.deepEqual(found(page({ type: "column", children: [use, { type: "scroll", children: [use] }] })), ["empty /components/rank/body/content"]);
  assert.deepEqual(found(page({ type: "scroll", props: { axis: "horizontal" }, children: [use] })), ["empty /components/rank/body/content"]);
  // コンポーネントの中のコンポーネントと、自分を呼ぶ壊れた定義。
  const outer = { outer: { body: { type: "scroll", children: [use] } } };
  assert.deepEqual(found(page({ type: "@component/outer" }, outer)), []);
  assert.deepEqual(found(page({ type: "@component/loop" }, { loop: { body: { type: "scroll", children: [{ type: "@component/loop" }, use] } } })), []);
});
