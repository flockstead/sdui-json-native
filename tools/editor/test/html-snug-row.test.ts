// 値段入りのボタン・入力欄とボタンの行（html-snug-row.ts）。
import assert from "node:assert/strict";
import { test } from "node:test";
import type { FigmaNode } from "../src/layout-tree.ts";
import { naturalWidths } from "../src/html-text-fit.ts";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";
import { snugRow } from "../src/html-snug-row.ts";

const word = (characters: string, natural: number, lines = 1): FigmaNode => {
  const node: FigmaNode = { type: "TEXT", name: characters, characters, width: natural, height: 20 * lines, fontSize: 16, layoutSizingHorizontal: "HUG", layoutSizingVertical: "HUG" };
  naturalWidths.set(node, natural);
  return node;
};
const button = (children: FigmaNode[], width: number, over: Partial<FigmaNode> = {}): FigmaNode => ({
  type: "FRAME", name: "button", width, height: 44, layoutMode: "HORIZONTAL", itemSpacing: 8, paddingLeft: 15, paddingRight: 15, layoutSizingHorizontal: "HUG", layoutSizingVertical: "HUG",
  fills: [{ type: "SOLID", color: { r: 1, g: 0.7, b: 0 } }], children, ...over,
});

test("中身の幅ちょうどに縮んだ、文字を 2 つ並べたボタンは、中もみな中身なりにする", () => {
  const label = word("ADD TO BAG", 46);
  label.layoutSizingHorizontal = "FILL";
  const price = word("$26.00", 28);
  price.layoutSizingHorizontal = "FIXED";
  assert.equal(snugRow(button([label, price], 112), 390), true);
  assert.deepEqual([label.layoutSizingHorizontal, price.layoutSizingHorizontal], ["HUG", "HUG"]);
});

test("幅を決めたボタン・文字が 1 つ・入りきらない見込み・両端に配る並びは変えない", () => {
  const pair = (): FigmaNode[] => [word("ADD TO BAG", 46), word("$26.00", 28)];
  assert.equal(snugRow(button(pair(), 112), 390), true);
  assert.equal(snugRow(button(pair(), 115), 390), false); // 中身より 3 広い
  assert.equal(snugRow(button([word("ADD TO BAG", 46)], 76), 390), false);
  assert.equal(snugRow(button(pair(), 112), 150), false);
  assert.equal(snugRow(button(pair(), 112, { primaryAxisAlignItems: "SPACE_BETWEEN" }), 390), false);
  assert.equal(snugRow(button(pair(), 76, { layoutMode: "VERTICAL" }), 390), false); // 縦に積んだカード
  assert.equal(snugRow(button([], 30), 390), false);
});

const box = (partial: Partial<SnapshotBox>): SnapshotBox => ({ tag: "div", name: "div", kind: "element", x: 0, y: 0, width: 390, height: 40, style: {}, children: [], ...partial });
const body = (children: SnapshotBox[]): SnapshotBox => box({ tag: "body", name: "body", height: 800, viewportWidth: 390, viewportHeight: 800, children });
type Node = { type?: string; props?: Record<string, unknown>; children?: Node[] };
const nodes = (n: Node): Node[] => [n, ...(n.children ?? []).flatMap(nodes)];

test("入力欄とボタンの行は、入力欄が残りの幅を取り、ボタンは広がらない", () => {
  const field = box({ tag: "input", name: "input", x: 15, width: 288, style: { display: "block" }, field: { type: "email", placeholder: "メールアドレス" } });
  const send = box({ tag: "button", name: "button", kind: "text", text: "登録", x: 303, width: 72, textWidth: 32, style: { display: "inline-block", "background-color": "rgb(0, 0, 0)", "text-align": "center" } });
  const cell = box({ tag: "span", name: "span", x: 303, width: 72, style: { display: "table-cell" }, children: [send] });
  const { document } = htmlToDocument(body([box({ x: 15, width: 360, style: { display: "table" }, children: [field, cell] })]));
  const row = nodes(document.body as Node).find((n) => n.type === "row")!;
  assert.deepEqual(row.children!.map((c) => c.props?.width === "fill"), [true, false], JSON.stringify(row));
});
