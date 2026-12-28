// テンプレから置いたまとまりの呼び名（src/part-names.ts）。
import assert from "node:assert/strict";
import { test } from "node:test";
import type { JsonObject } from "../src/json.ts";
import { templateInfo, templateTypeOf } from "../src/part-names.ts";
import { TEMPLATES } from "../src/templates.ts";
import { newNode, placedNode } from "../src/tree.ts";

const text = (value: string, more: JsonObject = {}): JsonObject => ({ type: "text", props: { text: value }, ...more });

test("テンプレから置いたまとまりは、部品の一覧で選んだ名前で呼ぶ", () => {
  const names = TEMPLATES.map((template) => templateInfo(template.node)?.label ?? null);
  // 下の大きなボタンは、余白のための箱と同じ組み方なので名前を出さない。
  assert.deepEqual(names, TEMPLATES.map((template) => (template.id === "bottomButton" ? null : template.label)));
});

test("置くときに中身の形が変わるもの（タブ）も、置いた後・中身を足した後に同じ名前で呼ぶ", () => {
  for (const template of TEMPLATES) if (template.id !== "bottomButton") assert.equal(templateInfo(placedNode(`template:${template.id}`))?.label, template.label, template.id);
  const tabs = placedNode("template:segmentTabs");
  const [, pane] = tabs.children as JsonObject[];
  (pane?.children as JsonObject[]).push({ type: "image", props: {} }, text("説明"));
  assert.equal(templateInfo(tabs)?.label, "画面の中のタブ");
});

test("質問や手順を増やしても呼び名は変わらず、中の 1 つ分にも名前がある", () => {
  for (const [id, piece] of [["faq", "質問と答え"], ["steps", "手順"]] as const) {
    const node = structuredClone(TEMPLATES.find((template) => template.id === id)?.node) as JsonObject;
    const children = node.children as JsonObject[];
    children.push(structuredClone(children[0] as JsonObject));
    assert.equal(templateInfo(node)?.label, TEMPLATES.find((template) => template.id === id)?.label);
    assert.equal(templateInfo(children[0] as JsonObject)?.label, piece);
  }
});

test("テンプレから置いたまとまりの、部品の一覧での type が分かる", () => {
  for (const { id } of TEMPLATES) if (id !== "bottomButton") assert.equal(templateTypeOf(placedNode(`template:${id}`)), `template:${id}`);
  for (const id of ["faq", "steps"]) assert.equal(templateTypeOf((placedNode(`template:${id}`).children as JsonObject[])[0] as JsonObject), `template:${id}`);
  for (const node of [null, text("a"), { type: "column", children: [text("a")] }]) assert.equal(templateTypeOf(node), null);
});

test("人が作った、似た組み方の枠はテンプレの名前で呼ばない", () => {
  const button: JsonObject = { type: "button", props: { title: "見る" }, onTap: [{ type: "navigate", route: "a" }] };
  assert.equal(templateInfo({ type: "column", children: [text("見出し"), text("説明"), button] }), null);
  assert.equal(templateInfo({ type: "row", children: [text("合計"), { type: "spacer" }, text("¥1,000")] }), null);
  assert.equal(templateInfo({ type: "column", children: [text("a", { visible: "${state.a}" }), text("b", { visible: "${state.b}" })] }), null);
  assert.equal(templateInfo({ type: "column", children: [{ type: "image" }, text("a"), text("b")] }), null);
  assert.equal(templateInfo({ type: "column", children: [button] }), null);
  for (const type of ["column", "row", "stack", "text"]) assert.equal(templateInfo(newNode(type) as JsonObject), null, type);
});

test("写真の横に文字のある行は、写真が丸いときだけ「プロフィールの頭」と呼ぶ（商品の行をそう呼ばない）", () => {
  const row = (props: JsonObject): JsonObject => ({ type: "row", children: [{ type: "image", props }, { type: "column", children: [text("冬のコート🧥"), text("¥2,180")] }] });
  assert.equal(templateInfo(row({ width: 48, height: 48, cornerRadius: 24 }))?.label, "プロフィールの頭");
  assert.equal(templateInfo(row({ width: 48, height: 48, cornerRadius: 999 }))?.label, "プロフィールの頭");
  const square: JsonObject[] = [{ width: 48, height: 48, cornerRadius: 23 }, { width: 48, height: 48, cornerRadius: 6 }, { width: "fill" }, {}];
  for (const props of square) assert.equal(templateInfo(row(props)), null);
});

test("カードは、中に部品を足しても「カード」と呼ぶ", () => {
  const props = { border: { width: 1, color: "#DDDDDD" }, cornerRadius: 12 };
  const card = (children: JsonObject[]): JsonObject => ({ type: "column", props, children });
  assert.equal(templateInfo(card([{ type: "image" }, text("a"), text("b"), { type: "button", props: { title: "見る" } }]))?.label, "カード");
  assert.equal(templateInfo(card([text("a")]))?.label, "カード");
  assert.equal(templateInfo(card([])), null);
});
