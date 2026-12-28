// EC の LP でよく崩れた部品の写し方。test/html/lp-parts.html を Chromium で描いた結果（描き直しは scripts/html-snapshots.ts）と、
// 小さな箱の木で確かめる。どれも、実在のページを一括で取り込んで見つけた崩れを、架空の中身で小さく書き直したもの。
import assert from "node:assert/strict";
import { test } from "node:test";
import { drawnInOneLine, naturalWidths, rowsOf, snugText } from "../src/html-text-fit.ts";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";
import { flexTextAlign } from "../src/html-min-size.ts";
import type { FigmaNode } from "../src/layout-tree.ts";
import { body, box, readSnapshot } from "./html-page.ts";

type Node = { type: string; props?: Record<string, unknown>; children?: Node[] };
const snapshot = readSnapshot("lp-parts");
const page = htmlToDocument(snapshot).document.body as unknown as Node;
const convert = (children: SnapshotBox[]): Node => htmlToDocument(body(children)).document.body as unknown as Node;

/** 文字 `text` を持つ部品までの道（外から）。 */
function pathTo(node: Node, text: string): Node[] {
  if (node.props?.text === text) return [node];
  for (const child of node.children ?? []) {
    const found = pathTo(child, text);
    if (found.length > 0) return [node, ...found];
  }
  return [];
}
const around = (root: Node, text: string, up = 1): Record<string, unknown> => pathTo(root, text).at(-1 - up)?.props ?? {};

test("左右の余白の中から窓の端まで出した色の帯は、窓の幅のまま。前後の文字と札は余白の中に残る", () => {
  const section = pathTo(page, "Quiet mornings").at(-3)!;
  assert.deepEqual(section.props?.padding, { vertical: 20 });
  assert.equal(section.children!.find((c) => c.props?.height === 120)?.props?.width, "fill");
  assert.deepEqual(around(page, "Quiet mornings").padding, { horizontal: 20 });
  // 地の色のある札は、何も描かない枠で包む（札そのものを広げると、地の色が窓の端まで広がる）。
  const note = pathTo(page, "Ships within two days");
  assert.equal(note.at(-2)?.props?.background, "#FAF0C8");
  assert.deepEqual(note.at(-3)?.props?.padding, { horizontal: 20 });
  assert.equal(note.at(-3)?.props?.background, undefined);
});

test("高さを決めた grid のボタンは、文字が真ん中で、高さの分の余白を持つ", () => {
  const button = around(page, "Browse the kettles");
  assert.equal(button.alignment, "center");
  assert.deepEqual(button.padding, { vertical: 14 });
});

test("grid の箱の寄せは、列（content）と升の中（items）のどちらで書いても読む", () => {
  assert.deepEqual(flexTextAlign({ display: "grid", "justify-content": "center", "align-items": "center" }), { x: "CENTER", y: "CENTER" });
  assert.deepEqual(flexTextAlign({ display: "inline-grid", "justify-items": "end", "align-content": "end" }), { x: "MAX", y: "MAX" });
  assert.deepEqual(flexTextAlign({ display: "grid" }), { x: "MIN", y: "MIN" });
  assert.equal(flexTextAlign({ display: "block", "justify-content": "center" }), undefined);
});

test("子みなの左右の margin は 1 度だけ余白にし、左揃えの見出しを真ん中に動かさない", () => {
  const column = around(page, "Slow kitchen");
  assert.deepEqual(column.padding, { horizontal: 30 });
  assert.equal(column.alignment, undefined);
  // 何行もの文字も、同じ列のすぐ中にいる（余白の枠でもう 1 度包まない）。
  const text = "Pots and pans that stay warm on the table for the whole evening, made in small batches.";
  assert.equal(pathTo(page, text).at(-2), pathTo(page, "Slow kitchen").at(-2));
});

test("高さを決めた丸い番号の札は、描いた幅のまま（円がつぶれない）", () => {
  assert.equal(around(page, "12").width, 32);
});

/** 高さを決めた 1 行の文字の箱。 */
const label = (height: number, style: Record<string, string>, extra: Partial<SnapshotBox> = {}): SnapshotBox =>
  box({ kind: "text", tag: "a", name: "a", text: "Details", x: 0, y: 0, width: 200, height, textWidth: 44, style: { display: "block", "font-size": "14px", "line-height": "20px", "background-color": "rgb(20, 20, 20)", ...style }, ...extra });

