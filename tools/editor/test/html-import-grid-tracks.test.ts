// grid の列（トラック）の読み方（html-grid.ts）。LP の「クーポンの期限 10/4（日） 本日まで ［登録する］」の行は、
// justify-content: center で中身なりの列を真ん中に寄せた grid。取り込みは列の寄せを読まずに左に寄せ、セルを描いた幅に固めていた。
import assert from "node:assert/strict";
import { test } from "node:test";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";
import { fillTracks, gridAlign, gridAreaWidth, gridTracks, hugsInGrid, overflowingGrid, packedGrid, packedInset } from "../src/html-grid.ts";
import type { FigmaNode } from "../src/layout-tree.ts";
import type { JsonObject } from "../src/json.ts";
import { body, box } from "./html-page.ts";
import { objects, props } from "./node-paths.ts";

const label = (t: string, x: number, y: number, width: number): SnapshotBox =>
  box({ kind: "text", tag: "span", name: "span", text: t, x, y, width, height: 16, style: { display: "block", "font-size": "12px", "line-height": "15.6px" } });
const grid = (x: number, width: number, columns: string, children: SnapshotBox[], extra: Record<string, string> = {}): SnapshotBox =>
  box({ name: "div.grid", x, y: 0, width, height: 44, style: { display: "grid", "grid-template-columns": columns, ...extra } as SnapshotBox["style"], children });

const textNode = (document: unknown, t: string): JsonObject | undefined => objects(document).find((n) => n.type === "text" && props(n).text === t);

// 「期限」の行：外の grid（中身の幅 338、列 101＋20＋130＝251 を真ん中に寄せる）の左のセルが、2 列の小さな grid。
function deadlineRow(): SnapshotBox {
  const inner = grid(69, 101, "52.36px 42.69px", [label("クーポンの期限", 69, 0, 101), label("10/4（日）", 69, 18, 52.36), label("本日まで", 128, 18, 42.69)], { "column-gap": "6px" });
  inner.height = 33;
  const button = box({ kind: "text", tag: "a", name: "a.cta", text: "登録する", x: 191, y: 0, width: 130, height: 44, style: { display: "block", "background-color": "rgb(196, 18, 58)", "padding-left": "28px", "padding-right": "28px", "font-size": "17px" } });
  return grid(10, 370, "101px 130px", [inner, button], { "justify-content": "center", "column-gap": "20px", "padding-left": "16px", "padding-right": "16px" });
}

test("計算済みの grid-template-columns の列の幅を読む（線の名前は外す、px でなければ null）", () => {
  assert.deepEqual(gridTracks(grid(0, 300, "[lead] 220.5px [badge] 108px", [])), [220.5, 108]);
  assert.equal(gridTracks(grid(0, 300, "none", [])), null);
  assert.equal(gridTracks(grid(0, 300, "subgrid", [])), null);
  assert.equal(gridTracks(box({ style: { display: "grid" } })), null);
});

test("列の組が中身の幅より狭く、center・end で寄せた grid だけ「中身なりの列」とみなす", () => {
  assert.equal(packedGrid(grid(0, 300, "100px 100px", [], { "justify-content": "center" })), true);
  assert.equal(packedGrid(grid(0, 300, "100px 100px", [], { "justify-content": "end" })), true);
  // 寄せない（start・normal）・両端に配る（space-*）・幅いっぱい（1fr）は今のまま。
  assert.equal(packedGrid(grid(0, 300, "100px 100px", [], { "justify-content": "start" })), false);
  assert.equal(packedGrid(grid(0, 300, "100px 100px", [], { "justify-content": "space-between" })), false);
  assert.equal(packedGrid(grid(0, 300, "150px 150px", [], { "justify-content": "center" })), false);
  assert.equal(packedGrid(box({ width: 300, style: { display: "flex", "justify-content": "center" } })), false);
});

test("列の組の空きは丸めの許し（1.5px）の境目で分かれる", () => {
  // 中身の幅 300 に列 298.5（空き 1.5）は寄せていない、298.4（空き 1.6）は寄せている。
  assert.equal(packedGrid(grid(0, 300, "298.5px", [], { "justify-content": "center" })), false);
  assert.equal(packedGrid(grid(0, 300, "298.4px", [], { "justify-content": "center" })), true);
});

