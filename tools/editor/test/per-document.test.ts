import assert from "node:assert/strict";
import { test } from "node:test";
import { distinctScreenLabel } from "../src/component-labels.ts";
import { setText } from "../src/embed.ts";
import { jsonText, perDocument, type Json } from "../src/json.ts";

test("同じオブジェクトなら 1 度だけ作り、写しは作り直す", () => {
  let count = 0;
  const size = perDocument((document) => ((count += 1), JSON.stringify(document).length));
  const page: Json = { a: 1 };
  assert.deepEqual([size(page), size(page), count], [7, 7, 1]);
  assert.deepEqual([size({ ...page, b: 2 }), count], [13, 2]);
  assert.deepEqual([size(null), size("あ"), count], [4, 3, 4]);
});

test("親へ送る組の文字列は、まとめて JSON にしたものと同じ", () => {
  // 数字の名前は先に並ぶ。`__proto__` の名前・文字の印・空の組も同じにする。
  const screens = JSON.parse('{"home":{"version":1,"text":"❤️\\"\\n"},"2":null,"__proto__":{"a":[1,null]}}') as Record<string, Json>;
  for (const set of [screens, {}]) for (const app of [null, { name: "shop", app: { tabs: [] } }]) for (const theme of [null, { colors: { ink: "#000" } }]) assert.equal(setText(set, app as never, theme), JSON.stringify({ screens: set, app, theme }));
  assert.equal(jsonText({ a: "か\u3099" }), '{"a":"か\u3099"}');
});

test("呼び名の重なりは、画面を直した新しい表では数え直す", () => {
  const page = (title: string): Json => ({ navigation: { title }, body: { type: "column" } });
  const before = new Map([["a", page("特集")], ["b", page("特集")], ["c", page("c")]]);
  assert.deepEqual(["a", "b", "c", "x"].map((name) => distinctScreenLabel(name, before)), ["特集（a）", "特集（b）", "c", "x"]);
  assert.equal(distinctScreenLabel("a", new Map(before).set("b", page("別"))), "特集");
});
