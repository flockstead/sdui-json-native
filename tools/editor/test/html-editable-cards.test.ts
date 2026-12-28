// 取り込んだページで、写真・文字を選べて、カードを写す・消すと並びが保たれる形になるか（html-layers.ts・html-strip.ts・html-tidy.ts・html-columns.ts）。
import assert from "node:assert/strict";
import { test } from "node:test";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";
import { withoutBlankLayers } from "../src/html-layers.ts";
import { withCardWidths } from "../src/html-strip.ts";
import { tidy } from "../src/html-tidy.ts";
import type { Json, JsonObject } from "../src/json.ts";
import { body, box } from "./html-page.ts";
import { validate } from "./schema.ts";

const node = (type: string, props: JsonObject, children?: JsonObject[], extra: JsonObject = {}): JsonObject => ({ type, props, ...(children === undefined ? {} : { children }), ...extra });
const props = (value: Json | undefined): JsonObject => ((value as JsonObject | undefined)?.props ?? {}) as JsonObject;
const kids = (value: Json | undefined): JsonObject[] => ((value as JsonObject | undefined)?.children ?? []) as JsonObject[];
const all = (value: JsonObject): JsonObject[] => [value, ...kids(value).flatMap(all)];

const photo = node("image", { url: "a.jpg", height: 300, width: "fill" });
const words = (text: string, more: JsonObject = {}): JsonObject => node("text", { text, ...more });

test("写真の上の、何も描かない空の層は外す。写真だけが残れば、包みも外す", () => {
  const over = (layer: JsonObject, stack: JsonObject = { width: "fill" }) => tidy(node("stack", stack, [photo, layer]));
  assert.deepEqual(over(node("column", { width: "fill", height: 300 })), photo);
  assert.deepEqual(over(node("column", { width: "fill", height: 300 }), { width: "fill", height: 300, alignment: "center" }), photo);
  assert.deepEqual(over(node("stack", { width: "fill", height: "fill" }, [])), photo);
  assert.deepEqual(over(node("column", { width: "fill", height: 300, background: "#000000", opacity: 0 })), photo, "閉じている窓の幕");
});

test("見える層・押せる層・中身のある層と、枠の大きさを決めている層は残す", () => {
  const kept = (layer: JsonObject, stack: JsonObject = { width: "fill" }, back: JsonObject = photo) => {
    const before = node("stack", stack, [back, layer]);
    assert.equal(withoutBlankLayers(before), before, JSON.stringify(layer));
  };
  kept(node("column", { width: "fill", height: 300, background: "#00000066" }));
  kept(node("column", { width: "fill", height: 300, border: { color: "#000000" } }));
  kept(node("column", { width: "fill", height: 300 }, undefined, { onTap: { type: "back" } }));
  kept(node("column", { width: "fill", height: 300 }, [words("春")]));
  // 高さ・幅の境：写真より高い層・写真に無い幅の層は、外すと枠が縮む。
  kept(node("column", { width: "fill", height: 302 }));
  assert.equal(kids(withoutBlankLayers(node("stack", { width: "fill" }, [photo, node("column", { height: 301 })]))).length, 1);
  assert.equal(kids(withoutBlankLayers(node("stack", { height: 302 }, [photo, node("column", { width: "fill", height: 302 })]))).length, 1, "枠の高さが決まっている");
  kept(node("column", { width: 200, height: 10 }), {});
  kept(node("column", { height: 40 }), {}, words("高さの分からない文字"));
  kept(node("column", { padding: { horizontal: 100, vertical: 50 } }), {}, words("短い文字"));
  kept(node("column", { width: "fill", aspectRatio: 1 }));
  kept(node("column", { height: 300 }), {}, node("column", { maxHeight: 100 }, [photo]));
  // 空の層しか無ければ、1 つは残す。
  assert.equal(kids(withoutBlankLayers(node("stack", {}, [node("column", {}), node("column", {})]))).length, 1);
});

test("枠の高さは、中に積んだ部品の高さと余白・間から数える", () => {
  const stacked = node("column", { padding: { top: 10, vertical: 5 }, spacing: 8 }, [photo, node("row", { minHeight: 40 })]);
  // 辺ごとの余白は vertical より勝つ（仕様 12 節）。
  const size = 300 + 40 + 8 + 15;
  assert.equal(kids(withoutBlankLayers(node("stack", {}, [stacked, node("column", { height: size + 1 })]))).length, 1);
  assert.equal(kids(withoutBlankLayers(node("stack", {}, [stacked, node("column", { height: size + 2 })]))).length, 2);
});

