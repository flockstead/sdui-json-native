import assert from "node:assert/strict";
import { test } from "node:test";
import type { JsonObject } from "../src/json.ts";
import { isOldProp, namedForApp, readNamed, withNamedProp } from "../src/old-names.ts";
import { checkKeys } from "../src/release-keys.ts";
import { unsupportedFeatures } from "../src/release-library.ts";

test("0.3 までのアプリには前の名前で書き、0.4 からと版が分からないときは新しい名前で書く。2 つは並べない", () => {
  for (const [library, key] of [["0.2.0", "showLegend"], ["0.3.9", "showLegend"], ["0.4.0", "showsLegend"], ["0.4.1", "showsLegend"], [undefined, "showsLegend"], ["", "showsLegend"]] as const) {
    for (const before of [{}, { showLegend: true }, { showsLegend: true }, { showLegend: true, showsLegend: true }] as JsonObject[]) {
      const written = withNamedProp("chart", { min: 0, ...before }, "showsLegend", false, library);
      assert.deepEqual(written, { min: 0, [key]: false });
      assert.deepEqual(withNamedProp("chart", written, "showsLegend", undefined, library), { min: 0 });
    }
  }
  // 同じ綴りでも、scroll の showsIndicators は前からの名前。
  assert.deepEqual(withNamedProp("scroll", {}, "showsIndicators", false, "0.2.0"), { showsIndicators: false });
  assert.deepEqual(withNamedProp("constructor", {}, "toString", 1, "0.2.0"), { toString: 1 });
});

test("右の欄は、前の名前で書いた設定も読む", () => {
  assert.deepEqual(readNamed("chart", { showLegend: false, showGrid: "${state.g}" }), { showsLegend: false, showsGrid: "${state.g}" });
  assert.deepEqual(readNamed("chart", { showLegend: false, showsLegend: true }), { showsLegend: true });
  const plain = { showsGrid: false };
  assert.equal(readNamed("chart", plain), plain);
  assert.equal(readNamed("text", plain), plain);
});

test("取り込んだ画面を、お客さんのアプリが読める名前に直す", () => {
  const text = { type: "text", props: { text: "かが❤️" } };
  const screen = { body: { type: "column", children: [text, { type: "scroll", props: { showsIndicators: false }, content: { type: "pager", props: { items: [1, 2], showsIndicators: false }, template: { type: "chart", props: { showsGrid: false } } } }] } };
  const written = namedForApp(screen, "0.2.0");
  assert.deepEqual(written, { body: { type: "column", children: [text, { type: "scroll", props: { showsIndicators: false }, content: { type: "pager", props: { items: [1, 2], showsIndicator: false }, template: { type: "chart", props: { showGrid: false } } } }] } });
  assert.deepEqual(unsupportedFeatures(written, "0.2.0"), []);
  assert.equal(namedForApp(screen, "0.4.0"), screen);
  assert.equal(namedForApp(screen, undefined), screen);
  assert.equal(namedForApp(text, "0.2.0"), text);
  assert.equal(namedForApp(null, "0.2.0"), null);
});

test("前の名前は、今のアプリも読むので、知らないキーとは言わない", () => {
  const screen = (type: string, props: Record<string, boolean>) => ({ body: { type, props } });
  assert.deepEqual(checkKeys(screen("pager", { showsIndicator: false })), []);
  assert.deepEqual(checkKeys(screen("chart", { showLegend: false, showGrid: false })), []);
  assert.equal(checkKeys(screen("scroll", { showsIndicator: false })).length, 1);
  assert.equal(checkKeys(screen("pager", { showIndicator: false })).length, 1);
  assert.equal(isOldProp("text", "showGrid"), false);
});