test("セルの列の領域は、左の端と右の端が入る列から決める（隣の列の頭にちょうど届く右の端は入れない）", () => {
  const g = grid(33, 324, "274.078px 49.9219px", [], { "justify-content": "space-between" });
  assert.ok(Math.abs(gridAreaWidth({ x: 33, y: 0, width: 274.08, height: 19 }, g)! - 274.078) < 0.01);
  assert.ok(Math.abs(gridAreaWidth({ x: 307.08, y: 0, width: 49.92, height: 19 }, g)! - 49.92) < 0.01);
  assert.ok(Math.abs(gridAreaWidth({ x: 33, y: 0, width: 324, height: 19 }, g)! - 324) < 0.01);
  // 列の組を真ん中に寄せた grid は、寄せた分だけ列が右にずれる。
  const centered = grid(0, 300, "100px", [], { "justify-content": "center" });
  assert.equal(gridAreaWidth({ x: 100, y: 0, width: 100, height: 10 }, centered), 100);
  // 列が読めない・列より左のセルは null。
  assert.equal(gridAreaWidth({ x: 0, y: 0, width: 10, height: 10 }, grid(0, 300, "none", [])), null);
  assert.equal(gridAreaWidth({ x: -50, y: 0, width: 10, height: 10 }, grid(0, 300, "100px", [])), null);
});

test("列の領域より狭いセル（justify-self で寄せた札）は中身に合わせ、列いっぱいのセルは今のまま", () => {
  const g = grid(29, 333, "220.594px 108px", [], { "column-gap": "4px" });
  assert.equal(hugsInGrid({ x: 29, y: 0, width: 95.95, height: 27 }, g, null), true);
  assert.equal(hugsInGrid({ x: 29, y: 0, width: 220.594, height: 27 }, g, null), false);
  assert.equal(hugsInGrid({ x: 29, y: 0, width: 219.2, height: 27 }, g, null), false);
});

test("寄せた grid のセルになった、ちょうど中身なりの grid のセルも中身に合わせる", () => {
  const row = deadlineRow();
  const inner = row.children[0]!;
  assert.equal(hugsInGrid(inner.children[1]!, inner, row), true);
  assert.equal(hugsInGrid(inner.children[1]!, inner, null), false);
});

test("grid の行の揃えは、justify-content が center・end で、そこに描かれているときだけ", () => {
  const row = deadlineRow();
  assert.equal(gridAlign(row.children, row), "CENTER");
  assert.equal(gridAlign([{ x: 26, y: 0, width: 251, height: 44 }], row), "MIN");
  assert.equal(gridAlign([], row), "MIN");
  const end = grid(0, 300, "100px", [], { "justify-content": "end" });
  assert.equal(gridAlign([{ x: 200, y: 0, width: 100, height: 10 }], end), "MAX");
});

test("真ん中に寄せた期限の行は、真ん中に並べ、文字のセルを描いた幅に固めない", () => {
  const { document } = htmlToDocument(body([deadlineRow()]));
  const date = textNode(document, "10/4（日）");
  const today = textNode(document, "本日まで");
  assert.ok(date !== undefined && today !== undefined, JSON.stringify(document));
  assert.equal(props(date).width, undefined, JSON.stringify(date));
  assert.equal(props(today).width, undefined, JSON.stringify(today));
  // 真ん中に寄せた横並びは、両側に spacer を置いた row になる。
  const centered = objects(document).find((n) => n.type === "row" && Array.isArray(n.children) && (n.children as JsonObject[]).length === 3 && (n.children as JsonObject[])[0]!.type === "spacer" && (n.children as JsonObject[])[2]!.type === "spacer");
  assert.ok(centered !== undefined && objects(centered).find((n) => props(n).text === "登録する") !== undefined, JSON.stringify(document));
});

test("両端に配る grid（space-between）は今までどおり、左を列の幅に固め右の端まで届くセルに残りを取らせる", () => {
  const card = grid(16, 358, "274.078px 49.9219px", [label("example.org", 33, 0, 274.078), label("8 か月前", 307.08, 0, 49.92)], { "justify-content": "space-between", "padding-left": "16px", "padding-right": "16px" });
  card.x = 16;
  const { document } = htmlToDocument(body([card]));
  assert.equal(props(textNode(document, "example.org")).width, 274.08);
  assert.equal(props(textNode(document, "8 か月前")).width, "fill");
});

