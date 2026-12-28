// JS が動くページ（一括変換・MCP の読み方）では noscript の中身は描かれず、文字（エスケープしたタグ）のまま持つ。
// 実在のページを一括で取り込んで、高さ 0 の節の noscript の中の「<link href=… rel="stylesheet">」が文字として出ていたもの。
// 見本は test/html/noscript.js.html を JS ありの Chromium で読んだもの（scripts/html-snapshots.ts）。
import assert from "node:assert/strict";
import { test } from "node:test";
import { htmlToDocument } from "../src/html-import.ts";
import { boxes, readSnapshot } from "./html-page.ts";

const snapshot = readSnapshot("noscript");

test("描かない noscript の中の文字は読まない（noscript だけの節は飛ばし、文字の中の noscript は外す）", () => {
  const names = boxes(snapshot).map((b) => b.name);
  assert.ok(!names.includes("section.only"), names.join(" "));
  const json = JSON.stringify(htmlToDocument(snapshot).document);
  assert.ok(json.includes("セール"));
  assert.ok(!json.includes("<link") && !json.includes("<img"), json);
});
