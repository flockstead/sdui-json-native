// 取り込んだセールのページが、エディタで後から直しやすい形になるか。
// test/html/sale-cards.html を Chromium で描いた結果（sale-cards.snapshot.json）で確かめる。
import assert from "node:assert/strict";
import { test } from "node:test";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";
import type { Json, JsonObject } from "../src/json.ts";
import { padLines, tidy } from "../src/html-tidy.ts";
import { body, box, readSnapshot } from "./html-page.ts";
import { validate } from "./schema.ts";

const props = (node: JsonObject | undefined): JsonObject => (node?.props ?? {}) as JsonObject;
const kids = (node: JsonObject | undefined): JsonObject[] => (node?.children ?? []) as JsonObject[];
const all = (node: JsonObject): JsonObject[] => [node, ...kids(node).flatMap(all)];
const bodyOf = (root: SnapshotBox, options = {}): JsonObject => {
  const { document } = htmlToDocument(root, options);
  assert.deepEqual(validate(document), []);
  return document.body as JsonObject;
};

const sale = readSnapshot("sale-cards");
const page = bodyOf(sale);
const [hero, grid, item] = kids(kids(page)[0]);

test("写真の下の端に重ねたカード（margin: -50px 20px 0）は、重ねる枠の中で上と左右の余白で置く", () => {
  assert.equal(hero?.type, "stack");
  const [back, card] = kids(hero);
  assert.equal(props(kids(back)[0]).height, 200);
  assert.deepEqual(props(card), { padding: { top: 150, start: 20, end: 20 }, width: "fill" });
});

test("2 行の丸い札は、描いた高さ 76 のまま", () => {
  const badge = all(hero!).find((n) => props(n).cornerRadius === 38)!;
  const { top, bottom } = props(badge).padding as { top: number; bottom: number };
  assert.ok(Math.abs(top + bottom + 2 * 15.6 - 76) < 1, JSON.stringify(props(badge)));
});

test("カードは 1 つの並びの直接の子になる（足す・消す・入れ替えると、後ろが詰まる）", () => {
  assert.equal(grid?.type, "row");
  assert.deepEqual([props(grid).wrap, props(grid).minColumnWidth, props(grid).spacing, props(grid).lineSpacing], [true, 138, 12, 20]);
  assert.equal(kids(grid).length, 3);
});

test("折り返す列を書けないアプリに向けては、行ごとの枠に積む", () => {
  const old = bodyOf(sale, { library: "0.2.0" });
  assert.ok(!all(old).some((n) => props(n).minColumnWidth !== undefined));
});

test("padding で縦横比を決めた写真は、写真 1 枚になる（上に空の枠がかぶさらない）。角の札は高さを決めずに重ねる", () => {
  const card = kids(grid)[0];
  // 札はカード全体でなく写真の上に重ねる。カードは写真と文字の列のままなので、写すと隣に並ぶ。
  assert.deepEqual([card?.type, ...kids(card).map((n) => n.type)], ["column", "stack", "text"]);
  const [photo, layer] = kids(kids(card)[0]);
  assert.equal(photo?.type, "image");
  assert.equal(props(photo).height, 216.25);
  assert.deepEqual(props(layer), { width: "fill", alignment: "topStart", padding: { start: 8, top: 8 } });
});

test("写真の右の文字の列は、残りの幅いっぱい（商品名を長くしても、空きがあるうちは折れない）", () => {
  const texts = kids(kids(item)[0])[1];
  assert.equal(props(texts).width, "fill");
});

test("重ねる層がみな下に付くなら、枠の揃えで下に付ける。まちまち・1 画面より高い枠では、描いた高さの層にする", () => {
  const layer = (y: number, name: string): SnapshotBox => box({ name, x: 0, y, height: 40, style: { display: "block", position: "absolute", "background-color": "rgb(0, 0, 0)" }, children: [] });
  const framed = (height: number, layers: SnapshotBox[]): JsonObject => {
    const back = box({ name: "back", height, style: { display: "block", "background-color": "rgb(9, 9, 9)" } });
    return bodyOf(body([box({ height, style: { display: "block", position: "relative" }, children: [back, ...layers] })]));
  };
  const heights = (node: JsonObject): Json[] => all(node).filter((n) => n.type === "stack" && props(n).width === "fill" && kids(n).length === 1).map((n) => props(n).height ?? null);
  const bottom = framed(300, [layer(260, "a")]);
  // 高さを決めない層は、包みを外して重ねる。
  assert.deepEqual(heights(bottom), []);
  assert.ok(all(bottom).some((n) => n.type === "stack" && kids(n).length === 2 && props(n).alignment === "bottom"));
  assert.deepEqual(heights(framed(300, [layer(0, "a"), layer(260, "b")])), [300]);
  assert.deepEqual(heights(framed(1000, [layer(960, "a")])), []);
  assert.deepEqual(heights(framed(1001, [layer(961, "a")])), [1001]);
});

