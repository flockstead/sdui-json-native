// srcset・picture の source で出し分ける画像の読み取り。実在のページを一括で取り込んで、ヒーロー・商品の写真が src を持たず、
// 画像が丸ごと消えていたもの。src が控え（読めない独自の住所 asset:// の値・遅れて読む 1 画素の data:）で、写真は picture の source から出していたもの。
// 見本は test/html/srcset.html を Chromium で読んだもの。
import assert from "node:assert/strict";
import { test } from "node:test";
import { htmlToDocument } from "../src/html-import.ts";
import type { JsonObject } from "../src/json.ts";
import { boxes, readSnapshot } from "./html-page.ts";
import { nodes } from "./node-paths.ts";

const snapshot = readSnapshot("srcset");

function images(value: unknown): string[] {
  return nodes(value).filter((o) => o.type === "image").map((o) => String((o.props as JsonObject).url));
}

test("srcset の候補から選ぶ：幅の書き方なら描いた幅の 2 倍以上でいちばん小さいもの、無ければいちばん大きいもの、密度なら最初", () => {
  const srcs = boxes(snapshot).filter((b) => b.tag === "img").map((b) => b.src);
  // 描いた幅 390px：800w（780 以上で最小）・300w（足りないので最大）・最初の候補・media の合わない source を飛ばす・data-srcset・
  // src より srcset（ブラウザと同じ）・img の src より picture の source・1 画素の data: の src より data-src・srcset が無ければ src。
  assert.deepEqual(srcs, ["hero-800.jpg", "tiny-300.jpg", "logo.png", "narrow-800.jpg", "lazy-800.jpg", "other.jpg", "pic-800.jpg", "late.jpg", "only.jpg"]);
});

test("取り込むと、選んだ候補を base から解いた URL の画像になる", () => {
  const urls = images(htmlToDocument(snapshot).document);
  assert.deepEqual(urls, ["hero-800.jpg", "tiny-300.jpg", "logo.png", "narrow-800.jpg", "lazy-800.jpg", "other.jpg", "pic-800.jpg", "late.jpg", "only.jpg"].map((name) => `https://example.com/lp/${name}`));
});
