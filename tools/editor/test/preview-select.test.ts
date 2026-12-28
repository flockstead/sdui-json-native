import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { after, before, test } from "node:test";
import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer, type ViteDevServer } from "vite";
import type { Json } from "../src/json.ts";
import { newNode, type Path } from "../src/tree.ts";
import { PART_GROUPS } from "../src/catalog.ts";

let server: ViteDevServer;
let ScreenPreview: ComponentType<{ document: Json; selected?: Path | null; onSelect: () => void }>;

before(async () => {
  server = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), logLevel: "silent", server: { middlewareMode: true, ws: false, watch: null }, optimizeDeps: { noDiscovery: true }, appType: "custom" });
  ({ ScreenPreview } = (await server.ssrLoadModule("/src/ScreenPreview.tsx")) as { ScreenPreview: typeof ScreenPreview });
});
after(() => server.close());

/** 選ぶ印（data-path）の付いた部品のパス。 */
function selectable(body: Json): string[] {
  const html = renderToStaticMarkup(createElement(ScreenPreview, { document: { version: 1, body }, onSelect: () => undefined }));
  return [...html.matchAll(/data-path="([^"]*)"/g)].map((match) => (match[1] as string).replaceAll("&quot;", '"'));
}

test("row・column の template を項目の数だけ描き、選べるのは 1 つだけ", () => {
  const draw = (body: Json) => renderToStaticMarkup(createElement(ScreenPreview, { document: { version: 1, state: { colors: ["赤", "青❤️"] }, body }, onSelect: () => undefined }));
  const template: Json = { type: "text", props: { text: "${index}:${item}" } };
  for (const props of [{ items: "${state.colors}" }, { items: "${state.colors}", wrap: true }] as Json[]) {
    for (const type of ["row", "column"]) {
      const body: Json = { type, props, template };
      const html = draw(body);
      assert.ok(html.includes("0:赤") && html.includes("1:青❤️"), html);
      assert.equal(selectable({ type, props: { items: ["赤", "青"] }, template }).filter((path) => path.includes("template")).length, 1);
    }
  }
  const empty = draw({ type: "row", props: { items: [] }, template });
  assert.ok(!empty.includes("0:"));
});

const first = JSON.stringify([{ slot: "children", index: 0 }]);

test("どの部品も、キャンバスで押して選べる（絵のいちばん外に選ぶ印が付く）", () => {
  const text: Json = { type: "text", props: { text: "抹茶 🍵" } };
  const types = PART_GROUPS.flatMap((group) => group.parts.map((part) => part.type));
  const nodes = [
    ...types.map(newNode),
    // 並べるものがある一覧（置いたばかりの、空の案内の枠とは別の描き方）。
    ...["list", "grid", "pager", "swipeCards"].map((type) => ({ type, props: { items: [1, 2] }, template: text })),
    { type: "list", props: { items: [1, 2], anchor: "bottom" }, template: text },
    { type: "list", props: { items: [1, 2], axis: "horizontal" }, template: text },
    ...["list", "swipeCards"].map((type) => ({ type, props: { items: [] }, template: text, empty: text })),
    { type: "image", props: { url: "${data.a.b}" } },
    { type: "image", props: { url: "" } },
    ...["rect", "circle"].flatMap((shape) => [{ type: "skeleton", props: { shape } }, { type: "progress", props: { shape, value: 0.5 } }]),
  ];
  const missing = (nodes as Json[]).filter((node) => !selectable({ type: "column", children: [node] }).includes(first)).map((node) => JSON.stringify(node).slice(0, 120));
  // panel は閉じている間は描かない（レイヤーから選ぶと開く）。
  assert.deepEqual(missing.filter((node) => !node.includes('"panel"')), []);
});

