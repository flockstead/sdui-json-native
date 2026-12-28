import assert from "node:assert/strict";
import { test } from "node:test";
import type { JsonObject } from "../src/json.ts";
import { invisible, seeThrough } from "../src/see-through.ts";

const button: JsonObject = { type: "button", props: { title: "買う" } };
const frame = (props: JsonObject, children: JsonObject[] = []): JsonObject => ({ type: "column", props, children });
const layer = (props: JsonObject, extra: JsonObject = {}): JsonObject => ({ type: "stack", props, children: [button], ...extra });

test("部品を並べるだけの、見た目の無い枠とすき間は、空いた所を押せない", () => {
  assert.ok(seeThrough(layer({ width: "fill", height: "fill", alignment: "bottom", padding: { bottom: 16 } })));
  assert.ok(seeThrough({ type: "column", children: [button] }));
  assert.ok(seeThrough(layer({}, { visible: "${state.open}" })));
  assert.ok(seeThrough({ type: "column", props: { padding: { top: 300, horizontal: 16 }, spacing: 8, cornerRadius: 12, minHeight: 400 }, children: [button, button] }));
  assert.ok(seeThrough({ type: "row", children: [button, { type: "spacer" }, button] }));
  assert.ok(seeThrough({ type: "spacer" }));
});

test("どこも見えない部品は、透けきったものだけ（式で決まるもの・少しでも見えるものは押せる）", () => {
  assert.ok(invisible(layer({ opacity: 0, background: "#FFFFFF" })));
  assert.ok(invisible({ type: "image", props: { url: "a.jpg", opacity: 0 } }));
  for (const opacity of [0.01, 1, "${state.shown}", null]) assert.ok(!invisible(layer({ opacity })), String(opacity));
  assert.ok(!invisible(button));
  assert.ok(!invisible(undefined));
});

test("見た目・押したときの動きがある枠、置いたばかりの空の枠、ほかの部品は、押すとその枠を選ぶ", () => {
  assert.ok(!seeThrough(layer({ background: "#00000066" })));
  assert.ok(!seeThrough(layer({}, { onTap: { type: "back" } })));
  assert.ok(!seeThrough({ type: "stack", children: [] }));
  assert.ok(!seeThrough(button));
  assert.ok(!seeThrough(null));
  assert.ok(!seeThrough(undefined));
});

test("写真を暗くする幕のような、大きさを決めた透ける層は、押すと後ろの写真に届く", () => {
  assert.ok(seeThrough(frame({ width: "fill", height: 300 })));
  assert.ok(seeThrough(frame({ width: "fill", height: "fill", background: "#00000066" })));
  assert.ok(seeThrough(frame({ width: "fill", height: 300, background: "#000000", opacity: 0.4 })));
  assert.ok(seeThrough(frame({ width: "fill", height: 300, background: { linear: { colors: ["#000000", "#00000000"], from: "bottom", to: "top" } } })));
  assert.ok(!seeThrough(frame({ width: "fill", height: 300, background: "#000000" })));
  assert.ok(!seeThrough(frame({ width: "fill", height: 300, background: "#000000FF" })));
  assert.ok(!seeThrough(frame({ width: "fill", height: 300, background: "@color/shade" })));
  assert.ok(!seeThrough(frame({ width: "fill", height: 300, background: { linear: { colors: ["#000000", "#FFFFFF"] } } })));
  assert.ok(!seeThrough(frame({ width: "fill", height: 300, border: { color: "#00000066" } })));
  assert.ok(!seeThrough(frame({ width: "fill", background: "#00000066" })));
  assert.ok(!seeThrough(frame({ width: 8, height: 8, cornerRadius: 4, background: "#FF000080" })), "小さな透ける点");
});
