import assert from "node:assert/strict";
import { test } from "node:test";
import { codeGroundNotes, codeLacksGround, withCodeGround } from "../src/code-ground.ts";
import type { Json, JsonObject } from "../src/json.ts";
import { placedNode } from "../src/tree.ts";

const code = (props: JsonObject = {}): JsonObject => ({ type: "qrCode", props: { value: "0042", ...props } });
const notes = (body: Json, more: JsonObject = {}, light = false) => codeGroundNotes([{ name: "a", draft: { version: 1, ...more, body } }], () => "会員証", light).map(({ at }) => at);
const column = (props: JsonObject, ...children: Json[]): JsonObject => ({ type: "column", props, children });

test("後ろに白い色の無いコードを知らせる。置いたばかりのものは白い地と余白を持つ", () => {
  assert.deepEqual(notes(column({}, code(), column({}, { type: "barcode", props: { value: "0042" } }))), ["/body/children/0", "/body/children/1/children/0"]);
  assert.deepEqual(notes(column({}, placedNode("qrCode"), placedNode("barcode"))), []);
  assert.equal(codeLacksGround(column({}, code()), [{ slot: "children", index: 0 }]), true);
  assert.equal(codeLacksGround(column({ background: "#FFFFFF" }, code()), [{ slot: "children", index: 0 }]), false);
});

test("地が分からない・要らないものは知らせない", () => {
  for (const props of [{ background: "#EEEEEE" }, { style: "card" }, { material: "thin" }] as JsonObject[]) assert.deepEqual(notes(column(props, code())), []);
  assert.deepEqual(notes({ type: "stack", children: [{ type: "image" }, code()] }), []);
  // 明るい色・式・名前の色の模様。
  for (const color of ["#FFFFFF", "@color/ink", "${state.ink}"]) assert.deepEqual(notes(column({}, code({ color }))), [], color);
  assert.deepEqual(notes(column({}, code({ color: "#112233" }))).length, 1);
  // いつもライトのアプリ・画面。ライトのアプリの中でも、画面をダークに決めていれば知らせる。
  assert.deepEqual(notes(column({}, code()), {}, true), []);
  assert.deepEqual(notes(column({}, code()), { navigation: { appearance: "light" } }), []);
  assert.deepEqual(notes(column({}, code()), { navigation: { appearance: "dark" } }, true), ["/body/children/0"]);
  assert.deepEqual(notes(column({}, { ...code(), visible: false })), []);
});

test("直すと白い地になり、書いてある余白は残す", () => {
  assert.deepEqual(withCodeGround({ value: "1" }), { value: "1", background: "#FFFFFF", padding: 16 });
  assert.deepEqual(withCodeGround({ value: "1", padding: 24 }).padding, 24);
});
