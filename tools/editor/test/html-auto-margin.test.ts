// margin の auto で終わり・真ん中へ寄せた箱（html-auto-margin.ts）。
import assert from "node:assert/strict";
import { test } from "node:test";
import { centeredByAuto, pushedRow, pushedToEnd, sideRoom } from "../src/html-auto-margin.ts";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";

const box = (partial: Partial<SnapshotBox>): SnapshotBox => ({ tag: "div", name: "div", kind: "element", x: 0, y: 0, width: 390, height: 40, style: {}, children: [], ...partial });
const held = (x: number, width: number, left: number, right = 0): SnapshotBox => box({ x, width, style: { "margin-left": `${left}px`, "margin-right": `${right}px` } });

test("左の余った幅で終わりへ押しやった箱。字下げ・左右同じ余白・親に届かない箱は違う", () => {
  const parent = box({});
  assert.ok(pushedToEnd(held(290, 100, 290), parent));
  assert.ok(pushedToEnd(held(98, 292, 98), parent)); // 境目（幅の 1/4 の 97.5）
  assert.ok(!pushedToEnd(held(97, 293, 97), parent));
  assert.ok(!pushedToEnd(held(145, 100, 145, 145), parent));
  assert.ok(!pushedToEnd(held(100, 100, 100), parent));
});

test("横並びの先頭の子の余った幅は終わり寄せ。どの子にも同じ左の空きがある帯は違う", () => {
  const row = box({ style: { display: "flex" } });
  assert.equal(pushedRow(row, [held(290, 40, 290), held(340, 40, 10, 10)]), 10);
  assert.equal(pushedRow(row, [held(50, 145, 50), held(245, 145, 50)]), undefined);
  assert.equal(pushedRow(box({}), [held(290, 100, 290)]), undefined); // flex でない
  assert.equal(pushedRow(row, []), undefined);
});

test("左右の同じ余りで真ん中に置いた子", () => {
  assert.ok(centeredByAuto([held(145, 100, 145, 145), held(0, 390, 0)], box({})));
  assert.ok(!centeredByAuto([held(0, 390, 0)], box({})));
  assert.ok(!centeredByAuto([held(145, 100, 145, 145), held(20, 100, 20)], box({})));
});

test("折り返す並びの左右の同じ空きは枠の余白になる。違えば 0", () => {
  const wrap = box({ style: { display: "flex", "flex-wrap": "wrap" } });
  const pair = (left: number, right: number): SnapshotBox[] => [box({ x: left, width: 170 }), box({ x: 390 - right - 170, width: 170 })];
  assert.equal(sideRoom(wrap, [pair(12, 12), pair(12, 12)], true), 12);
  assert.equal(sideRoom(wrap, [pair(12, 30)], true), 0);
  assert.equal(sideRoom(wrap, [pair(12, 12)], false), 0);
  assert.equal(sideRoom(wrap, [], true), 0);
});

test("終わりへ押しやったリンクは、大きな左の余白でなく右寄せで書く", () => {
  const words = box({ kind: "text", tag: "span", name: "span", text: "すべて見る", x: 290, y: 60, width: 66, height: 20, textWidth: 66 });
  const dot = box({ x: 356, y: 61, width: 18, height: 18, style: { "background-color": "rgb(200, 0, 0)" } });
  const link: SnapshotBox = { ...held(290, 84, 290, 16), tag: "a", name: "a", y: 60, height: 20, children: [words, dot] };
  link.style = { ...link.style, display: "flex", "align-items": "center" };
  const title: SnapshotBox = box({ kind: "text", tag: "h2", name: "h2", text: "新着", height: 30 });
  const { document } = htmlToDocument(box({ tag: "body", name: "body", height: 800, viewportWidth: 390, viewportHeight: 800, children: [box({ height: 80, children: [title, link] })] }));
  const json = JSON.stringify(document);
  assert.ok(json.includes('"alignment":"end"'), json);
  assert.ok(!json.includes("290"), json);
});
