// 並びの間・左の空き・上下の線の内側の位置（実在のページを一括で取り込んで見つけた崩れ）。
import assert from "node:assert/strict";
import { test } from "node:test";
import { insideEdges } from "../src/html-edges.ts";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";
import { textMinHeight } from "../src/html-min-size.ts";
import { inlineGaps, marginGaps } from "../src/html-row-margins.ts";

type Out = { type?: string; props?: Record<string, unknown>; children?: Out[] };
const box = (p: Partial<SnapshotBox>): SnapshotBox => ({ tag: "div", name: "div", kind: "element", x: 0, y: 0, width: 390, height: 20, style: { display: "block" }, children: [], ...p });
const text = (value: string, p: Partial<SnapshotBox>): SnapshotBox => box({ tag: "p", name: "p", kind: "text", text: value, ...p, style: { display: "block", "font-size": "16px", "line-height": "20px", ...p.style } });
const convert = (...children: SnapshotBox[]): Out => htmlToDocument(box({ tag: "body", name: "body", viewportWidth: 390, viewportHeight: 800, height: 800, children })).document.body as Out;
/** `match` に当たる最初のノード。 */
function find(node: Out, match: (n: Out) => boolean): Out | undefined {
  if (match(node)) return node;
  for (const child of node.children ?? []) {
    const hit = find(child, match);
    if (hit !== undefined) return hit;
  }
  return undefined;
}

test("上に太い線のある枠に重ねた絵は、線の内側で測る（線の太さの分だけ下へずれない）", () => {
  const photo = box({ tag: "div", name: "div.photo", y: 78, height: 222, style: { display: "block", position: "absolute", "background-color": "rgb(200, 0, 0)" } });
  const body = convert(box({ name: "div.hero", height: 300, style: { display: "block", position: "relative", "border-top-width": "78px", "border-top-style": "solid", "border-top-color": "rgb(250, 237, 223)" }, children: [photo] }), text("次の区切り", { y: 300 }));
  // 重ねる層の高さは線を除いた 222。前は 300 で、線の divider（78）と合わせて 378 になり、次の区切りの文字を隠していた。
  assert.equal(find(body, (n) => n.type === "stack" && (n.props?.height ?? 0) === 300), undefined);
  assert.ok(find(body, (n) => n.props?.height === 222));
});

test("insideEdges は、上の線の分だけ下げ、上下の線の分だけ低くする", () => {
  const line = (width: number) => ({ width, color: undefined });
  const area = box({ y: 10, height: 100 });
  const inside = (edges: Parameters<typeof insideEdges>[1]) => { const b = insideEdges(area, edges); return [b.y, b.height]; };
  assert.deepEqual(inside({ top: line(8) }), [18, 92]);
  assert.deepEqual(inside({ bottom: line(5) }), [10, 95]);
  assert.deepEqual(inside({ top: line(8), bottom: line(5) }), [18, 87]);
  assert.deepEqual(inside({ top: line(80), bottom: line(80) }), [90, 0]);
});

test("インラインの箱を並べた行の、先頭の margin-left は左の余白にする", () => {
  const tab = (label: string, x: number, left: number) => box({ tag: "li", name: "li", x, width: 60, style: { display: "inline-block", "margin-left": `${left}px`, "margin-right": "20px" }, children: [text(label, { x, width: 60 })] });
  const row = (display: string, first: number) => convert(box({ name: "ul", style: { display }, children: [tab("新着", first, 20), tab("人気", first + 90, 10)] }));
  const paddingOf = (body: Out) => (find(body, (n) => n.type === "row")?.props?.padding as Record<string, number> | undefined)?.start;
  assert.equal(paddingOf(row("block", 20)), 20);
  // 描いた位置が margin で説明できない並び・grid は足さない。
  assert.equal(paddingOf(row("block", 50)), undefined);
  assert.equal(paddingOf(row("grid", 20)), undefined);
});

