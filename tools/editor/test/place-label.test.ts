import assert from "node:assert/strict";
import { test } from "node:test";
import { placeLabel, placePath } from "../src/place-label.ts";
import type { Json } from "../src/json.ts";

const doc: Json = {
  body: {
    type: "column",
    children: [
      { type: "button", props: { title: "カートに入れる" }, onTap: [] },
      { type: "text", props: { text: "とても長い説明の文がここに入っていて切れる❤️です" } },
      { type: "@component/banner", args: {} },
      { type: "image", props: { url: "https://example.com/a.png" } },
    ],
  },
};

test("JSON の場所を、いちばん深い部品の呼び名にする", () => {
  assert.equal(placeLabel(doc, "/body/children/0/props/title"), "ボタン「カートに入れる」");
  assert.equal(placeLabel(doc, "/body/children/0/onTap"), "ボタン「カートに入れる」");
  assert.equal(placeLabel(doc, "/body/children/1"), "テキスト「とても長い説明の文がここに入って…」");
  assert.equal(placeLabel(doc, "/body/children/2/args"), "◆ バナー");
  assert.equal(placeLabel({ body: { type: "@component/productShelf", args: { title: "新着" } } }, "/body/args/title"), "◆ 商品の棚「新着」");
  assert.equal(placeLabel(doc, "/body/children/3/props/url"), "画像");
  assert.equal(placeLabel(doc, "/body"), "縦に並べる「カートに入れる」");
});

test("部品に届かない場所は画面、読めない場所は null", () => {
  assert.equal(placeLabel(doc, ""), "画面");
  assert.equal(placeLabel(doc, "/state/count"), "画面");
  assert.equal(placeLabel(doc, "/body/children/9"), "縦に並べる「カートに入れる」");
  assert.equal(placeLabel(doc, "body"), null);
});

test("タップしたときの動き（navigate など）は部品に数えない", () => {
  const screen: Json = { body: { type: "column", children: [{ type: "button", props: { title: "冬の特集へ" }, onTap: [{ type: "navigate", route: "winter" }] }] } };
  assert.equal(placeLabel(screen, "/body/children/0/onTap/0"), "ボタン「冬の特集へ」");
});

test("placePath は placeLabel と同じ部品の木の道筋を返す", () => {
  const screen: Json = {
    body: {
      type: "column",
      children: [
        { type: "list", props: { items: "${data.x}" }, template: { type: "button", props: { title: "買う" }, onTap: [{ type: "navigate", route: "a" }] } },
      ],
    },
  };
  assert.deepEqual(placePath(screen, "/body/children/0/template/onTap/0/route"), [{ slot: "children", index: 0 }, { slot: "template" }]);
  assert.deepEqual(placePath(screen, "/body/children/0/props/items"), [{ slot: "children", index: 0 }]);
  assert.equal(placePath(screen, "/body"), null);
  assert.equal(placePath(screen, "/state/x"), null);
  assert.equal(placePath(screen, "no-slash"), null);
});

test("まとまりは、中のはじめの文字で見分ける", () => {
  const document: Json = { version: 1, body: { type: "column", children: [{ type: "row", onTap: [], children: [{ type: "text", props: { text: "冬のセール" } }] }, { type: "column", children: [] }] } };
  assert.equal(placeLabel(document, "/body/children/0/onTap"), "横に並べる「冬のセール」");
  assert.equal(placeLabel(document, "/body/children/1"), "縦に並べる");
});

test("余白だけの箱は中の部品の名前で、グラフの項目のキーは出さず、画像は説明の文を添える", () => {
  const box = (child: Json): Json => ({ type: "column", props: { padding: { horizontal: 16, vertical: 8 } }, children: [child] });
  const at = (part: Json) => placeLabel({ body: { type: "column", children: [part] } }, "/body/children/0");
  assert.equal(at(box({ type: "textField", props: { bind: "a", placeholder: "お名前❤️" } })), "入力欄「お名前❤️」");
  assert.equal(at(box({ type: "slider", props: { bind: "a" } })), "スライダー");
  assert.equal(at({ type: "column", props: { spacing: 8 }, children: [{ type: "slider", props: { bind: "a" } }] }), "縦に並べる");
  assert.equal(at({ type: "chart", props: { label: "label", alt: "" } }), "グラフ");
  assert.equal(at({ type: "image", props: { url: "https://example.net/a.jpg", alt: "冬のコート" } }), "画像「冬のコート」");
});
