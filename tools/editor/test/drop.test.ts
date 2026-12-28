import assert from "node:assert/strict";
import { test } from "node:test";
import type { JsonObject } from "../src/json.ts";
import { EDGE, nearestDrop, twinAt, type PartBox } from "../src/drop.ts";
import { at } from "./node-paths.ts";

const t = (text: string): JsonObject => ({ type: "text", props: { text } });
const r = (left: number, top: number, right: number, bottom: number) => ({ left, top, right, bottom });
// 画面（0,0〜300,600）: column [ 見出し(0-40), row(50-90)[ a(0-100), b(110-200) ], text(100-140) ]。下は空き。
const root: JsonObject = { type: "column", children: [t("見出し ❤️"), { type: "row", children: [t("a"), t("が")] }, t("c")] };
const boxes: PartBox[] = [
  { path: [], rect: r(0, 0, 300, 600) },
  { path: at(0), rect: r(0, 0, 300, 40) },
  { path: at(1), rect: r(0, 50, 300, 90) },
  { path: at(1, 0), rect: r(0, 50, 100, 90) },
  { path: at(1, 1), rect: r(110, 50, 200, 90) },
  { path: at(2), rect: r(0, 100, 300, 140) },
];

test("画面の下の空いた所に落とすと、根の最後に入れる", () => {
  assert.deepEqual(nearestDrop(root, boxes, 150, 500), { target: { parent: [], slot: "children", index: 3 }, hint: { path: at(2), edge: "bottom" } });
});

test("部品の上の半分なら前、下の半分なら後ろ（真ん中でも入れられる）", () => {
  assert.deepEqual(nearestDrop(root, boxes, 150, 10)?.target, { parent: [], slot: "children", index: 0 });
  assert.deepEqual(nearestDrop(root, boxes, 150, 30)?.target, { parent: [], slot: "children", index: 1 });
  assert.deepEqual(nearestDrop(root, boxes, 150, 45)?.hint, { path: at(1), edge: "top" });
});

test("横に並べる枠の中は左右で決め、隙間・右の空きにも落とせる", () => {
  assert.deepEqual(nearestDrop(root, boxes, 20, 70)?.target, { parent: at(1), slot: "children", index: 0 });
  assert.deepEqual(nearestDrop(root, boxes, 105, 70)?.target, { parent: at(1), slot: "children", index: 1 });
  assert.deepEqual(nearestDrop(root, boxes, 260, 70), { target: { parent: at(1), slot: "children", index: 2 }, hint: { path: at(1, 1), edge: "right" } });
});

test("入れ子の枠の縁（EDGE まで）は外の枠に入れる", () => {
  assert.deepEqual(nearestDrop(root, boxes, 150, 50 + EDGE - 1)?.target, { parent: [], slot: "children", index: 1 });
  assert.deepEqual(nearestDrop(root, boxes, 150, 50 + EDGE + 1)?.target.parent, at(1));
});

test("動かしている部品の中には入れない、空の枠は中に", () => {
  assert.deepEqual(nearestDrop(root, boxes, 150, 70, at(1))?.target, { parent: [], slot: "children", index: 2 });
  const empty: JsonObject = { type: "column", children: [{ type: "row", children: [] }] };
  const emptyBoxes: PartBox[] = [{ path: [], rect: r(0, 0, 300, 600) }, { path: at(0), rect: r(0, 0, 300, 40) }];
  assert.deepEqual(nearestDrop(empty, emptyBoxes, 150, 20), { target: { parent: at(0), slot: "children", index: 0 }, hint: { path: at(0), edge: "inside" } });
  // 根が子を持てない（text だけの画面）なら置けない。
  assert.equal(nearestDrop(t("だけ"), [{ path: [], rect: r(0, 0, 300, 600) }], 10, 10), null);
});

