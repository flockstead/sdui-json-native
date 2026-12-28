import assert from "node:assert/strict";
import { test } from "node:test";
import { sharesWithin, wholeLines, widthsInOrder } from "../src/row-widths.ts";

test("入りきらない row の子は、前から順に残りの幅を取る", () => {
  // 短い文字が先なら、そのままの幅で残り、後ろの長い文字が譲る。
  assert.deepEqual(widthsInOrder([68, 720], [true, true], 382), [68, 314]);
  // 長い文字が先なら、幅を全部使い、後ろの文字は 0、固定の幅の子は画面の外へ出る。
  assert.deepEqual(widthsInOrder([720, 68, 24], [true, true, false], 366), [366, 0, 24]);
  // 固定の幅の子は縮まず、後ろの残りだけが減る。
  assert.deepEqual(widthsInOrder([300, 200], [false, true], 382), [300, 82]);
  assert.deepEqual(widthsInOrder([500, 200], [false, true], 382), [500, 0]);
  // ちょうど入る・1 足りない・子が無い・幅が無い。
  assert.deepEqual(widthsInOrder([100, 100], [true, true], 200), [100, 100]);
  assert.deepEqual(widthsInOrder([100, 100], [true, true], 199), [100, 99]);
  assert.deepEqual(widthsInOrder([], [], 100), []);
  assert.deepEqual(widthsInOrder([10], [true], -5), [0]);
});

test("枠の高さには、丸ごと入る行だけを出す", () => {
  assert.equal(wholeLines(80, 21.25), 3);
  assert.equal(wholeLines(63.75, 21.25), 3);
  assert.equal(wholeLines(63, 21.25), 2);
  // 1 行も入らなくても 1 行は出す。行の高さが読めないときも同じ。
  assert.equal(wholeLines(10, 21.25), 1);
  assert.equal(wholeLines(-5, 21.25), 1);
  assert.equal(wholeLines(80, NaN), 1);
  assert.equal(wholeLines(80, 0), 1);
});

test("残りを分け合う子の上限で余った幅は、ほかの子に配らない", () => {
  assert.deepEqual(sharesWithin([1, 1], [Infinity, Infinity], 320), [160, 160]);
  assert.deepEqual(sharesWithin([3, 1], [100, Infinity], 320), [100, 80]);
  assert.deepEqual(sharesWithin([0, 1], [50, 160], 160), [null, 160]);
  assert.deepEqual(sharesWithin([1], [10], -5), [0]);
  assert.deepEqual(sharesWithin([], [], 100), []);
});
