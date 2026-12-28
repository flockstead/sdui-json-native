import assert from "node:assert/strict";
import { test } from "node:test";
import { codeNotes, codeTrouble } from "../src/code-value.ts";
import type { Json } from "../src/json.ts";
import { placedNode } from "../src/tree.ts";

const fixOf = (type: string, value: Json, more = {}) => codeTrouble({ type, props: { value, ...more } })?.fix;

test("バーコードにできない番号を知らせ、全角は半角に直せる", () => {
  assert.equal(fixOf("barcode", "１２３ー４５"), "123-45");
  assert.equal(fixOf("barcode", "ＡＢ−０１"), "AB-01");
  for (const value of ["会員１２３", "❤️", "か\u3099", "1".repeat(81), "", " "]) assert.equal(fixOf("barcode", value), null, value);
  for (const value of ["1".repeat(80), "SDUI-0042", 4901234567894, "${state.member}"]) assert.equal(fixOf("barcode", value), undefined);
});

test("QR コードは、空・長すぎ・頭の無い URL を知らせる", () => {
  assert.equal(fixOf("qrCode", "example.com/sale"), "https://example.com/sale");
  assert.equal(fixOf("qrCode", ""), null);
  assert.equal(fixOf("qrCode", "a".repeat(2331)), undefined);
  assert.equal(fixOf("qrCode", "a".repeat(2332)), null);
  assert.equal(fixOf("qrCode", "あ".repeat(425), { errorCorrection: "high" }), null);
  assert.equal(fixOf("qrCode", "あ".repeat(424), { errorCorrection: "high" }), undefined);
  for (const value of ["https://example.com", "会員番号 0042", "0042", "${item.url}"]) assert.equal(fixOf("qrCode", value), undefined, value);
});

test("画面の中の場所を付けて知らせる。置いたままの見本では知らせない", () => {
  const body = { type: "column", children: [placedNode("barcode"), placedNode("qrCode"), { type: "column", children: [{ type: "barcode", props: { value: "会員" } }] }] };
  assert.deepEqual(codeNotes([{ name: "a", draft: { version: 1, body } }], () => "会員証").map(({ at, text }) => [at, text.slice(0, 12)]), [["/body/children/2/children/0", "画面「会員証」のバーコー"]]);
});