test("高さを決めた札の空きは、寄せ方のとおりに上下の余白にする。行の高さとの差が小さければ足さない", () => {
  const padding = (node: SnapshotBox): unknown => around(convert([node]), "Details").padding;
  assert.deepEqual(padding(label(48, { display: "flex", "align-items": "center" })), { vertical: 14 });
  assert.deepEqual(padding(label(48, {})), { bottom: 28 });
  assert.deepEqual(padding(label(48, { display: "flex", "align-items": "flex-end" })), { top: 28 });
  // button の中身は、寄せ方を書かなくても真ん中に描く。
  assert.deepEqual(padding(label(48, {}, { tag: "button", name: "button" })), { vertical: 14 });
  assert.deepEqual(padding(label(24, {})), { bottom: 4 });
  assert.equal(padding(label(23, {})), undefined);
  assert.equal(padding(label(20, {})), undefined);
});

test("高さを決めた札でも、2 行に折れて描いた文字には余白を足さない", () => {
  const text = "Two lines of words that wrap inside of the badge";
  const node = label(40, {}, { text, textWidth: 190, width: 200 });
  assert.equal(around(convert([node]), text).padding, undefined);
});

test("1 行で描いたかは、字の種類ごとの見積もりと、描いた幅で決める", () => {
  const text = (characters: string, fontSize = 10): FigmaNode => ({ type: "TEXT", name: "t", characters, fontSize, width: 0, height: 0 }) as unknown as FigmaNode;
  // 全角 10 字 = 100px。描いた幅の 1.25 倍まで。
  assert.equal(drawnInOneLine(text("あいうえおかきくけこ"), 80), true);
  assert.equal(drawnInOneLine(text("あいうえおかきくけこ"), 79), false);
  assert.equal(drawnInOneLine(text("か\u3099"), 16), true);
  assert.equal(drawnInOneLine(text("一行\n二行"), 100), false);
  assert.equal(drawnInOneLine(text("あ"), undefined), false);
});

test("字より広く決めたタブは、くっついて並んでいても 1 つの文字にまとめない", () => {
  const tab = (text: string, x: number, weight: string): SnapshotBox =>
    box({ kind: "text", tag: "a", name: "a", text, x, width: 195, height: 20, textWidth: 50, style: { display: "block", "font-size": "14px", "line-height": "20px", "text-align": "center", "font-weight": weight } });
  const doc = convert([box({ name: "div.tabs", height: 20, style: { display: "flex" }, children: [tab("WOMEN", 0, "700"), tab("MEN", 195, "400")] })]);
  for (const name of ["WOMEN", "MEN"]) {
    assert.deepEqual([around(doc, name).width, around(doc, name).alignment], [195, "center"], JSON.stringify(doc));
  }
});

