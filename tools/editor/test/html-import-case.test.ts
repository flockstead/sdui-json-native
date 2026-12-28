// CSS の text-transform（upper・lower）を、ブロックの間に直に書いた文字にも当てる。
// 部分の文字（runs）と innerText は当てていたが、ブロックの間の文字（#text）は textContent のままで、ブラウザの「READ MORE」が「Read more」になっていた。
// test/html/case.html を Chromium で描いた結果（case.snapshot.json。描き直しは scripts/html-snapshots.ts）で確かめる。
import assert from "node:assert/strict";
import { test } from "node:test";
import { htmlToDocument } from "../src/html-import.ts";
import { readSnapshot } from "./html-page.ts";
import { texts } from "./node-paths.ts";

const snapshot = readSnapshot("case");

test("ブロックの間の文字にも text-transform の upper・lower を当てる（ß・全角・絵文字・結合文字もブラウザと同じ）", () => {
  const got = texts(snapshot).slice(0, 10);
  assert.deepEqual(got, ["READ MORE", "本文の段落", "MORE HEALTH STORIES が", "facebook", "ａｂｃ全角は残す？", "strasse", "YouTube", "そのまま", "LinkedIn", "INLINE STRASSE ❤️ が"]);
  // 取り込んだ画面の文字も同じ。
  assert.deepEqual(texts(htmlToDocument(snapshot).document).slice(0, 10), got);
});

test("::first-letter の大文字は、部分の文字（runs）にも写す（DOM の文字は小文字のまま）", () => {
  assert.deepEqual(texts(snapshot).slice(10), ["All day comfort", "All day ", "comfort"]);
  assert.deepEqual(texts(htmlToDocument(snapshot).document).slice(10), ["All day ", "comfort"]);
});