test("何行もある寄せた grid は列の幅に固めて左から並べ、列の組までの空きを余白にする（最後の短い行も列がそろう）", () => {
  const cell = (t: string, x: number, y: number): SnapshotBox => label(t, x, y, 100);
  const g = grid(0, 390, "100px 100px 100px", [cell("一つ目", 45, 0), cell("二つ目", 145, 0), cell("三つ目", 245, 0), cell("四つ目", 45, 20)], { "justify-content": "center" });
  g.height = 36;
  const { document } = htmlToDocument(body([g]));
  for (const t of ["一つ目", "二つ目", "四つ目"]) assert.equal(props(textNode(document, t)).width, 100, t);
  const column = objects(document).find((n) => n.type === "column" && objects(n).find((d) => props(d).text === "四つ目") !== undefined && Array.isArray(n.children) && (n.children as JsonObject[]).length === 2);
  assert.deepEqual(props(column).padding, { start: 45 }, JSON.stringify(column));
  assert.equal(objects(document).find((n) => n.type === "spacer"), undefined);
});

test("左右に margin のあるセルは、列の領域より狭くても列いっぱい（1fr 1fr の等分のまま）", () => {
  const card = (t: string, x: number, y: number): SnapshotBox => ({ ...label(t, x, y, 187), style: { display: "block", "font-size": "12px", "margin-left": "4px", "margin-right": "4px" } });
  const g = grid(0, 390, "195px 195px", [card("左上", 4, 0), card("右上", 199, 0), card("左下", 4, 20), card("右下", 199, 20)]);
  g.height = 36;
  const { document } = htmlToDocument(body([g]));
  for (const t of ["左上", "右上", "左下", "右下"]) assert.equal(props(textNode(document, t)).width, "fill", t);
});

test("Chromium の flow-end も右へ寄せた grid とみなす", () => {
  assert.equal(packedGrid(grid(0, 300, "100px", [], { "justify-content": "flow-end" })), true);
  assert.equal(gridAreaWidth({ x: 200, y: 0, width: 100, height: 10 }, grid(0, 300, "100px", [], { "justify-content": "flow-end" })), 100);
});

test("1 行の寄せた grid のセル（ボタン）は中身に合わせ、描いた幅に固めない", () => {
  const { document } = htmlToDocument(body([deadlineRow()]));
  const cta = objects(document).find((n) => n.type === "column" && objects(n).find((d) => props(d).text === "登録する") !== undefined && objects(n).find((d) => props(d).text === "10/4（日）") === undefined);
  assert.ok(cta !== undefined, JSON.stringify(document));
  assert.equal(props(cta).width, undefined, JSON.stringify(cta));
});

test("列の組の左の端は、左の余白・枠線と寄せた分から決める", () => {
  // 中身の幅 280（余白 10＋枠線 0 の左右）に列 100 を真ん中に寄せる：列は x = 10 + 90 = 100 から。
  const centered = grid(0, 300, "100px", [], { "justify-content": "center", "padding-left": "10px", "padding-right": "10px" });
  assert.equal(gridAreaWidth({ x: 100, y: 0, width: 100, height: 10 }, centered), 100);
  assert.equal(gridAreaWidth({ x: 80, y: 0, width: 100, height: 10 }, centered), null);
  // 右へ寄せる：列は x = 10 + 180 = 190 から。列の頭に置いた狭い札は中身なり。
  const end = grid(0, 300, "100px", [], { "justify-content": "end", "padding-left": "10px", "padding-right": "10px" });
  assert.equal(gridAreaWidth({ x: 190, y: 0, width: 100, height: 10 }, end), 100);
  assert.equal(gridAreaWidth({ x: 10, y: 0, width: 100, height: 10 }, end), null);
  assert.equal(hugsInGrid({ x: 190, y: 0, width: 60, height: 10 }, end, null), true);
});

test("何行もある寄せた grid の左の空きは、左の余白を除いた分", () => {
  const g = grid(0, 390, "100px 100px", [], { "justify-content": "center", "padding-left": "20px", "padding-right": "20px" });
  // 中身の幅 350、列の組 200 → 空き 150 の半分 75。
  assert.equal(packedInset(g), 75);
  // 左右の枠線 2px も除く：中身の幅 346、空き 146 の半分 73。
  assert.equal(packedInset(grid(0, 390, "100px 100px", [], { "justify-content": "center", "padding-left": "20px", "padding-right": "20px", "border-left-width": "2px", "border-left-style": "solid", "border-right-width": "2px", "border-right-style": "solid" })), 73);
  assert.equal(packedInset(grid(0, 390, "100px 100px", [], { "justify-content": "start" })), 0);
  assert.equal(packedInset(grid(0, 390, "none", [], { "justify-content": "center" })), 0);
});

