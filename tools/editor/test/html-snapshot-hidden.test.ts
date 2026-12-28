// clip・clip-path で描く所が無くなる要素（sr-only の書き方）は、描かれていないとして読まない。
// test/html/hidden.html を Chromium で描いた結果（hidden.snapshot.json。描き直しは scripts/html-snapshots.ts）で、境目（0・1px・50%）を確かめる。
import assert from "node:assert/strict";
import { test } from "node:test";
import { htmlToDocument } from "../src/html-import.ts";
import { readSnapshot } from "./html-page.ts";
import { texts } from "./node-paths.ts";

const snapshot = readSnapshot("hidden");

test("描く所が 0 になる clip・clip-path の要素は子ごと読まず、1px でも残る・効かない書き方は読む", () => {
  assert.deepEqual(texts(snapshot), ["本文", "見せる-rect1px", "見せる-rectauto", "見せる-static", "見せる-inset49", "見せる-inset9px", "見せる-circle1"]);
  // absolute の要素は重ねる層として後ろに並ぶので、順は比べない。
  assert.deepEqual(texts(htmlToDocument(snapshot).document).sort(), texts(snapshot).sort());
});