test("同じ作りの部品（隣のカード）の中には入れず、前か後ろに置く", () => {
  const card = (name: string): JsonObject => ({ type: "column", children: [{ type: "image", props: { url: name } }, { type: "column", children: [t(name)] }] });
  const cards: JsonObject = { type: "column", children: [{ type: "row", children: [card("か\u3099"), card("❤️")] }, { type: "row", children: [card("c"), t("空き")] }] };
  const cardBoxes: PartBox[] = [
    { path: [], rect: r(0, 0, 300, 600) },
    { path: at(0), rect: r(0, 0, 300, 100) },
    { path: at(0, 0), rect: r(0, 0, 140, 100) },
    { path: at(0, 1), rect: r(160, 0, 300, 100) },
    { path: at(0, 1, 1), rect: r(160, 60, 300, 100) },
    { path: at(1), rect: r(0, 120, 300, 220) },
    { path: at(1, 0), rect: r(0, 120, 140, 220) },
  ];
  assert.deepEqual(nearestDrop(cards, cardBoxes, 180, 80, at(1, 0))?.target, { parent: at(0), slot: "children", index: 1 });
  assert.deepEqual(nearestDrop(cards, cardBoxes, 280, 40, at(1, 0))?.target, { parent: at(0), slot: "children", index: 2 });
  // 作りの違う部品は、今までどおり中に入れられる。
  assert.deepEqual(nearestDrop(cards, cardBoxes, 180, 80, at(1, 1))?.target.parent, at(0, 1, 1));
});

test("並んだ同じ作りの物は、その中のどこを指しても、その物を返す。自分・違う作り・文字 1 つは null", () => {
  const card = (name: string): JsonObject => ({ type: "column", children: [{ type: "row", children: [t(name)] }, t("答え")] });
  const list: JsonObject = { type: "column", children: [card("送料"), card("か\u3099"), t("❤️"), t("終わり")] };
  assert.deepEqual([at(1), at(1, 0), at(1, 0, 0), at(1, 1)].map((path) => twinAt(list, path, at(0))), [at(1), at(1), at(1), at(1)]);
  assert.deepEqual([at(0), at(0, 1), at(2), []].map((path) => twinAt(list, path, at(0))), [null, null, null, null]);
  assert.equal(twinAt(list, at(2), at(3)), null);
  assert.equal(twinAt(list, at(1), null), null);
});

test("送って隠れている部品（下に固定した帯の後ろまで続く中身）には入れない", () => {
  const card: JsonObject = { type: "column", children: [t("か\u3099"), t("❤️")] };
  const page: JsonObject = { type: "column", children: [{ type: "scroll", children: [{ type: "column", children: [card] }] }, { type: "row", children: [t("買う")] }] };
  const pageBoxes: PartBox[] = [
    { path: [], rect: r(0, 0, 300, 600) },
    { path: at(0), rect: r(0, 0, 300, 540) },
    { path: at(0, 0), rect: r(0, 0, 300, 900) },
    { path: at(0, 0, 0), rect: r(0, 500, 300, 700) },
    { path: at(1), rect: r(0, 540, 300, 600) },
    { path: at(1, 0), rect: r(100, 550, 200, 590) },
  ];
  assert.deepEqual(nearestDrop(page, pageBoxes, 20, 560)?.target.parent, at(1));
  // 帯をつかんで少し動かしただけなら、元の所。
  assert.deepEqual(nearestDrop(page, pageBoxes, 20, 560, at(1))?.target, { parent: [], slot: "children", index: 1 });
  assert.deepEqual(nearestDrop(page, pageBoxes, 20, 530)?.target.parent, at(0, 0, 0));
});

