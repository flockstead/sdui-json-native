import { test } from "node:test";
import assert from "node:assert/strict";

import type { Json } from "../src/json.ts";
import { checkRowValues } from "../src/release-row-values.ts";

const send = (body: unknown) => [{ type: "request", request: { path: "/cart", body } }];
const screen = (onChange: unknown, props: object = {}, items = "${state.cart.rows}") => ({
  version: 1,
  body: { type: "list", props: { items, key: "id" }, template: { type: "row", children: [{ type: "textField", props: { bind: "cart.rows.${index}.qty", ...props }, onChange }] } },
});
const found = (document: unknown) => checkRowValues(document as Json).map(({ path }) => path);
const AT = ["/body/template/children/0/onChange"];

test("行の入力の onChange が、変えた欄を item から読んでいれば見つける", () => {
  const document = screen(send({ id: "${item.id}", qty: "${item.qty}" }));
  assert.deepEqual(found(document), AT);
  assert.match(checkRowValues(document as unknown as Json)[0]?.message ?? "", /state\.cart\.rows\[index\]\.qty で読む/);
  assert.deepEqual(found(screen({ do: [{ type: "if", condition: "${item.qty == ''}", then: send(null) }], debounceMs: 300 })), AT);
  assert.deepEqual(found(screen(send("${item['qty']}"))), AT);
  const shops = { type: "column", props: { items: "${state.shops}" }, template: screen(send("${item.qty}")).body };
  assert.deepEqual(found({ version: 1, body: shops }), ["/body/template/template/children/0/onChange"]);
  assert.deepEqual(found({ components: { cart: { body: screen(send("${item.qty}")).body } } }), ["/components/cart/body/template/children/0/onChange"]);
});

test("書いた後の値を読む・ほかの欄だけを読む・文字として見せるものは見ない", () => {
  assert.deepEqual(found(screen(send({ id: "${item.id}", qty: "${state.cart.rows[index].qty}" }))), []);
  assert.deepEqual(found(screen(send({ add: "${toNumber(state.cart.rows[index].qty) - toNumber(item.qty)}" }))), []);
  assert.deepEqual(found(screen(send({ a: "${item.qtyLimit}", b: "${state.item.qty}", c: "item.qty" }))), []);
  assert.deepEqual(found(screen(send({ now: "${let.row.qty}", before: "${item.qty}" }))), []);
  assert.deepEqual(found(screen(send({ a: "$${item.qty}", b: "${'item.qty'}" }))), []);
  assert.deepEqual(found(screen(undefined)), []);
  // 送れなかったら元の値に戻す。
  const back = [{ type: "setState", path: "cart.rows.${index}.qty", value: "${item.qty}" }];
  assert.deepEqual(found(screen([{ type: "request", request: { path: "/toggle", body: "${item.id}" }, onFailure: back }])), []);
});

test("行の並びと違う所へ書く入力・items が state の並びそのものでないものは見ない", () => {
  assert.deepEqual(found(screen(send("${item.qty}"), { bind: "draft.${index}.qty" })), []);
  assert.deepEqual(found(screen(send("${item.qty}"), {}, "${data.cart.rows}")), []);
  assert.deepEqual(found(screen(send("${item.qty}"), {}, "${filter(state.cart.rows, 'on', true)}")), []);
  const inner = { type: "column", props: { items: "${item.options}" }, template: screen(send("${item.qty}")).body.template };
  assert.deepEqual(found({ version: 1, body: { type: "list", props: { items: "${state.cart.rows}" }, template: inner } }), []);
});
