import assert from "node:assert/strict";
import { test } from "node:test";
import { edgeSpeed } from "../src/drag-scroll.ts";

test("端の近くだけ、端へ寄るほど速く送る", () => {
  assert.equal(edgeSpeed(300, 0, 600), 0);
  assert.equal(edgeSpeed(48, 0, 600), 0);
  assert.equal(edgeSpeed(552, 0, 600), 0);
  assert.ok(edgeSpeed(47, 0, 600) < 0);
  assert.ok(edgeSpeed(553, 0, 600) > 0);
  assert.ok(edgeSpeed(600, 0, 600) > edgeSpeed(560, 0, 600));
  assert.equal(edgeSpeed(0, 0, 600), -edgeSpeed(600, 0, 600));
});

test("箱の外・大きさの無い箱では送らず、小さな箱は真ん中を残す", () => {
  assert.equal(edgeSpeed(-1, 0, 600), 0);
  assert.equal(edgeSpeed(601, 0, 600), 0);
  assert.equal(edgeSpeed(5, 5, 5), 0);
  assert.equal(edgeSpeed(20, 0, 40), 0);
  assert.ok(edgeSpeed(2, 0, 40) < 0);
});