test("一覧が画面いっぱいの画面では、1 件目より上なら一覧の上、ほかは一覧の下に入れる", () => {
  const list = (more: JsonObject = {}): JsonObject => ({ type: "async", source: "a", content: { type: "list", items: "${data.a.value}", template: { type: "row", children: [t("か\u3099")] }, ...more } });
  const [content, header, template] = [[{ slot: "content" }], [{ slot: "content" }, { slot: "header" }], [{ slot: "content" }, { slot: "template" }]];
  const listBoxes: PartBox[] = [
    { path: [], rect: r(0, 0, 300, 600) },
    { path: content, rect: r(0, 40, 300, 600) },
    { path: template, rect: r(0, 100, 300, 140) },
    { path: [...template, ...at(0)], rect: r(0, 100, 100, 140) },
  ];
  assert.deepEqual(nearestDrop(list(), listBoxes, 150, 60), { target: { parent: content, slot: "header", index: 0 }, hint: { path: template, edge: "top" } });
  assert.deepEqual(nearestDrop(list(), listBoxes, 150, 400), { target: { parent: content, slot: "footer", index: 0 }, hint: { path: content, edge: "inside" } });
  // 上の帯の所でも、一覧の上に。
  assert.equal(nearestDrop(list(), listBoxes, 150, 10)?.target.slot, "header");
  // もう文字があればその後ろ、縦の枠があればその中の最後。
  const headed = [...listBoxes, { path: header, rect: r(0, 40, 300, 90) }];
  assert.deepEqual(nearestDrop(list({ header: t("案内") }), headed, 150, 60), { target: { parent: content, slot: "header", index: 1 }, hint: { path: header, edge: "bottom" } });
  assert.deepEqual(nearestDrop(list({ footer: { type: "column", children: [t("a"), t("❤️")] } }), listBoxes, 150, 400)?.target, { parent: [...content, { slot: "footer" }], slot: "children", index: 2 });
  // 一覧と、下にもうある縦の並びのすき間なら、並びの先頭。
  const footed = [...listBoxes, { path: [...content, { slot: "footer" }], rect: r(0, 450, 300, 600) }];
  assert.deepEqual(nearestDrop(list({ footer: { type: "column", children: [t("a"), t("❤️")] } }), footed, 150, 400), { target: { parent: [...content, { slot: "footer" }], slot: "children", index: 0 }, hint: { path: [...content, { slot: "footer" }], edge: "top" } });
  assert.deepEqual(nearestDrop(list({ footer: t("a") }), footed, 150, 400)?.target, { parent: content, slot: "footer", index: 1 });
  // 1 件の形の中には、今までどおり入れられる。
  assert.deepEqual(nearestDrop(list(), listBoxes, 150, 120)?.target.parent, template);
  // 一覧そのものは、自分の上下に動かせない。
  assert.equal(nearestDrop(list(), listBoxes, 150, 400, content), null);
});

test("枠と文字 1 つで作ったボタンの上に落とすと、中でなく前か後ろに入れる", () => {
  const page: JsonObject = { type: "column", children: [{ type: "row", props: { alignment: "center" }, onTap: { type: "back" }, children: [t("か\u3099")] }, t("b")] };
  const pageBoxes: PartBox[] = [{ path: [], rect: r(0, 0, 300, 600) }, { path: at(0), rect: r(0, 100, 300, 140) }, { path: at(0, 0), rect: r(100, 110, 200, 130) }, { path: at(1), rect: r(0, 140, 300, 160) }];
  assert.deepEqual(nearestDrop(page, pageBoxes, 150, 115)?.target, { parent: [], slot: "children", index: 0 });
  assert.deepEqual(nearestDrop(page, pageBoxes, 150, 125)?.target, { parent: [], slot: "children", index: 1 });
});

