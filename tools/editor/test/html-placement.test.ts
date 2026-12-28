// 流れの中の置き方（1 つだけ違う揃え・relative のずらし・float・拡大した札・残りに伸びる子）の取り込み。
// CSS の書き方を 2 つずつ重ねた小さなページを本物のブラウザと比べて見つけたもの。
import assert from "node:assert/strict";
import { test } from "node:test";
import { flowBesideFloats } from "../src/html-float.ts";
import { type SnapshotBox } from "../src/html-import.ts";
import { offsetOf, undoNudges } from "../src/html-nudge.ts";
import { undoOverlapScales } from "../src/html-unscale.ts";
import type { JsonObject } from "../src/json.ts";
import { box, section } from "./html-page.ts";
import { kids, props, trail } from "./node-paths.ts";

const words = (text: string, x: number, y: number, width: number, style: Record<string, string> = {}, more: Partial<SnapshotBox> = {}): SnapshotBox =>
  box({ tag: "p", name: "p", kind: "text", text, textWidth: Math.min(width, text.length * 14), textLines: 1, x, y, width, height: 20, style: { display: "block", "font-size": "14px", "line-height": "20px", color: "rgb(0, 0, 0)", ...style }, ...more });

const parentOf = (node: JsonObject, text: string): JsonObject | undefined => trail(node, text).at(-2);

const centered = (children: SnapshotBox[]): SnapshotBox => box({ height: 60, style: { display: "flex", "flex-direction": "column", "align-items": "center" }, children });

test("真ん中に寄せた列の中で 1 つだけ右に置いた子（align-self: flex-end）は、その子だけを右に寄せ、ほかは真ん中のまま", () => {
  const body = section(centered([words("見出し", 174, 0, 42), words("一覧へ", 348, 20, 42), words("説明 ❤️", 167, 40, 56)]));
  assert.equal(props(parentOf(body, "見出し")).alignment, "center");
  assert.equal(props(parentOf(body, "説明 ❤️")).alignment, "center");
  assert.equal(props(parentOf(body, "一覧へ")).alignment, "end");
  assert.equal(props(parentOf(body, "一覧へ")).width, "fill");
});

test("揃えがみな同じ列は、子を 1 つずつ包まない", () => {
  const body = section(centered([words("見出し", 174, 0, 42), words("説明の文", 167, 20, 56)]));
  assert.equal(parentOf(body, "見出し"), parentOf(body, "説明の文"));
  assert.equal(props(parentOf(body, "見出し")).alignment, "center");
});

test("relative で動かした子は、動かす前の場所に並べて offset で動かす（まわりの揃え・間は変わらない）", () => {
  const body = section(centered([words("見出し", 174, 0, 42), words("新着", 191, 26, 28, { position: "relative" }, { nudge: { x: 10, y: 6 } }), words("説明の文", 167, 40, 56)]));
  assert.deepEqual(props(trail(body, "新着").at(-1)).offset, { x: 10, y: 6 });
  assert.equal(parentOf(body, "見出し"), parentOf(body, "新着"));
  assert.equal(props(parentOf(body, "新着")).alignment, "center");
  assert.equal(props(parentOf(body, "新着")).spacing, undefined);
});

test("undoNudges は子孫もまとめて戻し、100px までを offset にする（それより大きいものは描いた位置のまま）", () => {
  const moved = (y: number): SnapshotBox => undoNudges(box({ children: [box({ x: 5, y: 50 + y, nudge: { x: 5, y }, children: [words("中", 5, 50 + y, 14)] })] })).children[0]!;
  assert.deepEqual([moved(100).x, moved(100).y, moved(100).children[0]!.y, moved(100).nudge], [0, 50, 50, { x: 5, y: 100 }]);
  assert.deepEqual([moved(101).y, moved(101).children[0]!.y, moved(101).nudge], [151, 151, undefined]);
  const still = box({ children: [words("中", 0, 0, 14)] });
  assert.equal(undoNudges(still), still);
  assert.deepEqual(offsetOf({ x: 0, y: -3.26 }), { y: -3.3 });
});

const heading = (more: Partial<SnapshotBox> = {}): SnapshotBox =>
  box({ height: 40, children: [words("もっと見る", 320, 0, 70, { float: "right" }), words("新着の商品", 0, 0, 390, {}, more), words("説明の文", 0, 20, 390)] });