test("回り込ませた子の隣・文字どうしの行の高さのはみ出しは、重ねない。位置指定の無い箱は、位置指定の箱の奥に重ねる", () => {
  const block = (name: string, y: number, height: number, style: SnapshotBox["style"] = {}): SnapshotBox => box({ name, y, height, style: { display: "block", "background-color": "rgb(1, 2, 3)", ...style } });
  const stacked = (children: SnapshotBox[]): JsonObject | undefined => all(bodyOf(body(children))).find((n) => n.type === "stack");
  assert.equal(stacked([block("a", 0, 100), block("b", 80, 100, { float: "left" })]), undefined);
  assert.equal(stacked([block("a", 0, 100), block("b", 98.6, 100)]), undefined, "1.4px の重なりは丸め");
  const order = (first: SnapshotBox["style"], second: SnapshotBox["style"]): Json[] => kids(stacked([block("a", 0, 100, first), block("b", 60, 50, second)])).map((n) => (props(n).padding === undefined ? "a" : "b"));
  assert.deepEqual(order({}, {}), ["a", "b"]);
  assert.deepEqual(order({ position: "relative" }, {}), ["b", "a"]);
  assert.deepEqual(order({ position: "relative" }, { position: "relative" }), ["a", "b"]);
  assert.deepEqual(order({ position: "relative", "z-index": "2" }, { position: "relative", "z-index": "1" }), ["b", "a"]);
});

test("写真に掛けた札だけを写真の上に重ねる。真ん中が写真の外の札・写真より大きい層・写真だけの枠の札は、枠に重ねる", () => {
  const photo = box({ tag: "img", name: "img", src: "https://cdn.shop.test/a.jpg", width: 200, height: 100, style: { display: "block" } });
  const name = box({ kind: "text", tag: "p", name: "p", text: "商品", y: 100, width: 200, height: 20, style: { display: "block" } });
  const stacks = (children: SnapshotBox[], y: number, width = 20, position = "absolute"): string[][] => {
    const layer = box({ name: "tag", x: -4, y, width, height: 20, style: { display: "block", position, "background-color": "rgb(0, 0, 0)" } });
    const card = box({ name: "card", width: 200, height: 120, style: { display: "block", position: "relative" }, children: [...children, layer] });
    return all(bodyOf(body([card]))).filter((n) => n.type === "stack" && kids(n).length > 1).map((n) => kids(n).map((k) => k.type as string));
  };
  assert.deepEqual(stacks([photo, name], -4), [["image", "stack"]]);
  assert.deepEqual(stacks([photo, name], 90), [["image", "stack"]], "真ん中が写真の下の辺");
  assert.deepEqual(stacks([photo, name], 91), [["column", "stack"]]);
  assert.deepEqual(stacks([photo, name], 0, 200), [["image", "stack"]]);
  assert.deepEqual(stacks([photo, name], 0, 201), [["column", "stack"]]);
  assert.deepEqual(stacks([box({ name: "a", tag: "a", width: 200, height: 100, style: { display: "block" }, children: [photo] }), name], 0).length, 1);
});

const text = (extra: JsonObject = {}): JsonObject => ({ type: "text", props: { text: "か\u3099 ❤️ ＡＢ", ...extra } });
const wrap = (child: JsonObject, extra: JsonObject = {}): JsonObject => ({ type: "column", props: { width: "fill", ...extra }, children: [child] });

test("幅いっぱいに広げて子 1 つを置くだけの包みは外す", () => {
  assert.deepEqual(tidy(wrap(wrap(text()))), text({ width: "fill" }));
  assert.deepEqual(tidy(wrap(text({ textAlign: "center" }), { alignment: "center" })), text({ textAlign: "center", width: "fill" }));
  const image: JsonObject = { type: "image", props: { url: "a", width: "fill" } };
  assert.deepEqual(tidy({ type: "row", props: { alignment: "start", width: "fill" }, children: [image] }), image);
});

