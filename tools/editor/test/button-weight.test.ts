import assert from "node:assert/strict";
import { test } from "node:test";
import { withKeptWeight } from "../src/button-weight.ts";
import type { JsonObject } from "../src/json.ts";
import { withManyLook } from "../src/many-look.ts";
import { withButtonDefaults } from "../src/preview-style.ts";

const plain: JsonObject = { title: "買う" };

test("標準のボタンに色・枠線を付けても、文字の太さは変わらない", () => {
  for (const look of [{ background: "#FF0000" }, { background: { linear: { colors: ["#FF0000", "#0000FF"] } } }, { border: { width: 1, color: "#000000" } }] as JsonObject[]) {
    const next = withKeptWeight("button", plain, { ...plain, ...look });
    assert.equal(withButtonDefaults(next, "ios").fontWeight, withButtonDefaults(plain, "ios").fontWeight);
  }
});

test("太さ・文字のスタイルを決めてあるもの、もう色を付けてあるもの、ほかの部品には書き足さない", () => {
  const colored = { background: "#FF0000" };
  for (const own of [{ fontWeight: "regular" }, { typography: "@typography/body" }, { style: "@style/primary" }, { background: "#00FF00" }] as JsonObject[]) {
    const after = { ...plain, ...own, ...colored };
    assert.equal(withKeptWeight("button", { ...plain, ...own }, after), after);
  }
  const text = { text: "a", ...colored };
  assert.equal(withKeptWeight("text", { text: "a" }, text), text);
  const size = { ...plain, width: "fill" };
  assert.equal(withKeptWeight("button", plain, size), size);
});

test("いくつも選んで色を付けたときも、ボタンだけ太さを残す", () => {
  const root = { type: "column", children: [{ type: "button", props: plain }, { type: "text", props: { text: "a" } }] };
  const next = withManyLook(root, [0, 1].map((index) => [{ slot: "children", index }]), { background: "#FF0000" });
  assert.deepEqual(next?.children, [
    { type: "button", props: { title: "買う", background: "#FF0000", fontWeight: "semibold" } },
    { type: "text", props: { text: "a", background: "#FF0000" } },
  ]);
});