test("float: right の札と、その横の 1 行の見出しは、見出しが残りを取る横並びにする", () => {
  const body = section(heading());
  const row = parentOf(body, "新着の商品");
  assert.equal(row?.type, "row");
  assert.deepEqual(kids(row).map((k) => props(k).text), ["新着の商品", "もっと見る"]);
  assert.equal(props(kids(row)[0]).width, "fill");
});

test("float: left の札は文字の前に並べる", () => {
  const page = box({ height: 20, children: [words("新着", 0, 0, 28, { float: "left", "margin-right": "8px" }), words("秋の上着", 0, 0, 390)] });
  assert.deepEqual(kids(parentOf(section(page), "秋の上着")).map((k) => props(k).text ?? "").filter((t) => t !== ""), ["新着", "秋の上着"]);
});

test("float の横に収まらない・何行もある・幅の分からない文字、次の子とも重なる高い float は触らない", () => {
  for (const more of [{ textWidth: 330 }, { textLines: 2 }, { textWidth: undefined }]) {
    const page = heading(more);
    assert.equal(flowBesideFloats(page), page, JSON.stringify(more));
  }
  // 札の左の空きはちょうど 320。
  assert.notEqual(flowBesideFloats(heading({ textWidth: 320 })).children.length, 3);
  const tall = heading();
  tall.children[0]!.height = 40;
  assert.equal(flowBesideFloats(tall), tall);
  const flex = { ...heading(), style: { display: "flex" } };
  assert.equal(flowBesideFloats(flex), flex);
});

const plans = (transform: string, x: number, width: number): SnapshotBox =>
  box({ style: { display: "grid", "grid-template-columns": "120px 120px 120px", "column-gap": "4px" }, children: [
    box({ x: 0, width: 120, children: [words("月払い", 0, 0, 120)] }),
    box({ x, y: -5, width, height: 110, style: { display: "block", transform }, children: [words("年払い", x, -5, width)] }),
    box({ x: 248, width: 120, children: [words("都度", 248, 0, 120)] }),
  ] });

test("少し大きくして隣に重なった札は、大きくする前の大きさで並べる", () => {
  const restored = undoOverlapScales(plans("matrix(1.1, 0, 0, 1.1, 0, 0)", 118, 132)).children[1]!;
  assert.deepEqual([restored.x, restored.y, restored.width, restored.height].map((n) => Math.round(n * 100) / 100), [124, 0, 120, 100]);
  assert.equal(restored.style.transform, undefined);
  const body = section(plans("matrix(1.1, 0, 0, 1.1, 0, 0)", 118, 132));
  const row = trail(body, "年払い").find((n) => n.type === "row");
  assert.ok(row !== undefined && trail(row, "月払い").length > 0 && trail(row, "都度").length > 0);
});

test("隣に重ならない拡大・大きすぎる拡大・縮小は、そのまま読む", () => {
  for (const page of [plans("matrix(1.02, 0, 0, 1.02, 0, 0)", 122.8, 122.4), plans("matrix(1.6, 0, 0, 1.6, 0, 0)", 88, 192), plans("matrix(0.9, 0, 0, 0.9, 0, 0)", 130, 108)]) {
    assert.equal(undoOverlapScales(page), page);
  }
});

test("横並びでただ 1 つ伸びる文字（flex: 1）は残りを取り、幅を決めた札が端末の幅によらず右端に付く", () => {
  const tag = box({ x: 300, width: 90, height: 20, style: { display: "block", "background-color": "rgb(238, 238, 238)" }, written: { width: "fixed" }, children: [words("在庫あり", 300, 0, 90)] });
  const row = (grow: string, width: number): JsonObject | undefined => {
    const body = section(box({ height: 20, style: { display: "flex" }, children: [words("新着の商品", 0, 0, width, { "flex-grow": grow }), { ...tag, x: width }] }));
    return trail(body, "新着の商品").at(-1);
  };
  assert.equal(props(row("1", 300)).width, "fill");
  // 伸びない文字・伸び切っていない文字（max-width）は中身なり。
  assert.notEqual(props(row("0", 70)).width, "fill");
  assert.notEqual(props(row("1", 200)).width, "fill");
});