const strip = (inner: JsonObject): JsonObject => node("scroll", { axis: "horizontal", width: "fill" }, [inner]);
const cards = (count: number, more: JsonObject = {}): JsonObject[] => Array.from({ length: count }, () => node("column", { width: "fill", ...more }, [photo]));

test("横に送る帯は、描いた幅をカードに書き、帯の幅を中身なりにする（1 枚足しても、ほかのカードが細くならない）", () => {
  const drawn = (scroll: JsonObject): { row: JsonObject; widths: Json[] } => {
    const row = all(withCardWidths(scroll)).find((n) => n.type === "row")!;
    return { row, widths: kids(row).map((n) => props(n).width ?? null) };
  };
  const plain = drawn(strip(node("row", { width: 652, spacing: 16, padding: { horizontal: 10 }, alignment: "start" }, cards(4))));
  assert.deepEqual(plain.widths, [146, 146, 146, 146]);
  assert.deepEqual(props(plain.row), { spacing: 16, padding: { horizontal: 10 }, alignment: "start" });
  const wrapped = drawn(strip(node("column", { width: 320, padding: { start: 20 } }, [node("row", { width: "fill" }, cards(3))])));
  assert.deepEqual([wrapped.widths, props(wrapped.row).width], [[100, 100, 100], undefined]);
  assert.deepEqual(drawn(strip(node("row", { width: 500 }, [node("column", { width: 200 }), ...cards(2)]))).widths, [200, 150, 150], "幅を決めたカードは、そのまま");
  const long = drawn(strip(node("row", { width: 10000 }, cards(3, { width: 260 }))));
  assert.deepEqual([long.widths, props(long.row).width], [[260, 260, 260], undefined], "帯だけが長く、後ろが空いていた");
});

test("2 段の帯は、段ごとに決める。どれかの段が帯でなければ変えない", () => {
  const two = (second: JsonObject) => strip(node("column", { width: 300, spacing: 8 }, [node("row", { width: "fill" }, cards(3)), second]));
  const [first, second] = all(withCardWidths(two(node("row", { width: "fill" }, cards(2))))).filter((n) => n.type === "row");
  assert.deepEqual([kids(first).map((n) => props(n).width), kids(second).map((n) => props(n).width)], [[100, 100, 100], [150, 150]]);
  const mixed = two(words("見出し"));
  assert.equal(withCardWidths(mixed), mixed);
});

test("幅の決まらない帯・幅の決まらない子の混じる帯・縦の scroll は変えない", () => {
  const same = (scroll: JsonObject) => assert.equal(withCardWidths(scroll), scroll, JSON.stringify(scroll));
  same(strip(node("row", { width: "fill" }, cards(3))));
  same(strip(node("row", {}, cards(3))));
  same(strip(node("row", { width: 300 }, [node("column", {}), ...cards(2)])));
  same(strip(node("row", { width: 300 }, cards(3, { weight: 2 }))));
  same(strip(node("row", { width: 300, wrap: true }, cards(3))));
  same(strip(node("row", { width: 16, spacing: 16 }, cards(2))));
  same(strip(node("row", { width: 300 }, cards(1))));
  same(strip(photo));
  same(strip(node("row", { width: 600, background: "#EEEEEE" }, cards(3, { width: 150 }))));
  same(strip(node("column", { width: 390, alignment: "center" }, [node("row", { width: "fill" }, cards(2, { width: 100 }))])));
  same(node("scroll", {}, [node("row", { width: 300 }, cards(3))]));
});

