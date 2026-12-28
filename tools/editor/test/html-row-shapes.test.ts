// LP のフッター・棚・タブによくある並びの前処理：インラインのリンクの箱、絵より小さい箱、float の棚、縦の線、ずれた行。
import assert from "node:assert/strict";
import { test } from "node:test";
import { splitRows } from "../src/html-geometry.ts";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";
import { splitSideLines } from "../src/html-side-lines.ts";
import { growIconBoxes, growInlineBoxes, growZeroBoxes } from "../src/html-zero-box.ts";
import { evenInline } from "../src/html-min-size.ts";
import { plainBox as box } from "./html-page.ts";

const text = (t: string, x: number, y: number, width: number, style: SnapshotBox["style"] = {}): SnapshotBox => box({ kind: "text", tag: "span", name: "span", text: t, x, y, width, height: 20, style: { "font-size": "14px", "line-height": "20px", ...style } });
const rect = (b: SnapshotBox): number[] => [b.x, b.y, b.width, b.height];

test("写真だけを包むインラインのリンクは、写真の範囲になる。字を含むリンクはそのまま", () => {
  const photo = box({ tag: "img", name: "img", y: 10, height: 200, src: "https://example.com/a.jpg" });
  const link = box({ tag: "a", name: "a", y: 190, height: 18, width: 390, style: { display: "inline" }, children: [photo] });
  assert.deepEqual(rect(growInlineBoxes(box({ children: [link] })).children[0]!), [0, 10, 390, 200]);
  const words = { ...link, children: [photo, box({ kind: "#text", tag: "#text", name: "文字", text: "見る", y: 190, height: 18, width: 30 })] };
  assert.equal(growInlineBoxes(box({ children: [words] })).children[0], words);
});

const icon = (x: number, width: number): SnapshotBox => box({ tag: "svg", name: "svg", svg: "<svg/>", x, y: 12, width, height: 24 });
const share = (anchor: Partial<SnapshotBox> = {}): SnapshotBox =>
  box({ tag: "li", name: "li", x: 0, width: 40, height: 48, style: { display: "inline-flex", "padding-left": "16px", "padding-right": "16px", "padding-top": "16px", "padding-bottom": "16px" }, children: [box({ tag: "a", name: "a", x: 16, y: 16, width: 8, height: 16, style: { display: "flex" }, children: [icon(8, 24)], ...anchor })] });

test("絵より小さいリンクの箱は絵の大きさになり、はみ出した分は親の余白から引く", () => {
  const li = growIconBoxes(box({ children: [share()] })).children[0]!;
  assert.deepEqual(rect(li.children[0]!), [8, 12, 24, 24]);
  assert.deepEqual([li.style["padding-left"], li.style["padding-right"], li.style["padding-top"], li.style["padding-bottom"]], ["8px", "8px", "12px", "12px"]);
});

test("片側だけにはみ出す絵・地のある箱・切り取る箱は広げない", () => {
  for (const anchor of [{ children: [icon(16, 24)] }, { style: { display: "flex", "background-color": "rgb(0, 0, 0)" } }, { style: { display: "flex", "overflow-x": "hidden", "overflow-y": "hidden" } }]) {
    const li = share(anchor);
    assert.equal(growIconBoxes(box({ children: [li] })).children[0], li);
  }
});

const shelf = (float: string | undefined): SnapshotBox =>
  box({ tag: "ul", name: "ul", y: 20, height: 0, children: [0, 130].map((x) => box({ tag: "li", name: "li", x, y: 20, width: 120, height: 200, style: float === undefined ? {} : { float } })) });

test("float の子だけの高さ 0 の棚は、親が場所を取っていれば子の高さになる", () => {
  assert.equal(growZeroBoxes(box({ y: 20, height: 230, children: [shelf("left")] })).children[0]!.height, 200);
  assert.equal(growZeroBoxes(box({ y: 20, height: 0.4, children: [shelf("left")] })).children[0]!.height, 0); // 親も数えていない
  assert.equal(growZeroBoxes(box({ y: 20, height: 230, children: [shelf(undefined)] })).children[0]!.height, 0);
});

test("右の辺だけの線は、中身の右に置いた細い箱になる。リンクは外の箱が持つ", () => {
  const link = { ...text("規約", 0, 0, 60, { "border-right-width": "1px", "border-right-style": "solid", "border-right-color": "rgb(1, 2, 3)", "padding-right": "8px", "margin-right": "8px" }), href: "/terms" };
  const out = splitSideLines(box({ children: [link] })).children[0]!;
  assert.deepEqual(out.children.map((c) => [c.x, c.width, c.style["background-color"]]), [[0, 59, undefined], [59, 1, "rgb(1, 2, 3)"]]);
  assert.deepEqual([out.href, out.children[0]!.href, out.style["margin-right"], out.children[0]!.style["margin-right"]], ["/terms", undefined, "8px", undefined]);
  assert.equal(out.children[0]!.style["border-right-width"], undefined);
});

test("上下にも線がある・角が丸い・点線・高すぎる枠の縦の線は、今までどおり", () => {
  const right = { "border-right-width": "1px", "border-right-style": "solid", "border-right-color": "rgb(1, 2, 3)" };
  const cases: Partial<SnapshotBox>[] = [
    { style: { ...right, "border-top-width": "1px", "border-top-style": "solid" } },
    { style: { ...right, "border-top-left-radius": "4px" } },
    { style: { ...right, "border-right-style": "dotted" } },
    { style: right, height: 401 },
  ];
  for (const partial of cases) {
    const child = box(partial);
    assert.equal(splitSideLines(box({ children: [child] })).children[0], child);
  }
  assert.notEqual(splitSideLines(box({ children: [box({ style: right, height: 400 })] })).children[0]!.children.length, 0);
});

test("2 行に折れて上へずれたタブは同じ行、本当に上の行にある札は別の行", () => {
  const tab = (x: number, y: number): { box: SnapshotBox } => ({ box: box({ x, y, width: 70, height: 19 }) });
  assert.equal(splitRows([tab(0, 20), tab(80, 20), tab(160, 3)]).length, 1);
  assert.equal(splitRows([tab(160, 3), tab(0, 20), tab(80, 20)]).length, 2); // 先に書いた右の札 → 折り返した次の行
  assert.equal(splitRows([tab(0, 20), tab(80, 20), tab(160, 1)]).length, 2); // 重ならない
});

test("同じ幅に決めて並べた inline-block のタブは描いた幅に決める", () => {
  const tab = (t: string, x: number, textWidth: number, width = 74): SnapshotBox => ({ ...text(t, x, 0, width, { display: "inline-block", "text-align": "center" }), textWidth });
  const row = box({ height: 20, style: { "text-align": "center" }, children: [tab("ALL", 70, 20), tab("アウター", 158, 44), tab("トップス", 246, 44)] });
  assert.ok(row.children.every((k) => evenInline(k, row)));
  const loose = box({ children: [tab("ALL", 0, 20, 20), tab("アウター", 30, 44, 44)] });
  assert.ok(!loose.children.some((k) => evenInline(k, loose)));
  const { document } = htmlToDocument(box({ tag: "body", name: "body", height: 800, viewportWidth: 390, viewportHeight: 800, children: [row] }));
  assert.equal([...JSON.stringify(document).matchAll(/"width":74\b/g)].length, 3);
});
