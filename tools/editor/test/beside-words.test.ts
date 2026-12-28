import assert from "node:assert/strict";
import { test } from "node:test";
import type { Json, JsonObject } from "../src/json.ts";
import { addTarget, besideWords } from "../src/placing.ts";
import { placedNode } from "../src/tree.ts";
import { at } from "./node-paths.ts";

const text = (words: string): JsonObject => ({ type: "text", props: { text: words } });
const row = (...children: Json[]): JsonObject => ({ type: "row", children });
const library: JsonObject = { shelf: { body: { type: "column", children: [{ type: "list", props: { axis: "horizontal" } }] } }, chip: { body: text("札") } };
/** 見出しの行の文字を選んで [type] を足すときの置き場所。 */
const put = (line: JsonObject, type: string, path = at(0, 0)) => {
  const root = { type: "column", children: [line, text("本文")] };
  return besideWords(root, addTarget(root, path), type, library);
};

test("文字の行の中を選んでいても、棚・一覧・地図は行の後ろに置く", () => {
  const heading = placedNode("template:sectionHeader") as JsonObject;
  for (const type of ["@component/shelf", "list", "map", "table", "template:steps"]) assert.deepEqual(put(heading, type), { parent: [], slot: "children", index: 1 }, type);
  assert.deepEqual(put(placedNode("template:settingRow") as JsonObject, "table", at(0)), { parent: [], slot: "children", index: 1 });
  assert.deepEqual(put(heading, "map", at(0)), { parent: [], slot: "children", index: 1 });
});

test("手順・一覧の行を選んで足したテンプレ・一覧は、行の中で潰れないように後ろに置く", () => {
  const steps = placedNode("template:steps") as JsonObject;
  const step = (steps.children as JsonObject[])[0] as JsonObject;
  for (const type of ["template:steps", "template:listRow", "map", "chart"]) assert.deepEqual(put(step, type, at(0)), { parent: [], slot: "children", index: 1 }, type);
  // 写真のとなりでも、テンプレのまとまりは後ろ。カードと、中の無い行には今までどおり。
  const photo = row({ type: "image", props: {} }, { type: "image", props: {} });
  assert.deepEqual(put(photo, "template:steps", at(0)), { parent: [], slot: "children", index: 1 });
  assert.deepEqual(put(photo, "template:card", at(0))?.parent, at(0));
  assert.deepEqual(put(row(), "template:steps", at(0))?.parent, at(0));
});

test("行に並ぶものと、並べるために作った枠には、今までどおり中に置く", () => {
  const heading = row(text("新着"), text("人気"));
  for (const type of ["icon", "text", "@component/chip"]) assert.deepEqual(put(heading, type), { parent: at(0), slot: "children", index: 1 }, type);
  // カードは文字の行に入れると潰れるので、行の後ろ。
  assert.deepEqual(put(heading, "template:card"), { parent: [], slot: "children", index: 1 });
  assert.deepEqual(put(row(), "@component/shelf", at(0))?.parent, at(0));
  assert.deepEqual(put(row({ type: "image", props: {} }, text("a")), "map")?.parent, at(0));
});

test("高さを決める部品の無い行に、縦の一覧・スクロールは入れない（高さが 0 になって見えない）", () => {
  const list: JsonObject = { type: "list", props: { items: [] } };
  for (const type of ["list", "grid", "scroll"]) {
    assert.deepEqual(put(row(), type, at(0)), { parent: [], slot: "children", index: 1 }, type);
    assert.deepEqual(put(row(list), type, at(0)), { parent: [], slot: "children", index: 1 }, type);
  }
  // 写真のとなり・高さを決めた行には、今までどおり入れる。
  assert.deepEqual(put(row({ type: "image", props: { height: 80 } }), "list", at(0))?.parent, at(0));
  assert.deepEqual(put({ ...row(), props: { height: 200 } }, "list", at(0))?.parent, at(0));
});

test("横に動くスクロールの行に入れられない一覧は、スクロールの後ろに置く（横に動く列の中に並べない）", () => {
  const strip: JsonObject = { type: "scroll", props: { axis: "horizontal" }, children: [row()] };
  for (const type of ["list", "grid", "scroll"]) assert.deepEqual(put(strip, type, at(0)), { parent: [], slot: "children", index: 1 }, type);
  assert.deepEqual(put(strip, "image", at(0))?.parent, at(0, 0));
});

test("質問・手順・カウントダウンのまとまりを選び直して足したものは、中でなく後ろに置く", () => {
  for (const id of ["faq", "steps", "countdown"]) {
    const root = { type: "column", children: [placedNode(`template:${id}`), text("本文")] };
    for (const type of ["image", "button", "text", "template:card"]) assert.deepEqual(addTarget(root, at(0), null, type), { parent: [], slot: "children", index: 1 }, `${id} ${type}`);
  }
  // 質問・手順の 1 組を選んでいても、まとまりの中に割り込ませない。複製した 1 組でも同じ。
  for (const id of ["faq", "steps"]) {
    const root = { type: "column", children: [placedNode(`template:${id}`), text("本文")] };
    for (const fresh of [null, `template:${id}`]) assert.deepEqual(addTarget(root, at(0, 1), fresh, "template:couponCode"), { parent: [], slot: "children", index: 1 }, id);
  }
  // 手順の説明の枠・質問の見出しの文字など、もっと奥を選んでいても、横いっぱいのものは後ろ。文字は説明の続きに入れる。
  for (const [id, path] of [["steps", at(0, 1, 1)], ["steps", at(0, 1, 1, 0)], ["faq", at(0, 0, 0, 0)]] as const) {
    const root = { type: "column", children: [placedNode(`template:${id}`), text("本文")] };
    for (const type of ["template:faq", "table"]) assert.deepEqual(addTarget(root, path, null, type), { parent: [], slot: "children", index: 1 }, `${id} ${type}`);
  }
  assert.deepEqual(addTarget({ type: "column", children: [placedNode("template:steps")] }, at(0, 1, 1), null, "text")?.parent, at(0, 1, 1));
  // 自分で作った枠・カードには、今までどおり中に入れる。
  for (const box of [{ type: "column", children: [text("a"), text("b")] } as JsonObject, placedNode("template:couponCode")]) assert.deepEqual(addTarget({ type: "column", children: [box] }, at(0), null, "image")?.parent, at(0));
});