test("外すと見た目・動きが変わる包みは残す", () => {
  const kept: JsonObject[] = [
    wrap(text(), { padding: 8 }),
    wrap(text(), { background: "#FFFFFF" }),
    { ...wrap(text()), onTap: { type: "back" } },
    { ...wrap(text()), visible: "${state.a}" },
    wrap(text(), { alignment: "center" }), // 真ん中に置いた左揃えの文
    wrap({ ...text(), onTap: { type: "back" } }), // 押せる所が広がる
    wrap(text({ background: "#FF0000" })),
    wrap(text({ width: 100 })),
    wrap({ type: "scroll", props: { width: "fill" }, children: [] }),
    wrap({ type: "column", props: { width: "fill", height: "fill" }, children: [] }),
    { type: "column", props: { width: "fill" }, children: [text(), text()] },
    { type: "column", props: { width: "fill" }, children: [] },
  ];
  for (const node of kept) assert.deepEqual(tidy(node), node);
  assert.equal(tidy(null), null);
});

test("1 行の文字の高さを決められない版のアプリには、行の上下の空きを余白で書く", () => {
  const line = (extra: JsonObject): JsonObject => text({ fontSize: 10, lineHeight: 32, lineHeightMode: "box", ...extra });
  const padded = (extra: JsonObject): JsonObject => props(padLines(line(extra)) as JsonObject);
  assert.deepEqual(padded({}), { text: "か\u3099 ❤️ ＡＢ", fontSize: 10, lineHeight: 32, padding: { vertical: 10 } });
  assert.equal(padded({ lineHeight: 12 }).padding, undefined);
  assert.equal(padded({ spans: [{ text: "大", fontSize: 20 }] }).padding !== undefined, true);
  assert.deepEqual(padded({ spans: [{ text: "大", fontSize: 20 }] }).padding, { vertical: 4 });
  assert.equal(padded({ padding: 3 }).padding, 3);
  assert.equal(padded({ height: 40 }).padding, undefined);
  assert.deepEqual(padLines({ version: 1, body: wrap(text()) }), { version: 1, body: wrap(text()) });
});

test("幅を決めただけの包みは、幅いっぱいのまとまりに幅を移して外す（中身なりの幅のまとまり・文字 1 つ・高さや地のある包みは外さない）", () => {
  const card = (width?: Json): JsonObject => ({ type: "column", props: { ...(width === undefined ? {} : { width }), spacing: 6 }, onTap: { type: "back" }, children: [text(), text()] });
  const li = (inner: JsonObject, extra: JsonObject = {}): JsonObject => ({ type: "column", props: { width: 150, ...extra }, children: [inner] });
  assert.deepEqual(tidy(li(card("fill"))), card(150));
  for (const kept of [li(card()), li(card(120)), li(card("fill"), { height: 200 }), li(card("fill"), { background: "#FFFFFF" }), li(text({ width: "fill" }))]) assert.deepEqual(tidy(kept), kept);
});

test("縦横比の枠の写真より奥に描く板があれば、写真を手前に描いたまま（遅延読み込みの灰色の板が、写真を覆わない）", () => {
  const cover = { display: "block", position: "absolute" } as const;
  const order = (plate: SnapshotBox["style"], photo: SnapshotBox["style"], photoFirst = false): string => {
    const children = [
      box({ name: "plate", width: 200, height: 200, style: { ...cover, "background-color": "rgb(238, 238, 238)", ...plate } }),
      box({ tag: "img", name: "img", src: "https://cdn.shop.test/a.jpg", width: 200, height: 200, style: { ...cover, "object-fit": "cover", ...photo } }),
    ];
    const frame = box({ name: "ratio", width: 200, height: 200, style: { display: "block", position: "relative", "padding-top": "200px" }, children: photoFirst ? children.reverse() : children });
    const drawn = all(bodyOf(body([frame]))).map((n) => (n.type === "image" ? "photo" : props(n).background === "#EEEEEE" ? "plate" : "")).filter((name) => name !== "");
    return drawn.join();
  };
  assert.equal(order({}, {}), "plate,photo");
  assert.equal(order({ "z-index": "1" }, { "z-index": "2" }, true), "plate,photo");
  assert.equal(order({}, {}, true), "photo,plate");
});

test("傾けた文字・長押しやメニューのある文字は、幅を広げない（広げると回す中心がずれる）", () => {
  const wrap = (child: JsonObject): JsonObject => ({ type: "column", props: { width: "fill" }, children: [child] });
  assert.equal(props(tidy(wrap(text())) as JsonObject).width, "fill");
  for (const child of [text({ rotation: -8 }), text({ offset: { x: 1 } }), text({ background: "#FFFFFF" }), { ...text(), onLongPress: { type: "back" } }, { ...text(), menu: [] }]) assert.deepEqual(tidy(wrap(child)), wrap(child));
});