test("残りを等分する子は、余白・枠線が違っても、入れ子でも同じ大きさから分ける（端末は等分）", () => {
  const box = (props: { [key: string]: Json }, children: Json[] = []): Json => ({ type: "column", props, children });
  const flexes = (body: Json) => [...renderToStaticMarkup(createElement(ScreenPreview, { document: { version: 1, body }, onSelect: () => undefined })).matchAll(/flex:(1 1 [^;"]+)/g)].map((m) => m[1]).slice(1).sort(); // 1 つ目は画面そのものの枠
  const row = (...children: Json[]): Json => ({ type: "row", props: { width: "fill" }, children });
  assert.deepEqual(flexes(row(box({ width: "fill" }), box({ width: "fill", padding: 12 }))), ["1 1 24px", "1 1 24px"]);
  assert.deepEqual(flexes(row(box({ width: "fill" }), box({ width: "fill", padding: { start: 30 }, border: { width: 2, color: "#000000" } }), { type: "spacer" })), ["1 1 32px", "1 1 32px", "1 1 32px"]);
  assert.deepEqual(flexes(row(box({ width: "fill", padding: 12 }), box({ width: "fill", padding: 12 }), box({ width: 50, padding: 20 }))), ["1 1 0", "1 1 0"]);
  assert.deepEqual(flexes({ type: "column", props: { width: "fill", height: 300 }, children: [box({ height: "fill" }), box({ height: "fill", padding: { top: 25 } })] }), ["1 1 25px", "1 1 25px"]);
  assert.deepEqual(flexes(row({ type: "row", children: [box({ width: "fill" }), box({ width: "fill", padding: 10 })] }, box({ width: "fill", padding: 40 }))), ["1 1 20px", "1 1 20px", "1 1 80px", "1 1 80px"]);
});

test("画面を開いたときに出すパネルは、直しているキャンバスでは選ぶまで閉じておき、見本の絵では開く", () => {
  const document: Json = { version: 1, state: { ui: { panel: true } }, body: { type: "column", children: [{ type: "panel", props: { bind: "ui.panel" }, children: [{ type: "text", props: { text: "冬のお知らせ" } }] }] } };
  const draw = (props: object) => renderToStaticMarkup(createElement(ScreenPreview, { document, ...props } as { document: Json; onSelect: () => void }));
  assert.ok(!draw({ onSelect: () => undefined }).includes("冬のお知らせ"));
  assert.ok(draw({ onSelect: () => undefined, selected: [{ slot: "children", index: 0 }] }).includes("冬のお知らせ"));
  assert.ok(draw({}).includes("冬のお知らせ"));
});

test("残りを分ける比 weight は flex-grow にし、余白の違う子も比どおりに分ける（合計が 1 より小さければ倍にする）", () => {
  const box = (props: { [key: string]: Json }): Json => ({ type: "column", props: { width: "fill", ...props }, children: [] });
  const flexes = (body: Json) => [...renderToStaticMarkup(createElement(ScreenPreview, { document: { version: 1, body }, onSelect: () => undefined })).matchAll(/flex:([\d.]+ 1 [^;"]+)/g)].map((m) => m[1]).slice(1); // 1 つ目は画面そのものの枠
  const row = (...children: Json[]): Json => ({ type: "row", props: { width: "fill" }, children });
  assert.deepEqual(flexes(row(box({}), box({ weight: 2 }), { type: "spacer", props: { weight: 3 } })), ["1 1 0", "2 1 0", "3 1 0"]);
  // 比 1 つ分の余白がいちばん大きい子（24 ÷ 1）にそろえる: 24 と 48。
  assert.deepEqual(flexes(row(box({ padding: 12 }), box({ padding: 12, weight: 2 }))), ["1 1 24px", "2 1 48px"]);
  assert.deepEqual(flexes(row(box({ weight: 0.25 }), box({ weight: 0.5 }))), ["1 1 0", "2 1 0"]);
  // 読めない比・固定の幅の子の比は使わない。枠を持たない async は中身の比。
  assert.deepEqual(flexes(row(box({ weight: 0 }), box({ width: 40, weight: 5 }), box({ weight: "${1 + 1}" }))), ["1 1 0", "2 1 0"]);
  const slot: Json = { type: "async", source: "a", content: box({ weight: 2 }) };
  assert.equal(flexes(row(box({}), slot)).includes("2 1 0"), true);
  // row の中で残りを分け合う部品は、どれも比のとおりに分ける。
  const items = { items: [1], weight: 2 };
  for (const [type, props] of Object.entries({ slider: {}, progress: { value: 0.5 }, skeleton: {}, table: { columns: ["色"], rows: [["赤"]] }, chart: { type: "bar", labels: ["春"], series: [{ values: [1] }] }, list: items, grid: { ...items, columns: 2 }, pager: items, swipeCards: items, textField: {}, toggle: {}, picker: { options: [] }, datePicker: {}, calendar: {}, divider: {}, markdown: { text: "a" }, html: { text: "a" }, scroll: { axis: "horizontal" } } as Record<string, { [key: string]: Json }>)) {
    const part: Json = { type, props: { ...props, weight: 2 }, template: { type: "text", props: { text: "a" } }, children: [] };
    assert.equal(flexes(row(part, { type: "spacer", props: { weight: 3 } })).includes("2 1 0"), true, type);
    assert.equal(flexes(row({ type: "text", props: { text: "x" } }, { ...part, props: { ...props, weight: 0.5 } })).includes("1 1 0"), true, `${type} 0.5`);
  }
  assert.deepEqual(flexes({ type: "column", props: { height: 300 }, children: [{ type: "column", props: { height: "fill", weight: 2 } }, { type: "column", props: { height: "fill" } }] }), ["2 1 0", "1 1 0"]);
});

test("0 件のときに出すものの中を選ぶと、並べるものがあっても 0 件の見た目を描く", () => {
  for (const type of ["list", "grid", "pager", "swipeCards"]) {
    const body: Json = { type: "column", children: [{ type, props: { items: ["赤い板", "青い板"] }, template: { type: "text", props: { text: "${item}" } }, empty: { type: "column", children: [{ type: "text", props: { text: "まだありません" } }] } }] };
    const draw = (selected: Path | null) => renderToStaticMarkup(createElement(ScreenPreview, { document: { version: 1, body }, selected, onSelect: () => undefined }));
    const list = { slot: "children", index: 0 } as const;
    for (const path of [null, [list], [list, { slot: "template" }]] as const) assert.ok(draw(path).includes("赤い板") && !draw(path).includes("まだありません"), type);
    const empty = draw([list, { slot: "empty" }, { slot: "children", index: 0 }]);
    assert.ok(empty.includes("まだありません") && !empty.includes("赤い板"), type);
  }
});

test("自分でスクロールする list・grid は、キャンバスでも送れる（下に足したものを押せるように）", () => {
  const draw = (type: string, props: Json) => renderToStaticMarkup(createElement(ScreenPreview, { document: { version: 1, body: { type, props: { ...(props as object), items: [1, 2] }, template: { type: "text", props: { text: "板 🏂" } } } }, onSelect: () => undefined }));
  for (const html of [draw("list", {}), draw("grid", { columns: 2 })]) assert.match(html, /data-sdui-scroll="vertical"[^>]*overflow-x:hidden;overflow-y:auto/);
  assert.match(draw("list", { axis: "horizontal" }), /overflow-x:auto;overflow-y:hidden/);
});

test("重ねた層には後ろへ届く印、その中の並べるだけの枠には自分では押されない印が付く（コンポーネント・くり返しの写しは押せるまま）", () => {
  const text: Json = { type: "text", props: { text: "新作" } };
  const body: Json = { type: "stack", children: [{ type: "column", children: [text] }, { type: "column", props: { padding: { top: 300 } }, children: [text, { type: "@component/box" }] }, { type: "column", props: { background: "#FFFFFF" }, children: [text] }] };
  const document: Json = { version: 1, components: { box: { body: { type: "column", children: [text] } } }, body };
  const draw = (props: object) => renderToStaticMarkup(createElement(ScreenPreview, { document, ...props } as { document: Json; onSelect: () => void }));
  const html = draw({ onSelect: () => undefined });
  assert.equal([...html.matchAll(/data-see-through=/g)].length, 2);
  const clear = [...html.matchAll(/data-path="([^"]*)" data-clear=/g)].map((match) => JSON.parse((match[1] as string).replaceAll("&quot;", '"')).map((step: { index: number }) => step.index).join("/"));
  assert.deepEqual(clear, ["", "0", "1"]);
  const hidden: Json = { type: "stack", children: [text, { type: "column", props: { opacity: 0 }, children: [text] }] };
  assert.equal([...renderToStaticMarkup(createElement(ScreenPreview, { document: { version: 1, body: hidden }, onSelect: () => undefined })).matchAll(/data-invisible=/g)].length, 1);
  assert.ok(!/data-(see-through|clear|invisible)=/.test(draw({})), "選べない見本には付けない");
});
