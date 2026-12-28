// よくある小さな部品の行（値段と「税込」・引用・見出しと「もっと見る」・最小の高さの商品名・先頭の余白）の取り込み。
// 部品 30 種類を置く枠 12 種類に入れた小さなページを本物のブラウザと比べて見つけたもの。
import assert from "node:assert/strict";
import { test } from "node:test";
import { flowBesideFloats } from "../src/html-float.ts";
import { type SnapshotBox } from "../src/html-import.ts";
import type { JsonObject } from "../src/json.ts";
import { box, section } from "./html-page.ts";
import { kids, props, trail } from "./node-paths.ts";

const words = (text: string, x: number, y: number, width: number, style: Record<string, string> = {}, more: Partial<SnapshotBox> = {}): SnapshotBox =>
  box({ tag: "p", name: "p", kind: "text", text, textWidth: Math.min(width, text.length * 14), textLines: 1, x, y, width, height: 20, style: { display: "block", "font-size": "14px", "line-height": "20px", color: "rgb(0, 0, 0)", ...style }, ...more });

const parentOf = (node: JsonObject, text: string): JsonObject | undefined => trail(node, text).at(-2);

const row = (children: SnapshotBox[], style: Record<string, string> = {}, more: Partial<SnapshotBox> = {}): SnapshotBox =>
  box({ height: 80, style: { display: "flex", "flex-direction": "row", ...style }, children, ...more });
const top = (node: JsonObject | undefined): unknown => (props(node).padding as JsonObject | undefined)?.top;

test("文字の下の線をそろえた値段の行は、上にそろえて、小さな文字を下がっている分だけ下げる", () => {
  const big = words("¥4,980", 0, 0, 90, { "font-size": "28px", "line-height": "34px" }, { height: 34 });
  const body = section(row([big, words("税込", 96, 10, 28)], { "align-items": "baseline" }, { height: 34 }));
  assert.equal(props(trail(body, "税込").at(-3)).alignment, "start");
  assert.equal(top(parentOf(body, "税込")), 10);
  assert.equal(top(parentOf(body, "¥4,980")), undefined);
});

test("grid の 1 行の中で margin-top を持つ子も、下がっている分だけ下げる", () => {
  const grid = box({ height: 34, style: { display: "grid", "grid-template-columns": "190px 190px", "column-gap": "10px" }, children: [words("甲", 0, 0, 190, {}, { height: 34 }), words("乙", 200, 14, 190, { "margin-top": "14px" })] });
  assert.equal(top(parentOf(section(grid), "乙")), 14);
});

test("横並びの中で上下に margin のある段落は、引き伸ばした箱が真ん中に見えても、文字は上から始める", () => {
  const photo = box({ name: "写真", width: 60, height: 80, style: { display: "block", "background-color": "rgb(200, 200, 200)" } });
  const stretched = section(row([photo, words("段落の文", 70, 16, 200, { "margin-top": "16px", "margin-bottom": "16px" }, { height: 48 })], { "align-items": "normal" }));
  assert.equal(top(parentOf(stretched, "段落の文")), 16);
  // 中身の高さのまま真ん中に置いた子（align-items: center）は、真ん中のまま。
  const middle = section(row([photo, words("段落の文", 70, 30, 200)], { "align-items": "center" }));
  assert.equal(props(parentOf(middle, "段落の文")).alignment, undefined);
});

test("左右に同じ margin を取った 1 行の引用は、真ん中に寄せずに字下げのままにする", () => {
  const body = section(box({ children: [words("前の文", 0, 0, 390), words("短い引用", 40, 36, 310, { margin: "16px 40px", "margin-left": "40px", "margin-right": "40px" }), words("後の文", 0, 72, 390)] }));
  const parent = parentOf(body, "短い引用");
  assert.deepEqual([(props(parent).padding as JsonObject).horizontal, props(parent).alignment, props(parent).width], [40, undefined, "fill"]);
  // 決めた幅を margin: 0 auto で真ん中に置いた箱は、真ん中のまま。
  const auto = section(box({ children: [words("前の文", 0, 0, 390), words("箱の文", 95, 36, 200, { "margin-left": "95px", "margin-right": "95px" }, { written: { width: "fixed" } })] }));
  assert.ok(trail(auto, "箱の文").some((node) => props(node).alignment === "center"));
});

test("見出しの文と、右の float（もっと見る）は、文が残りを取る横並びにする", () => {
  const more = words("もっと見る", 320, 0, 70, { float: "right", display: "block" }, { tag: "span", name: "span" });
  const text = words("おすすめ", 0, 0, 56, { display: "inline" }, { tag: "#text", name: "#text", kind: "#text" });
  const line = parentOf(section(box({ children: [text, more], height: 20 })), "もっと見る");
  assert.equal(line?.type, "row");
  assert.deepEqual(kids(line).map((node) => props(node).text), ["おすすめ", "もっと見る"]);
  assert.equal(props(kids(line)[0]).width, "fill");
  // 文字の中の要素が挟まっていても、行の中身をまとめて残りを取らせる。
  const size = words("サイズ", 60, 0, 42, { display: "inline" }, { tag: "span", name: "span" });
  const [group, price] = flowBesideFloats(box({ children: [text, size, more], height: 20 })).children[0]!.children;
  assert.deepEqual([group!.children.map((c) => c.text), group!.width, price!.text], [["おすすめ", "サイズ"], 320, "もっと見る"]);
  // 何行にも折れて float に回り込む文は、横並びにできない。
  const long = { ...text, width: 390, height: 60, textLines: 3 };
  assert.equal(flowBesideFloats(box({ children: [long, more], height: 60 })).children[0], long);
});

