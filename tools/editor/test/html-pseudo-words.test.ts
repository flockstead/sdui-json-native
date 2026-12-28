// 子を持つ要素の ::before・::after の文字（ボタンの「add to cart」と値段の間の「 - 」、割引の札の後ろの「OFF」）。
// 前は文字だけの要素の疑似要素しか読まず、子を持つ要素の疑似要素の文字が落ちていた。
// test/html/pseudo-words.html を Chromium で描いた結果（pseudo-words.snapshot.json。描き直しは scripts/html-snapshots.ts）で確かめる。
import assert from "node:assert/strict";
import { test } from "node:test";
import { htmlToDocument } from "../src/html-import.ts";
import { boxNamed, readSnapshot } from "./html-page.ts";
import { texts } from "./node-paths.ts";

const snapshot = readSnapshot("pseudo-words");

test("子を持つ要素の疑似要素の文字を、最初の子の前・最後の子の後ろに置く", () => {
  const before = boxNamed(snapshot, "span.pricing::before")!;
  const price = boxNamed(snapshot, "span.price")!;
  assert.equal(before.text, "-");
  assert.ok(Math.abs(before.x + before.width - price.x) <= 1, "値段のすぐ前");
  const after = boxNamed(snapshot, "span.sale::after")!;
  const pct = boxNamed(snapshot, "b")!;
  assert.equal(after.text, "OFF");
  assert.ok(after.x >= pct.x + pct.width, "割引の後ろ");
  // 行を分ける（display: block の）疑似要素は置き場所が決まらないので読まない。
  assert.equal(boxNamed(snapshot, "div.block::before"), undefined);
});

test("取り込んだ画面にも疑似要素の文字が並ぶ", () => {
  assert.deepEqual(texts(htmlToDocument(snapshot).document), ["add to cart", "-", "$24.50", "20%", "OFF", "本文"]);
});