test("列の幅の合計が枠より 8px を超えて広い grid だけを、はみ出す grid とみなす", () => {
  const columns = (n: number, w: number): string => Array.from({ length: n }, () => `${w}px`).join(" ");
  assert.equal(overflowingGrid(grid(20, 351, columns(8, 72.8), [], { "column-gap": "10px" })), true);
  // 4 列 × 80 + 3 × 10 = 350（中身 351 に収まる）、8px までのはみ出しは今までどおり。
  assert.equal(overflowingGrid(grid(20, 351, columns(4, 80), [], { "column-gap": "10px" })), false);
  assert.equal(overflowingGrid(grid(20, 351, columns(4, 82), [], { "column-gap": "10px" })), false);
  assert.equal(overflowingGrid(grid(20, 351, columns(4, 82.5), [], { "column-gap": "10px" })), true);
  assert.equal(overflowingGrid(grid(20, 351, columns(1, 900), [])), false, "1 列は対象外");
  assert.equal(overflowingGrid(box({ width: 351, style: { display: "block", "grid-template-columns": columns(8, 72.8) } })), false, "grid でない");
});

test("列が枠の右へはみ出す何行もの grid（縦に詰めたアイコンの棚）は、セルを描いた幅のまま横の scroll にする", () => {
  // 3 行 × 8 列。列は上から下へ並ぶ（grid-auto-flow: column）。中身は 351px、列の合計は 8 × 72.8 + 7 × 10 = 652.4px。
  const cells: SnapshotBox[] = [];
  for (let c = 0; c < 8; c++) for (let r = 0; r < 3; r++) cells.push(box({ tag: "li", name: "li", x: 20 + c * 82.8, y: r * 123, width: 72.8, height: 113, style: { display: "block", "text-align": "center" }, children: [label(`札${c}-${r}`, 20 + c * 82.8, r * 123 + 98, 72.8)] }));
  const shelf = box({ tag: "ul", name: "ul", x: 20, y: 0, width: 351, height: 368, style: { display: "grid", "grid-template-columns": Array.from({ length: 8 }, () => "72.8px").join(" "), "column-gap": "10px", "row-gap": "10px" } as SnapshotBox["style"], children: cells });
  const document = htmlToDocument(body([box({ height: 368, style: { display: "block", "padding-left": "20px", "padding-right": "19px" }, children: [shelf] })])).document;
  const scroll = objects(document).find((n) => n.type === "scroll" && props(n).axis === "horizontal");
  assert.ok(scroll !== undefined, JSON.stringify(document));
  const cell = objects(scroll).find((n) => n.type === "column" && props(n).width === 72.8);
  assert.ok(cell !== undefined, "セルは描いた幅のまま（枠に押し込めて縮めない）");
  const row = objects(scroll).find((n) => n.type === "row");
  assert.equal(props(row).width, undefined, "行は中身なり");
});

test("枠より広い何行もの grid（幅 440 の 2 列 × 2 行が幅 390 の枠からはみ出す）は、枠を横の scroll にして列を縮めない", () => {
  const cells: SnapshotBox[] = [];
  for (let r = 0; r < 2; r++) for (let c = 0; c < 2; c++) cells.push(box({ name: "div.item", x: 15 + c * 220, y: r * 180, width: 220, height: 179, children: [label(`記事${r}${c}`, 20 + c * 220, r * 180 + 150, 205)] }));
  const wide = box({ name: "div.scroll", x: 15, y: 0, width: 440, height: 360, style: { display: "grid", "grid-template-columns": "220px 220px", "margin-left": "15px", "margin-right": "15px" } as SnapshotBox["style"], children: cells });
  const document = htmlToDocument(body([box({ name: "div.items", height: 360, children: [wide] })])).document;
  const scroll = objects(document).find((n) => n.type === "scroll" && props(n).axis === "horizontal");
  assert.ok(scroll !== undefined, JSON.stringify(document));
  assert.equal(objects(scroll).filter((n) => props(n).width === 220).length, 4, "どのカードも描いた幅のまま");
});

