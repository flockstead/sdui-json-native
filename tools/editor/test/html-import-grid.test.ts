// grid の列の幅の写し方（規則ごとの架空の HTML を総当たりで作って比べたとき、列の幅がそろわない grid が全部ずれていた）。
import assert from "node:assert/strict";
import { test } from "node:test";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";
import type { JsonObject } from "../src/json.ts";
import { plainBody as body, plainBox as box } from "./html-page.ts";
import { nodes, props } from "./node-paths.ts";

const text = (t: string, x: number, y: number, width: number): SnapshotBox => box({ kind: "text", tag: "b", name: "b", text: t, x, y, width, height: 20, style: { "font-size": "14px" } });
const rows = (document: unknown): JsonObject[] =>
  nodes(document).filter((o) => o.type === "row" && JSON.stringify(o).includes("項目"));

/** padding 16 の grid（中身 358）に、列の幅 `widths`・すき間 8 で `n` 個のセルを置く。 */
function grid(widths: number[], n: number): SnapshotBox {
  const cells = Array.from({ length: n }, (_, i) => {
    const col = i % widths.length;
    const x = 16 + widths.slice(0, col).reduce((a, b) => a + b + 8, 0);
    const y = 16 + Math.floor(i / widths.length) * 60;
    return box({ name: "div.cell", x, y, width: widths[col]!, height: 52, style: { "background-color": "rgb(243, 243, 243)" }, children: [text(`項目${i + 1}`, x + 8, y + 8, 36)] });
  });
  return box({ name: "div.grid", height: 16 + Math.ceil(n / widths.length) * 60, style: { display: "grid", "column-gap": "8px", "row-gap": "8px", "padding-left": "16px", "padding-right": "16px", "padding-top": "16px", "padding-bottom": "16px" }, children: cells });
}

test("列の幅がそろわない grid（100px 1fr）は、固定の列を描いた幅にし、右の端まで届く列が残りを取る", () => {
  const found = rows(htmlToDocument(body([grid([100, 250], 3)])).document);
  assert.deepEqual((found[0]!.children as JsonObject[]).map((k) => props(k).width), [100, "fill"], JSON.stringify(found));
  // 最後の短い行の 1 つ目も、列の幅 100 のまま。
  assert.deepEqual((found[1]!.children as JsonObject[]).map((k) => props(k).width), [100], JSON.stringify(found));
});

test("1fr 2fr も、左の列を描いた幅にして右の列が残りを取る", () => {
  const found = rows(htmlToDocument(body([grid([114, 236], 4)])).document);
  for (const row of found) assert.deepEqual((row.children as JsonObject[]).map((k) => props(k).width), [114, "fill"], JSON.stringify(row));
});

test("同じ幅の列（1fr 1fr・repeat(3, 1fr)）は、折り返す列を書けないアプリに向けては行ごとに等分に伸ばす", () => {
  const found = rows(htmlToDocument(body([grid([114, 114, 114], 6)]), { library: "0.2.0" }).document);
  assert.deepEqual((found[0]!.children as JsonObject[]).map((k) => props(k).width), ["fill", "fill", "fill"]);
});
