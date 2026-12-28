// 幅のある中央揃えの文字は、変換が column で包み、後始末（html-tidy.ts）が包みを外す。text は行の高さ・字間・部分（spans）を持つ。
// test/html/wrapped-text.html を Chromium で描いた結果（wrapped-text.snapshot.json）で確かめる。
import assert from "node:assert/strict";
import { test } from "node:test";
import { htmlToDocument } from "../src/html-import.ts";
import { readSnapshot } from "./html-page.ts";

type Node = { type: string; props?: Record<string, unknown>; children?: Node[] };
const snapshot = readSnapshot("wrapped-text");
const find = (node: Node): Node | undefined => (node.type === "text" ? node : (node.children ?? []).map(find).find((n) => n !== undefined));
const text = find(htmlToDocument(snapshot).document.body as unknown as Node)!;

test("幅いっぱいの中央揃えの見出しは包まずに幅いっぱいの text になり、行の高さ・字間を持つ", () => {
  assert.equal(text.props?.width, "fill");
  assert.equal(text.props?.textAlign, "center");
  assert.equal(text.props?.lineHeight, 30);
  assert.equal(text.props?.letterSpacing, 1);
});

test("色の違う部分は spans に残る", () => {
  const spans = text.props?.spans as Array<Record<string, unknown>>;
  assert.ok(Array.isArray(spans), JSON.stringify(text));
  assert.equal(spans.find((s) => s.text === "庭を見ながら朝食")?.color, "#CC0000");
});