test("横いっぱいの部品は、隣の行や余白を取った枠の中に入れず、前か後ろに並べ替える", () => {
  const page: JsonObject = { type: "column", children: [{ type: "row", children: [t("a"), t("b")] }, { type: "column", props: { padding: 16 }, children: [t("が"), t("c")] }, t("帯"), t("小")] };
  const pageBoxes: PartBox[] = [
    { path: [], rect: r(0, 0, 300, 600) },
    { path: at(0), rect: r(0, 0, 300, 40) },
    { path: at(0, 0), rect: r(0, 0, 60, 40) },
    { path: at(0, 1), rect: r(70, 0, 130, 40) },
    { path: at(1), rect: r(0, 40, 300, 200) },
    { path: at(1, 0), rect: r(16, 56, 284, 100) },
    { path: at(1, 1), rect: r(16, 100, 100, 184) },
    { path: at(2), rect: r(0, 200, 300, 260) },
    { path: at(3), rect: r(0, 260, 80, 280) },
  ];
  const top = (index: number) => ({ parent: [], slot: "children", index });
  assert.deepEqual(nearestDrop(page, pageBoxes, 150, 10, at(2))?.target, top(0));
  assert.deepEqual(nearestDrop(page, pageBoxes, 150, 30, at(2))?.target, top(1));
  assert.deepEqual(nearestDrop(page, pageBoxes, 150, 180, at(2))?.target, top(2));
  // 入りきる部品は、今までどおり中に入る。
  assert.deepEqual(nearestDrop(page, pageBoxes, 100, 20, at(3))?.target.parent, at(0));
  assert.deepEqual(nearestDrop(page, pageBoxes, 150, 180, at(3))?.target.parent, at(1));
  // これから足す横いっぱいの部品も、中身のある行には入れない。余白を取った枠と、空の行には入れる。
  assert.deepEqual(nearestDrop(page, pageBoxes, 150, 30, null, true)?.target, top(1));
  assert.deepEqual(nearestDrop(page, pageBoxes, 150, 30)?.target.parent, at(0));
  assert.deepEqual(nearestDrop(page, pageBoxes, 150, 180, null, true)?.target.parent, at(1));
  assert.deepEqual(nearestDrop({ type: "column", children: [{ type: "row", children: [] }] }, pageBoxes.slice(0, 2), 150, 30, null, true)?.target.parent, at(0));
  // 行いっぱいの部品でも、いまいる行の中では動かせる。
  const full = [...pageBoxes.filter((box) => box.path !== pageBoxes[2]?.path), { path: at(0, 0), rect: r(0, 0, 300, 40) }];
  assert.deepEqual(nearestDrop(page, full, 150, 20, at(0, 0))?.target.parent, at(0));
});

test("重ねる枠は最後に足す", () => {
  const stack: JsonObject = { type: "stack", children: [t("下"), t("上")] };
  const stackBoxes: PartBox[] = [{ path: [], rect: r(0, 0, 300, 600) }, { path: at(0), rect: r(0, 0, 300, 600) }, { path: at(1), rect: r(0, 0, 100, 40) }];
  assert.deepEqual(nearestDrop(stack, stackBoxes, 10, 10)?.target, { parent: [], slot: "children", index: 2 });
});

test("新しい画面（スクロールの中に縦の枠 1 つ）の下の空いた所に落とすと、枠の中の最後に入れる", () => {
  const page = (props: JsonObject, extra: JsonObject = {}, more: JsonObject[] = []): JsonObject => ({ type: "scroll", children: [{ type: "column", props, children: [t("見出し"), t("本文🎍")], ...extra }, ...more] });
  const rects: PartBox[] = [{ path: [], rect: r(0, 0, 300, 600) }, { path: at(0), rect: r(0, 0, 300, 100) }, { path: at(0, 0), rect: r(0, 0, 300, 40) }, { path: at(0, 1), rect: r(0, 50, 300, 90) }];
  const plain = { spacing: 12, padding: { bottom: 24 }, width: "fill" };
  assert.deepEqual(nearestDrop(page(plain), rects, 150, 400), { target: { parent: at(0), slot: "children", index: 2 }, hint: { path: at(0, 1), edge: "bottom" } });
  assert.deepEqual(nearestDrop(page(plain), rects, 150, 3)?.target, { parent: at(0), slot: "children", index: 0 });
  // 色や動きの付いた枠・ほかにも並ぶ物がある・その枠を動かしているときは、枠の外。
  assert.deepEqual(nearestDrop(page({ ...plain, background: "#fff" }), rects, 150, 400)?.target.parent, []);
  assert.deepEqual(nearestDrop(page(plain, { onTap: [] }), rects, 150, 400)?.target.parent, []);
  assert.deepEqual(nearestDrop(page(plain, {}, [t("後")]), rects, 150, 400)?.target.parent, []);
  assert.deepEqual(nearestDrop(page(plain), rects, 150, 400, at(0))?.target.parent, []);
});