test("真ん中寄せの列の中の、ボタンを持つ真ん中揃えの枠は、描いた幅に決めない。写真・横に送る列を持つ枠は描いた幅のまま", () => {
  const title = (width: number, x: number): SnapshotBox => box({ kind: "text", tag: "p", name: "p", text: "Winter picks", x, y: 0, width, height: 20, textWidth: 80, style: { display: "block", "font-size": "14px", "line-height": "20px", "text-align": "center" } });
  const hero = (extra: SnapshotBox): Node => {
    const inner = box({ name: "div.inner", x: 45, y: 0, width: 300, height: 90, style: { display: "flex", "flex-direction": "column", "align-items": "center" }, children: [box({ name: "div.head", x: 45, width: 300, height: 20, children: [title(300, 45)] }), extra] });
    return convert([box({ name: "div.hero", height: 90, style: { display: "flex", "flex-direction": "column", "align-items": "center" }, children: [inner] })]);
  };
  const widthOf = (doc: Node): unknown => {
    const path = pathTo(doc, "Winter picks");
    return path.find((n) => (n.children ?? []).length === 2)?.props?.width;
  };
  const word = box({ kind: "text", tag: "span", name: "span", text: "Shop", x: 155, y: 35, width: 60, height: 30, textWidth: 32, style: { display: "block", "font-size": "14px", "line-height": "30px" } });
  const mark = box({ tag: "i", name: "i", x: 223, y: 45, width: 12, height: 12, style: { display: "block", "background-color": "rgb(255, 255, 255)" } });
  const chip = box({ name: "div.chip", x: 145, y: 30, width: 100, height: 40, style: { display: "flex", "justify-content": "space-between", "align-items": "center", "padding-left": "10px", "padding-right": "10px", "background-color": "rgb(20, 20, 20)" }, children: [word, mark] });
  assert.notEqual(widthOf(hero(chip)), 300);
  // 幅いっぱいの文字を持つ札の列は、枠を伸ばすと列の始まりが動く。
  const card = (i: number): SnapshotBox => {
    const text = box({ kind: "text", tag: "p", name: "p", text: `Card ${i}`, x: 95 + i * 90, y: 40, width: 80, height: 20, textWidth: 36, style: { display: "block", "font-size": "14px", "line-height": "20px", "text-align": "center" } });
    return box({ name: `div.c${i}`, x: 95 + i * 90, y: 30, width: 80, height: 40, style: { display: "block", "background-color": "rgb(200, 200, 200)" }, children: [text, { ...text, y: 60, text: `Note ${i}` }] });
  };
  const shelf = box({ name: "div.shelf", x: 95, y: 30, width: 200, height: 60, style: { display: "flex", "overflow-x": "auto", "column-gap": "10px" }, children: [0, 1, 2].map(card) });
  assert.equal(widthOf(hero(shelf)), 300);
  // 写真の層は後から足すので、枠には子が無い。伸ばすと写真が大きくなる。
  const photo = box({ tag: "img", name: "img", x: 45, y: 30, width: 300, height: 200, src: "https://example.com/a.jpg", style: { display: "block", position: "absolute" } });
  const slides = box({ name: "div.slides", x: 45, y: 30, width: 300, height: 200, style: { display: "block", position: "relative" }, children: [photo, { ...photo, src: "https://example.com/b.jpg" }] });
  assert.equal(widthOf(hero(slides)), 300);
});

test("文字の隣に矢印の絵を並べた、中身なりに縮んだリンクは、中身なりにする（字幅の広い書体で 2 行に折れない）", () => {
  const link = (width: number, mark: Partial<FigmaNode> = {}): FigmaNode => {
    const text = { type: "TEXT", name: "t", characters: "Read more", fontSize: 14, width: 70, height: 20, layoutSizingHorizontal: "FILL" } as unknown as FigmaNode;
    naturalWidths.set(text, 70);
    const arrow = { type: "FRAME", name: "i", width: 16, height: 16, layoutSizingHorizontal: "FIXED", ...mark } as unknown as FigmaNode;
    return { type: "FRAME", name: "a", layoutMode: "HORIZONTAL", itemSpacing: 8, paddingLeft: 17, paddingRight: 17, width, height: 40, layoutSizingHorizontal: "FIXED", children: [text, arrow] } as unknown as FigmaNode;
  };
  const snug = link(128);
  assert.equal(snugText(snug), true);
  assert.equal(snug.layoutSizingHorizontal, "HUG");
  // 決めた幅のリンク（右が空く）・残りを取る絵のある並びは、そのまま。
  assert.equal(snugText(link(200)), false);
  assert.equal(snugText(link(128, { layoutSizingHorizontal: "FILL" })), false);
});

test("子の margin で空けた間も数えて、ほとんど空きの無い並びは折り返す形にしない", () => {
  const wraps = (width: number): boolean => {
    const icon = box({ tag: "i", name: "i", width: 20, height: 20, style: { display: "block", "background-color": "rgb(20, 20, 20)" } });
    const text = box({ kind: "text", tag: "span", name: "span", text: "Free shipping on every order over 5,000 yen", x: 34, width, height: 20, textWidth: width, style: { display: "block", "font-size": "14px", "line-height": "20px", "margin-left": "14px" } });
    return JSON.stringify(convert([box({ name: "div.note", height: 20, style: { display: "flex", "flex-wrap": "wrap" }, children: [icon, text] })])).includes('"wrap":true');
  };
  // 390 − 20 − 14 − 幅 の空きが、行の 5%（19.5）より小さいか。
  assert.equal(wraps(337), false);
  assert.equal(wraps(330), true);
});