test("最小の高さを取った 1 行の商品名は、その高さを minHeight で残す", () => {
  const name = words("短い名前", 0, 0, 390, { "min-height": "40px" }, { height: 40 });
  assert.equal(props(trail(section(box({ children: [name, words("¥900", 0, 40, 390)] })), "短い名前").at(-1)).minHeight, 40);
  // 文字が埋めていれば書かない。
  const full = words("2 行の名前", 0, 0, 390, { "min-height": "40px" }, { height: 40, textLines: 2 });
  assert.equal(props(trail(section(box({ children: [full, words("¥900", 0, 40, 390)] })), "2 行の名前").at(-1)).minHeight, undefined);
});

test("真ん中寄せの中でも、flex の箱の 1 行の文字は先頭に置く", () => {
  const body = section(box({ style: { display: "block", "text-align": "center" }, height: 40, children: [words("左の文", 0, 0, 390, { display: "flex", "align-items": "center", "text-align": "center", "background-color": "rgb(230, 230, 230)" }, { height: 40 })] }));
  assert.ok(trail(body, "左の文").every((node) => props(node).textAlign !== "center" && props(node).alignment !== "center" && props(node).alignment !== "top"));
});

test("横並びの先頭の子の margin-left は、並びの左の余白にする", () => {
  const cells = [words("先頭", 20, 0, 28, { "margin-left": "20px" }), words("次", 56, 0, 14, { "margin-left": "8px" })];
  assert.equal((props(parentOf(section(row(cells, {}, { height: 20 })), "先頭")).padding as JsonObject).start, 20);
  // 左右に同じ余った幅（margin: auto の真ん中寄せ）は余白にしない。
  const middle = [words("先頭", 50, 0, 145, { "margin-left": "50px" }), words("次", 195, 0, 145, { "margin-right": "50px" })];
  assert.equal(((props(parentOf(section(row(middle, {}, { height: 20 })), "先頭")).padding ?? {}) as JsonObject).start, undefined);
});

test("見出しの左右の線（flex: 1）は、等分に残りを取る", () => {
  const line = (x: number, width: number): SnapshotBox => box({ tag: "span", name: "線", x, y: 10, width, height: 1, style: { display: "block", "flex-grow": "1", "background-color": "rgb(150, 150, 150)" } });
  const row2 = (left: number): SnapshotBox => row([line(0, left), words("見出し", left + 8, 0, 42), line(left + 58, 332 - left)], { "align-items": "center", "column-gap": "8px" }, { height: 20 });
  const widths = (node: JsonObject | undefined): unknown[] => kids(node).map((k) => props(k).width);
  assert.deepEqual(widths(parentOf(section(row2(166)), "見出し")), ["fill", undefined, "fill"]);
  // 幅が違えば（中身の幅も足して分けた子）、描いた幅のまま。
  assert.notEqual(widths(parentOf(section(row2(100)), "見出し"))[0], "fill");
});

test("左右に同じ余白を書いた箱は残りいっぱいにし、幅を決めて margin: 0 auto で置いた箱は真ん中に置く", () => {
  const card = (side: number, written: SnapshotBox["written"]): JsonObject => {
    const style = { display: "block", "margin-left": `${side}px`, "margin-right": `${side}px`, "background-color": "rgb(230, 230, 230)" };
    const inside = box({ name: "箱", x: side, y: 30, width: 390 - side * 2, height: 40, style, written, children: [words("箱の文", side, 30, 390 - side * 2), words("次の文", side, 50, 390 - side * 2)] });
    return section(box({ children: [words("前の文", 0, 0, 390), inside] }));
  };
  const spread = trail(card(20, { inset: true }), "箱の文");
  assert.deepEqual([props(spread.at(-2)).width, props(spread.at(-3)).padding], ["fill", { horizontal: 20 }]);
  const held = trail(card(75, { width: "fixed", centered: true }), "箱の文");
  assert.deepEqual([props(held.at(-2)).width, props(held.at(-3)).alignment], [240, "center"]);
  // 決めた幅の箱だけの節も、描いた位置の余白でなく、真ん中寄せにする。
  const alone = box({ name: "箱", x: 75, width: 240, height: 40, style: { display: "block", "margin-left": "75px", "margin-right": "75px" }, written: { width: "fixed", centered: true }, children: [words("箱の文", 75, 0, 240), words("次の文", 75, 20, 240)] });
  assert.ok(trail(section(box({ height: 40, children: [alone] })), "箱の文").some((node) => props(node).alignment === "center"));
});

test("横並びの中の、CSS で幅を決めた短い文字（お知らせの日付）は、その幅のまま", () => {
  const news = (written: SnapshotBox["written"]): JsonObject => section(row([words("12/24", 0, 0, 90, {}, { written, textWidth: 34 }), words("お知らせの題", 102, 0, 288, { "flex-grow": "1" })], { "column-gap": "12px" }, { height: 20 }));
  assert.equal(props(trail(news({ width: "fixed" }), "12/24").at(-1)).width, 90);
  assert.equal(props(trail(news(undefined), "12/24").at(-1)).width, undefined);
});

test("子が 2 つの行で margin-left: auto の子は、残りを取る空きで終わりへ離す", () => {
  const line = parentOf(section(row([words("値段", 0, 0, 28), words("在庫あり", 334, 0, 56, { "margin-left": "298px" })], { "column-gap": "8px" }, { height: 20 })), "値段");
  assert.deepEqual([kids(line).length, props(line).spacing, props(kids(line)[1]).width], [3, 8, "fill"]);
  // 狭い空き（書いた余白）は、今までどおり間隔。
  const near = parentOf(section(row([words("値段", 0, 0, 324), words("在庫", 362, 0, 28, { "margin-left": "30px" })], { "column-gap": "8px" }, { height: 20 })), "値段");
  assert.equal(kids(near).length, 2);
});
