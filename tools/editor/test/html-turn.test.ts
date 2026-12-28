// 回した・裏返した SVG の矢印を、回した向きの絵に書き直す（html-turn.ts）。
import assert from "node:assert/strict";
import { test } from "node:test";
import type { SnapshotBox } from "../src/html-import.ts";
import { turnedSvg, turnIcons, turnOf } from "../src/html-turn.ts";

const ARROW = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 12"><path d="M0 0L24 6L0 12Z"/></svg>';
const box = (partial: Partial<SnapshotBox>): SnapshotBox => ({ tag: "div", name: "div", kind: "element", x: 0, y: 0, width: 24, height: 12, style: {}, children: [], ...partial });
const svg = (transform?: string): SnapshotBox => box({ tag: "svg", name: "svg", svg: ARROW, style: transform === undefined ? {} : { transform } });

test("回っていない・動かしただけの transform は書き直さない", () => {
  for (const transform of [undefined, "matrix(1, 0, 0, 1, 20, 4)"]) {
    const root = box({ children: [svg(transform)] });
    assert.equal(turnIcons(root).children[0]!.svg, ARROW, String(transform));
  }
});

test("180° 回した矢印・裏返した矢印は、向きの変わった絵になる", () => {
  for (const transform of ["matrix(-1, 0, 0, -1, 0, 0)", "matrix(-1, 0, 0, 1, 0, 0)"]) {
    const out = turnIcons(box({ children: [svg(transform)] })).children[0]!.svg!;
    assert.notEqual(out, ARROW);
    assert.match(out, /<g transform="matrix\(-1/);
  }
});

test("親が回っていても、子の絵の向きに入れる。二度裏返せば元のまま", () => {
  const flip = "matrix(-1, 0, 0, 1, 0, 0)";
  const once = turnIcons(box({ style: { transform: flip }, children: [svg()] })).children[0]!.svg!;
  assert.match(once, /matrix\(-1/);
  assert.equal(turnIcons(box({ style: { transform: flip }, children: [svg(flip)] })).children[0]!.svg, ARROW);
});

test("90° 回すと、絵の枠の縦横が入れ替わる", () => {
  const turn = turnOf("matrix(0, 1, -1, 0, 0, 0)");
  assert.ok(turn);
  const size = /viewBox="[-\d.]+ [-\d.]+ ([\d.]+) ([\d.]+)"/.exec(turnedSvg(ARROW, turn)!)!;
  assert.deepEqual([Number(size[1]), Number(size[2])], [12, 24]);
});