test("行のすき間がそろわない並びは、すき間ごとの空きで書く", () => {
  const pair = [box({ name: "span", width: 100, style: { display: "inline-block" }, children: [text("左", { width: 100 })] }), box({ name: "span", x: 120, width: 100, style: { display: "inline-block" }, children: [text("右", { x: 120, width: 100 })] })];
  const body = convert(box({ name: "div.list", height: 130, children: [...pair, text("くっつく", { y: 20 }), text("離れる", { y: 90 }), text("くっつく", { y: 110 })] }));
  const gap = find(body, (n) => n.type === "stack" && n.props?.height === 50);
  assert.ok(gap);
  assert.deepEqual(Object.keys(gap.props ?? {}), ["height"]);
});

test("中身の無い flex の箱に、大きな余白を持つ行を作らない", () => {
  for (const style of [{ display: "flex" }, { display: "flex", "justify-content": "center" }, { display: "flex", "flex-direction": "column" }, { display: "inline-flex" }, { display: "flex", "flex-wrap": "wrap" }] as Array<Record<string, string>>) {
    const body = convert(box({ name: "div.row", style: { display: "flex" }, children: [text("日本", { width: 40 }), box({ name: "span.dot", x: 45, width: 2, height: 2, style: { ...style, "background-color": "rgb(0, 0, 0)" } }), text("JPY", { x: 50, width: 40 })] }));
    assert.doesNotMatch(JSON.stringify(body), /"(?:start|end|padding)":\s*\d{4,}/, JSON.stringify(style));
    assert.ok(find(body, (n) => n.props?.width === 2 && n.props?.height === 2));
  }
});

test("br でだけ改行した名前は中身なりの幅、折り返した文は描いた幅", () => {
  const fixed = (value: string, textLines?: number) => {
    const label = text(value, { x: 171, width: 48, height: 40, ...(textLines === undefined ? {} : { textLines }), style: { "text-align": "center" } });
    const body = convert(box({ name: "div.item", height: 40, style: { display: "flex", "flex-direction": "column", "align-items": "center" }, children: [label] }));
    // 描いた幅は、文字か、文字だけを包む枠が持つ。
    return find(body, (n) => n.props?.width === 48) !== undefined;
  };
  assert.equal(fixed("ショップ・\nブランド", 2), false);
  assert.equal(fixed("ショップ・\nブランド"), false); // 行の数の無い前の読み取り
  assert.equal(fixed("ショップとブランド", 2), true);
  assert.equal(fixed("ショ\nップとブランド", 3), true);
});

test("横並びの、そろわない margin の間は、いちばん多い間に足りない分だけを空ける", () => {
  const word = (label: string, x: number, left: number) => box({ tag: "span", name: "span", kind: "text", text: label, x, width: 40, textWidth: 40, textLines: 1, style: { display: "block", "font-size": "14px", "line-height": "20px", "margin-left": `${left}px` } });
  const row = find(convert(box({ style: { display: "flex" }, children: [word("ア", 0, 0), word("イ", 46, 6), word("ウ", 110, 24)] })), (n) => n.type === "row");
  assert.equal(row?.props?.spacing, 6);
  assert.deepEqual(row?.children?.map((c) => c.props?.width ?? c.type), ["text", "text", 12, "text"]); // 6 + 12 + 6 = 24
});

test("marginGaps は、間隔も margin から取った並びでは、すき間の全部を margin で説明する", () => {
  const at = (x: number, left: number) => ({ box: box({ x, width: 10, style: { "margin-left": `${left}px` } }) });
  assert.deepEqual(marginGaps([at(0, 0), at(16, 6), at(50, 24)], 6, 0), [0, 18]);
  assert.deepEqual(marginGaps([at(0, 0), at(16, 6), at(54, 24)], 6, 0), [0, 0]); // 説明できない 4px がある
  assert.deepEqual(marginGaps([at(0, 0), at(20, 0), at(54, 14)], 10, 10), [0, 14]); // CSS の間隔に足した margin
});