test("文字の幅で決めた見出しの枠は、中身なりにする（長くしても切れない）", () => {
  const line = { maxLines: 1, minimumScaleFactor: 0.7, width: "fill" };
  const label = (parent: JsonObject, texts: JsonObject[], more: JsonObject = {}) => kids(tidy(node("column", { width: "fill", ...parent }, [node("column", { width: 116.58, ...more }, texts), photo])))[0];
  const start = label({}, [words("新着の商品", line), words("すべて見る", { maxLines: 1, width: "fill" })], { spacing: 4 });
  assert.deepEqual([props(start), kids(start).map((n) => props(n).width)], [{ spacing: 4 }, [undefined, undefined]]);
  assert.equal(props(label({ alignment: "center" }, [words("❤️ 冬のセール", { ...line, textAlign: "center" }), words("本日まで", { ...line, textAlign: "center" })])).alignment, "center");
  const width = (parent: JsonObject, texts: JsonObject[], more: JsonObject = {}) => props(label(parent, texts, more)).width;
  assert.equal(width({ alignment: "center" }, [words("左揃え", line), words("左揃え", line)]), 116.58, "真ん中に置いた左揃えの文字は、縮めると位置が変わる");
  assert.equal(width({}, [words("枠より短い文字", { maxLines: 1, width: "fill" })]), 116.58, "文字が枠を埋めていない");
  assert.equal(width({}, [words("何行かの文", { width: "fill" }), words("値段", line)]), 116.58, "折れる文字がある");
  assert.equal(width({}, [words("札", line), words("札", line)], { background: "#FF0000" }), 116.58, "地のある札");
  assert.equal(props(kids(tidy(node("column", {}, [node("column", { width: 116.58 }, [words("見出し", line), words("見出し", line)]), photo])))[0]).width, 116.58, "親の幅が中身で決まる");
});

/** 幅 358（左右 16 の余白）の枠に、幅 `width`・間 `gap`・左の空き `left` のカードを 2 列に `count` 枚。 */
function wrapping(count: number, { width, gap, left = 0, style, item = {}, last = 0 }: { width: number; gap: number; left?: number; style: SnapshotBox["style"]; item?: SnapshotBox["style"]; last?: number }): JsonObject | undefined {
  const children = Array.from({ length: count }, (_, i) => {
    const [x, y] = [16 + left + (i % 2) * (width + gap) + (i === count - 1 ? last : 0), Math.floor(i / 2) * 220];
    return box({ name: "card", x, y, width, height: 210, style: { display: "block", ...item }, children: [box({ tag: "img", name: "img", src: "https://example.com/a.jpg", x, y, width, height: 180 }), box({ kind: "text", tag: "p", name: "p", text: `商品${i}`, x, y: y + 185, width, height: 20, style: { "font-size": "14px" } })] });
  });
  const list = box({ name: "list", height: Math.ceil(count / 2) * 220 - 10, style: { "padding-left": "16px", "padding-right": "16px", ...style }, children });
  const { document } = htmlToDocument(body([list]));
  assert.deepEqual(validate(document), []);
  return all(document.body as JsonObject).find((n) => n.type === "row" && props(n).minColumnWidth !== undefined);
}

test("幅 50% などのカードを折り返す並びは、1 つの折り返す row にする（足したカードは次の行へ）", () => {
  const flex = { display: "flex", "flex-wrap": "wrap" };
  for (const count of [2, 3, 4]) {
    const row = wrapping(count, { width: 179, gap: 0, style: flex });
    assert.equal(kids(row).length, count);
    assert.ok(kids(row).every((n) => props(n).width === "fill"));
  }
  assert.equal(props(wrapping(4, { width: 174, gap: 10, style: { ...flex, "justify-content": "space-between" } })).spacing, 10);
  const inset = wrapping(4, { width: 164, gap: 16, left: 7, style: flex, item: { "margin-left": "7px", "margin-right": "7px" } });
  assert.deepEqual([props(inset).spacing, props(inset).padding], [16, { horizontal: 23 }]);
  assert.equal(kids(wrapping(4, { width: 174, gap: 10, style: { display: "block" }, item: { float: "left" } })).length, 4);
});

test("最後の行を真ん中・右に寄せた並びは、左の列へ動かさない", () => {
  const style = { display: "flex", "flex-wrap": "wrap" };
  assert.equal(kids(wrapping(3, { width: 174, gap: 10, style })).length, 3);
  assert.equal(kids(wrapping(3, { width: 174, gap: 10, style: { ...style, "justify-content": "center" }, last: 92 })).length, 2);
  assert.equal(kids(wrapping(3, { width: 174, gap: 10, style: { ...style, "justify-content": "flex-end" }, last: 184 })).length, 2);
});

test("右だけが空く並び・両端に離した並びは、列にしない", () => {
  const flex = { display: "flex", "flex-wrap": "wrap" };
  assert.equal(wrapping(4, { width: 120, gap: 10, style: flex }), undefined);
  assert.equal(wrapping(4, { width: 140, gap: 78, style: { ...flex, "justify-content": "space-between" } }), undefined);
});