test("写真のあるカードは、写真のある仲間のいない横並びには入れない", () => {
  const card: JsonObject = { type: "column", props: { width: "fill" }, children: [{ type: "image" }, t("板❤️")] };
  const page: JsonObject = { type: "column", children: [{ type: "row", children: [card, card] }, { type: "row", children: [t("帯"), { type: "button" }] }] };
  const pageBoxes: PartBox[] = [
    { path: [], rect: r(0, 0, 300, 600) },
    { path: at(0), rect: r(0, 0, 300, 100) },
    { path: at(0, 0), rect: r(0, 0, 145, 100) },
    { path: at(0, 1), rect: r(155, 0, 300, 100) },
    { path: at(1), rect: r(0, 100, 300, 160) },
    { path: at(1, 0), rect: r(0, 100, 100, 160) },
    { path: at(1, 1), rect: r(110, 100, 300, 160) },
  ];
  assert.deepEqual(nearestDrop(page, pageBoxes, 105, 150, at(0, 0))?.target, { parent: [], slot: "children", index: 2 });
  assert.deepEqual(nearestDrop(page, pageBoxes, 290, 50, at(0, 0))?.target, { parent: at(0), slot: "children", index: 2 });
  assert.deepEqual(nearestDrop(page, pageBoxes, 105, 50, at(1, 1))?.target.parent, at(0));
});

test("棚・質問・バナーなどの 1 区切りは、一覧の 1 件の中や写真の上でなく、その前か後ろに置く", () => {
  const item: JsonObject = { type: "column", children: [t("${item.name}"), t("${item.price}")] };
  const hero: JsonObject = { type: "stack", children: [{ type: "image", props: { url: "a" } }, t("冬の ❤️")] };
  const shelf: JsonObject = { type: "column", children: [t("見出し"), { type: "scroll", props: { axis: "horizontal" }, children: [t("a")] }] };
  const page: JsonObject = { type: "column", children: [hero, { type: "list", props: { items: "${data.x}" }, template: item }, shelf, t("文")] };
  const template = [...at(1), { slot: "template" }];
  const pageBoxes: PartBox[] = [
    { path: [], rect: r(0, 0, 300, 900) },
    { path: at(0), rect: r(0, 0, 300, 200) },
    { path: at(0, 0), rect: r(0, 0, 300, 200) },
    { path: at(0, 1), rect: r(20, 80, 200, 120) },
    { path: at(1), rect: r(0, 200, 300, 400) },
    { path: template, rect: r(0, 200, 300, 400) },
    { path: [...template, { slot: "children", index: 0 }], rect: r(0, 200, 300, 300) },
    { path: [...template, { slot: "children", index: 1 }], rect: r(0, 300, 300, 400) },
    { path: at(2), rect: r(0, 400, 300, 500) },
    { path: at(3), rect: r(0, 500, 300, 540) },
  ];
  const top = (index: number) => ({ parent: [], slot: "children", index });
  // 並べ替え：一覧・写真の上を通っても、その前か後ろ。
  assert.deepEqual(nearestDrop(page, pageBoxes, 150, 220, at(2))?.target, top(1));
  assert.deepEqual(nearestDrop(page, pageBoxes, 150, 370, at(2))?.target, top(2));
  assert.deepEqual(nearestDrop(page, pageBoxes, 150, 50, at(2))?.target, top(0));
  // 文字は、1 件の中にも写真の上にも置ける。
  assert.deepEqual(nearestDrop(page, pageBoxes, 150, 370, at(3))?.target.parent, template);
  assert.deepEqual(nearestDrop(page, pageBoxes, 150, 50, at(3))?.target.parent, at(0));
  // これから足す部品も同じ。1 件ごとに使う横いっぱいの部品（商品のカード）は、1 件の中に入れられる。
  assert.deepEqual(nearestDrop(page, pageBoxes, 150, 370, null, true, true)?.target, top(2));
  assert.deepEqual(nearestDrop(page, pageBoxes, 150, 150, null, true, true)?.target, top(1));
  assert.deepEqual(nearestDrop(page, pageBoxes, 150, 370, null, true)?.target.parent, template);
  // 幅の狭いものは、写真の上に置ける。1 件の中にあったものは、その中で動かせる。
  const badge = pageBoxes.map((box) => (box.path.length === 1 && box.path[0]?.index === 2 ? { ...box, rect: r(0, 400, 80, 430) } : box));
  assert.deepEqual(nearestDrop(page, badge, 150, 50, at(2))?.target.parent, at(0));
});