test("端まで出した絵と同じ真ん中に置いた短い文字は、余白で離さず寄せ方に任せる", () => {
  const title = box({ kind: "text", tag: "h2", name: "h2", text: "New in", x: 155, y: 0, width: 80, height: 28, textWidth: 80, style: { display: "block", "font-size": "20px", "line-height": "28px" } });
  const band = box({ name: "div.band", x: 0, y: 40, width: 390, height: 100, style: { display: "block", "margin-left": "-20px", "margin-right": "-20px", "background-color": "rgb(200, 200, 200)" } });
  const doc = convert([box({ name: "div.inner", height: 140, style: { display: "flex", "flex-direction": "column", "align-items": "center", "padding-left": "20px", "padding-right": "20px" }, children: [title, band] })]);
  assert.equal(around(doc, "New in").alignment, "center");
  assert.equal(around(doc, "New in").padding, undefined, JSON.stringify(doc));
});

/** `match` に当たる部品までの道（外から）。 */
function pathOf(node: Node, match: (node: Node) => boolean): Node[] {
  if (match(node)) return [node];
  for (const child of node.children ?? []) {
    const found = pathOf(child, match);
    if (found.length > 0) return [node, ...found];
  }
  return [];
}

test("帯の隣の写真は、窓の幅まで伸ばさず、余白の中に描いた幅で置く", () => {
  const path = pathOf(page, (n) => n.type === "image" && n.props?.alt === "Logo");
  assert.equal(path.at(-1)?.props?.width, 100);
  assert.ok(path.some((n) => (n.props?.padding as Record<string, number> | undefined)?.horizontal === 20), JSON.stringify(path.at(-2)));
});

test("帯の隣の右に寄せた割合の幅の札は、左の空きと比で分けて右に置く。角丸の枠は余白の外へ広げない", () => {
  const reply = pathTo(page, "See you on Friday");
  assert.equal(reply.at(-2)?.props?.width, "fill");
  assert.deepEqual(((reply.at(-3) as { children?: Array<{ type: string; props?: Record<string, unknown> }> }).children ?? []).map((n) => [n.type, n.props?.weight ?? 1]), [["spacer", 7], ["column", 22]]);
  assert.deepEqual(reply.at(-4)?.props?.padding, { end: 20 });
  const round = pathOf(page, (n) => n.props?.cornerRadius === 16 && JSON.stringify(n).includes("Room"));
  assert.equal(round.at(-1)?.props?.padding, undefined);
  assert.deepEqual(round.at(-2)?.props?.padding, { horizontal: 20 });
});

test("片側だけ窓の端まで出した帯のある真ん中寄せの列でも、見出しとボタンは元の真ん中に置く", () => {
  for (const [text, up] of [["Weekend table", 1], ["Go", 2]] as const) {
    const holder = around(page, text, up);
    assert.deepEqual([holder.alignment, holder.padding], ["center", { end: 20 }], text);
  }
});

test("短い 2 行目に折れたお知らせと、大きい字の混ざった値段の行には、高さの余白を足さない", () => {
  const alert = pathOf(page, (n) => String(n.props?.text ?? "").startsWith("年末年始"));
  assert.deepEqual(alert.at(-2)?.props?.padding, { vertical: 12, horizontal: 20 });
  const price = pathOf(page, (n) => JSON.stringify(n.props?.spans ?? "").includes("1,980"));
  assert.equal(price.at(-2)?.props?.padding, 8);
});

test("左右に同じ margin のある列の、真ん中揃えの見出しは真ん中のまま", () => {
  const heading = pathOf(page, (n) => n.props?.text === "Tea time").at(-1)!;
  assert.deepEqual([heading.props?.textAlign, heading.props?.width], ["center", "fill"]);
});

test("描いた行の数を持たない前の読み取りでも、短い 2 行目を 1 行とみなさない", () => {
  const box2 = (height: number, textWidth: number): SnapshotBox => box({ kind: "text", text: "あいうえおかきくけこさし", height, textWidth, style: { "font-size": "10px", "line-height": "20px" } });
  assert.equal(rowsOf(box2(40, 100)), 2);
  assert.equal(rowsOf(box2(40, 120)), undefined);
  assert.equal(rowsOf(box2(48, 100)), undefined);
  assert.equal(rowsOf(box2(20, 100)), undefined);
  assert.equal(rowsOf({ ...box2(40, 100), textLines: 1 }), 1);
});