test("折り返さない 1 行のカードも、足したカードが次の行へ送られる row にする", () => {
  const styles = [{ display: "flex" }, { display: "grid", "grid-template-columns": "174px 174px", "column-gap": "10px" }];
  for (const style of styles) {
    const row = wrapping(2, { width: 174, gap: 10, style });
    assert.deepEqual([kids(row).length, props(row).spacing, props(row).minColumnWidth], [2, 10, 139], JSON.stringify(style));
  }
});

test("細い並び・文字だけの並び・狭いスマートフォンで割れる 3 列・px で幅を決めたカードは、折り返さないまま", () => {
  const line = (width: number, count: number, { picture = true, left = 0, fixed = false } = {}): Json | undefined => {
    const children = Array.from({ length: count }, (_, i) => box({ name: "card", x: left + i * width, width, ...(fixed ? { written: { width: "fixed" as const } } : {}), style: { display: "block" }, children: [...(picture ? [box({ tag: "svg", name: "svg", svg: "<svg/>", x: left + i * width, width: 20, height: 20 })] : []), box({ kind: "text", tag: "p", name: "p", text: `項目${i}`, x: left + i * width, y: 30, width, height: 20 })] }));
    const { document } = htmlToDocument(body([box({ name: "list", x: left ? 0 : (390 - width * count) / 2, width: left ? 390 : width * count, style: { display: "flex", ...(left ? { "justify-content": "center" } : {}) }, children })]));
    return all(document.body as JsonObject).map((n) => props(n).minColumnWidth).find((n) => n !== undefined);
  };
  assert.notEqual(line(195, 2), undefined);
  assert.equal(line(195, 2, { picture: false }), undefined);
  assert.equal(line(130, 3), undefined, "320 では 2 + 1 に割れる");
  assert.equal(line(97.5, 4), undefined);
  assert.equal(line(150, 2, { left: 45, fixed: true }), undefined, "150 のまま真ん中に置く");
});

/** 幅 `width`・間 `gap` の升に置いたカード（`[列, 行]`。列が null なら幅いっぱいの大きいカード）を取り込んだ、列に並べる row。 */
function gridOf(columns: number, width: number, gap: number, cells: Array<[number | null, number]>): JsonObject[] {
  const children = cells.map(([column, line], i) => {
    const [x, y, w] = [(column ?? 0) * (width + gap), line * 210, column === null ? 390 : width];
    return box({ name: "card", x, y, width: w, height: 200, style: { display: "block" }, children: [box({ tag: "img", name: "img", src: "https://example.com/a.jpg", x, y, width: w, height: 170 }), box({ kind: "text", tag: "p", name: "p", text: `商品${i}`, x, y: y + 175, width: w, height: 20 })] });
  });
  const { document } = htmlToDocument(body([box({ name: "list", height: 210 * (cells.at(-1)![1] + 1) - 10, style: { display: "grid", "grid-template-columns": Array(columns).fill(`${width}px`).join(" "), "column-gap": `${gap}px`, "row-gap": "10px" }, children })]));
  assert.deepEqual(validate(document), []);
  return all(document.body as JsonObject).filter((n) => props(n).minColumnWidth !== undefined);
}

test("大きい 1 枚を挟んだ 2 列は、続いた行ごとに 1 つの row にまとめる", () => {
  const rows = gridOf(2, 190, 10, [[0, 0], [1, 0], [0, 1], [1, 1], [null, 2], [0, 3], [1, 3], [0, 4]]);
  assert.deepEqual(rows.map((row) => [kids(row).length, props(row).spacing, props(row).lineSpacing]), [[4, 10, 10], [3, 10, 10]]);
  assert.ok(rows.flatMap(kids).every((n) => props(n).width === "fill"), "最後の 1 枚も、列の幅に合わせる");
});

test("途中の行のカードが少ない・右の列だけにあるときは、後ろの行のカードを動かさない", () => {
  assert.deepEqual(gridOf(2, 190, 10, [[0, 0], [1, 0], [0, 1], [null, 2], [0, 3], [1, 3]]).map((row) => kids(row).length), [3, 2]);
  assert.deepEqual(gridOf(2, 190, 10, [[0, 0], [1, 0], [1, 1], [0, 2], [1, 2], [null, 3]]).map((row) => kids(row).length), [2, 2]);
});