test("列より狭い子（真ん中・右に寄せたボタン）は、列の幅の枠の中で寄せる", () => {
  const cell = (t: string, x: number, width: number, style: Record<string, string> = {}): SnapshotBox => ({ ...label(t, x, 0, width), style: { display: "block", "font-size": "12px", ...style } });
  const wrapped = (x: number): { cells: JsonObject[]; own: Record<string, unknown> } => {
    const { document } = htmlToDocument(body([grid(0, 390, "191px 191px", [cell("左の列", 0, 191), cell("寄せた", x, 60)], { "column-gap": "8px" })]));
    const row = objects(document).find((n) => n.type === "row")!;
    return { cells: row.children as JsonObject[], own: props((row.children as JsonObject[])[1]) };
  };
  for (const [x, alignment] of [[199, undefined], [264.5, "center"], [330, "end"]] as const) {
    const { cells, own } = wrapped(x);
    assert.equal(cells.length, 2, `${x}: 空きの枠を挟まない`);
    assert.deepEqual([props(cells[0]).width, own.width, own.alignment], ["fill", "fill", alignment], String(x));
  }
  // どちらにも寄っていない子は、描いた左の空きを余白にする。
  assert.deepEqual(wrapped(219).own.padding, { start: 20 });
});

test("fillTracks は、1 列の grid・列の組を寄せた grid・重なる子をそのままにする", () => {
  const kid = (x: number, width: number, y = 0) => ({ box: label("子", x, y, width), node: { type: "TEXT", name: "子", width, height: 16 } as FigmaNode });
  const wraps = (tracks: string, kids: Array<ReturnType<typeof kid>>, style: Record<string, string> = {}): boolean[] => fillTracks(kids, grid(0, 390, tracks, kids.map((k) => k.box), style), () => {}).map((k, i) => k !== kids[i]);
  assert.deepEqual(wraps("195px 195px", [kid(0, 195), kid(195, 60)]), [false, true]);
  assert.deepEqual(wraps("195px 195px", [kid(0, 195), kid(195, 193.5)]), [false, false]); // 丸めの許し
  assert.deepEqual(wraps("195px 195px", [kid(0, 195), kid(195, 193)]), [false, true]);
  assert.deepEqual(wraps("390px", [kid(0, 60), kid(0, 60, 20)]), [false, false]);
  assert.deepEqual(wraps("100px 100px", [kid(95, 60), kid(195, 60)], { "justify-content": "center" }), [false, false]);
  assert.deepEqual(wraps("195px 195px", [kid(195, 60), kid(260, 60)]), [false, false]); // 同じマスに横に並んだ子
  assert.deepEqual(wraps("none", [kid(0, 60), kid(60, 60)]), [false, false]);
});

test("fr の列がある 1 行の grid は、読んだ列の決め方のとおり：fr は残り、px は描いた幅、中身なりの列は中身の幅", () => {
  const cell = (t: string, x: number, width: number, track: "fraction" | "fixed" | "content"): SnapshotBox => ({ ...label(t, x, 0, width), textLines: 1, textWidth: 16, written: { track, ...(track === "fraction" ? { width: "ratio" as const } : {}) } });
  const widths = (columns: string, cells: SnapshotBox[]): unknown[] => {
    const { document } = htmlToDocument(body([grid(0, 390, columns, cells)]));
    const row = objects(document).find((n) => n.type === "row");
    return (row!.children as JsonObject[]).map((k) => props(k).width ?? null);
  };
  assert.deepEqual(widths("24px 316px 50px", [cell("印", 0, 24, "fixed"), cell("説明", 24, 316, "fraction"), cell("¥1,200", 340, 50, "content")]), [24, "fill", null]);
  assert.deepEqual(widths("40px 310px 40px", [cell("戻る", 0, 40, "fixed"), cell("題名", 40, 310, "fraction"), cell("編集", 350, 40, "fixed")]), [40, "fill", 40]);
});

test("マスの幅の枠で包んだ 1 行の文字は中身なり。CSS で決めた幅・何行かの文字は変えない", () => {
  const wrapped = (more: Partial<SnapshotBox>): unknown => {
    const small: SnapshotBox = { ...label("見出し", 0, 0, 48), textLines: 1, textWidth: 48, ...more };
    const node = { type: "TEXT", name: "span", width: 48, height: 72, layoutSizingHorizontal: "FIXED" } as FigmaNode;
    const other = label("説明", 199, 0, 191);
    const parent = grid(0, 390, "191px 191px", [small, other], { "column-gap": "8px", "align-items": "start" });
    const [first] = fillTracks([{ box: small, node }, { box: other, node: { type: "TEXT", name: "span", width: 191, height: 72, layoutSizingHorizontal: "FIXED" } as FigmaNode }], parent, () => {});
    assert.notEqual(first!.node, node, "枠で包む");
    return node.layoutSizingHorizontal;
  };
  assert.equal(wrapped({}), "HUG");
  assert.equal(wrapped({ textLines: 2 }), "FIXED");
  assert.equal(wrapped({ written: { width: "fixed" } }), "FIXED");
});
