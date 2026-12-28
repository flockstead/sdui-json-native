import assert from "node:assert/strict";
import { test } from "node:test";
import { dropLine, gapAt, movedTo, placeAfter } from "../src/reorder.ts";

test("つかんだ物を、指した間へ動かす。動かない所・外の番号は null", () => {
  const list = ["初級", "中級", "上級"];
  const moves = (from: number) => [-1, 0, 1, 2, 3, 4].map((gap) => movedTo(list, from, gap)?.join("") ?? null);
  assert.deepEqual(moves(0), [null, null, null, "中級初級上級", "中級上級初級", null]);
  assert.deepEqual(moves(1), [null, "中級初級上級", null, null, "初級上級中級", null]);
  assert.deepEqual(moves(2), [null, "上級初級中級", "初級上級中級", null, null, null]);
  assert.deepEqual([movedTo(list, -1, 0), movedTo(list, 3, 0), movedTo([], 0, 0), movedTo(["1 つ"], 0, 1)], [null, null, null, null]);
  assert.deepEqual(list, ["初級", "中級", "上級"]);
});

test("指した所は、箱の真ん中を境に前か後ろ。間・外でも、近い所に入る", () => {
  const boxes = [{ start: 0, end: 20 }, { start: 26, end: 46 }];
  assert.deepEqual([-50, 0, 9, 10, 23, 35, 36, 46, 900].map((at) => gapAt(boxes, at)), [0, 0, 0, 1, 1, 1, 2, 2, 2]);
  assert.equal(gapAt([], 5), 0);
});

test("線は、入る所の箱の前か、最後の箱の後ろに 1 本だけ。動かない所には引かない", () => {
  const lines = (held: number, gap: number) => [0, 1, 2].map((i) => dropLine(i, 3, held, gap) ?? "-").join(" ");
  assert.equal(lines(0, 0), "- - -");
  assert.equal(lines(0, 1), "- - -");
  assert.equal(lines(0, 2), "- - before");
  assert.equal(lines(0, 3), "- - after");
  assert.equal(lines(2, 0), "before - -");
  assert.equal(lines(2, 3), "- - -");
});

test("ほかの物も、動かした後の場所が分かる", () => {
  const list = [0, 1, 2, 3];
  for (const from of list) for (const gap of [0, 1, 2, 3, 4]) for (const index of list) assert.equal(placeAfter(index, from, gap), (movedTo(list, from, gap) ?? list).indexOf(index));
});