test("inlineGaps は、margin と文字の空白 1 つで説明できる間だけを空ける", () => {
  const chip = (x: number, right: number) => box({ x, width: 10, style: { display: "inline-block", "margin-right": `${right}px` } });
  assert.deepEqual(inlineGaps([chip(0, 20), chip(34, 0)], box({}), 0), [24]);
  assert.deepEqual(inlineGaps([chip(0, 20), chip(38, 0)], box({}), 0), [28]); // 空白 8px まで
  assert.deepEqual(inlineGaps([chip(0, 20), chip(41, 0)], box({}), 0), [0]);
  assert.deepEqual(inlineGaps([chip(0, 20), chip(34, 0)], box({ style: { display: "grid" } }), 0), [0]);
});

test("文字より高く決めた高さは、下限として残す（横並びの子は、隣に合わせて伸びた高さかもしれないので残さない）", () => {
  const tall = (height: number, p: Partial<SnapshotBox> = {}) => text("短い文", { height, textLines: 2, ...p });
  const parent = box({});
  assert.equal(textMinHeight(tall(50), parent), 50); // 2 行 40px ＋ 半行
  assert.equal(textMinHeight(tall(49), parent), undefined);
  assert.equal(textMinHeight(tall(72), box({ style: { display: "flex" } })), undefined);
  assert.equal(textMinHeight(tall(72, { textLines: undefined }), parent), undefined);
  const body = convert(tall(72), text("次の文", { y: 72 }));
  assert.equal(find(body, (n) => n.props?.text === "短い文")?.props?.minHeight, 72);
});

const tags = (align: string | undefined, at: Array<[number, number, number]>, style: Record<string, string> = {}): Out =>
  convert(box({ height: 64, style: { display: "block", ...(align === undefined ? {} : { "text-align": align }), ...style }, children: at.map(([x, y, width], i) => box({ tag: "span", name: "span", kind: "text", text: `札${i}`, x, y, width, height: 28, textWidth: width - 20, textLines: 1, style: { display: "inline-block", "font-size": "13px", "line-height": "20px", "padding-top": "4px", "padding-bottom": "4px", "padding-left": "10px", "padding-right": "10px", "background-color": "rgb(238, 238, 255)", "margin-right": "8px", "margin-bottom": "8px" } })) }));
const wrapping = (body: Out): Out | undefined => find(body, (n) => n.type === "row" && n.props?.wrap === true);

test("折り返した inline-block の札は、折り返す row にする（狭い端末で字を縮めずに次の行へ送る）", () => {
  const row = wrapping(tags(undefined, [[0, 0, 150], [158, 0, 160], [0, 36, 120]]));
  assert.equal(row?.children?.length, 3);
  assert.deepEqual([row?.props?.spacing, row?.props?.lineSpacing], [8, 8]);
  // 真ん中に寄せた文の中の札は、行も真ん中に寄せる。
  assert.equal(wrapping(tags("center", [[31, 0, 150], [189, 0, 160], [135, 36, 120]]))?.props?.lineAlignment, "center");
});

test("1 行に収まった inline-block の札も、空きがあれば折り返す row にする", () => {
  assert.ok(wrapping(tags(undefined, [[0, 0, 100], [108, 0, 120]])));
  assert.equal(wrapping(tags(undefined, [[0, 0, 100], [108, 0, 120]], { "white-space": "nowrap" })), undefined);
  assert.equal(wrapping(tags(undefined, [[0, 0, 180], [188, 0, 200]])), undefined); // 空きがほとんど無い
});

test("改行で分けた札・幅のそろった札は、折り返す row にしない", () => {
  assert.equal(wrapping(tags(undefined, [[0, 0, 100], [108, 0, 110], [0, 36, 60]])), undefined); // 3 つ目は 1 行目に入る
  assert.equal(wrapping(tags(undefined, [[0, 0, 120], [128, 0, 120], [256, 0, 120], [0, 36, 120]])), undefined);
});
