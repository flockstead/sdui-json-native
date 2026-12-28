// 親の幅の割合で決めた子（flex: 1 と flex: 2、1fr 2fr、width: 40%）の取り込み。描いた幅に固めず、残りを比で分ける幅（weight）にする。
import assert from "node:assert/strict";
import { test } from "node:test";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";
import { ratioOf } from "../src/html-weights.ts";
import type { JsonObject } from "../src/json.ts";
import { validate } from "./schema.ts";

const box = (p: Partial<SnapshotBox>): SnapshotBox => ({ tag: "div", name: "div", kind: "element", x: 0, y: 0, width: 390, height: 60, style: { display: "block" }, children: [], ...p });
/** 地の色のある、割合の幅（`written` で変えられる）の子。 */
const part = (x: number, width: number, more: Partial<SnapshotBox> = {}): SnapshotBox => box({ x, width, style: { display: "block", "background-color": "rgb(238, 238, 238)" }, written: { width: "ratio" }, ...more });
const row = (children: SnapshotBox[], style: Record<string, string> = {}): SnapshotBox => box({ style: { display: "flex", "flex-direction": "row", ...style }, children });

/** 節 1 つのページを取り込み、割合の子を持つ row の、間と、子の種類・幅・比。 */
function shares(child: SnapshotBox): unknown {
  const document = htmlToDocument(box({ tag: "body", name: "body", height: 800, viewportWidth: 390, viewportHeight: 800, children: [child] })).document;
  assert.deepEqual(validate(document as unknown as JsonObject), []);
  const find = (node: JsonObject): JsonObject | undefined => (node.type === "row" ? node : ((node.children ?? []) as JsonObject[]).map(find).find((n) => n !== undefined));
  const found = find(document.body as JsonObject);
  if (found === undefined) return undefined;
  const props = (node: JsonObject): JsonObject => (node.props ?? {}) as JsonObject;
  return [props(found).spacing ?? 0, ...((found.children ?? []) as JsonObject[]).map((k) => [k.type === "spacer" ? "spacer" : "part", props(k).width ?? null, props(k).weight ?? null])];
}

test("行を埋める割合の子は、描いた幅の比で残りを分ける。決まった幅の子はそのまま", () => {
  assert.deepEqual(shares(row([part(0, 130), part(130, 260)])), [0, ["part", "fill", null], ["part", "fill", 2]]);
  const fixed = part(300, 90, { written: { width: "fixed" } });
  assert.deepEqual(shares(row([part(0, 100), part(100, 200), fixed])), [0, ["part", "fill", null], ["part", "fill", 2], ["part", 90, null]]);
});

test("行に空きがあれば、空きも比で取る spacer を、揃えのとおりの場所に置く", () => {
  assert.deepEqual(shares(row([part(0, 156)])), [0, ["part", "fill", 2], ["spacer", null, 3]]);
  assert.deepEqual(shares(row([part(234, 156)], { "justify-content": "flex-end" })), [0, ["spacer", null, 3], ["part", "fill", 2]]);
  assert.deepEqual(shares(row([part(78, 234)], { "justify-content": "center" })), [0, ["spacer", null, null], ["part", "fill", 3], ["spacer", null, null]]);
});

test("縦に積んだ割合の幅の子は、左右の空きと比で分ける行に包む。px の幅・上限で止まった幅・いっぱいの幅は包まない", () => {
  const stacked = (child: SnapshotBox): unknown => shares(box({ height: 140, style: { display: "block", "background-color": "rgb(255, 255, 0)" }, children: [part(0, 390, { y: 0, written: {} }), { ...child, y: 80 }] }));
  assert.deepEqual(stacked(part(39, 312)), [0, ["spacer", null, null], ["part", "fill", 8], ["spacer", null, null]]);
  assert.deepEqual(stacked(part(0, 312)), [0, ["part", "fill", 4], ["spacer", null, null]]);
  assert.equal(stacked(part(39, 312, { written: { width: "fixed" } })), undefined);
  assert.equal(stacked(part(39, 312, { style: { display: "block", "background-color": "rgb(238, 238, 238)", "max-width": "312px" } })), undefined);
  assert.equal(stacked(part(0, 390)), undefined);
});

test("描いた幅の比は、小さな整数で書けるなら整数、書けなければいちばん小さい幅を 1 とした小数", () => {
  assert.deepEqual(ratioOf([130, 260]), [1, 2]);
  assert.deepEqual(ratioOf([117.2, 175.4]), [2, 3]);
  assert.deepEqual(ratioOf([10, 10]), [1, 1]);
  assert.deepEqual(ratioOf([100, 377.77, 1237.5]), [1, 3.778, 12.375]);
  assert.deepEqual(ratioOf([0, 0]), [1, 1]);
  assert.deepEqual(ratioOf([]), []);
});

test("割合の幅のインラインの箱を並べた段落（45% ずつ）は、折り返す row にせず、割合のまま分ける", () => {
  const button = (x: number, written: SnapshotBox["written"]): SnapshotBox => part(x, 175.5, { style: { display: "inline-block", "background-color": "rgb(238, 238, 238)" }, written });
  const line = (written: SnapshotBox["written"]): SnapshotBox => box({ children: [button(0, written), button(180, written)] });
  const got = shares(line({ width: "ratio" })) as Array<unknown[]>;
  assert.deepEqual(got.slice(1, 3).map((k) => (k as unknown[])[1]), ["fill", "fill"]);
  assert.equal(got[0], 5, "描いた間 4.5 は整数にする");
  assert.deepEqual((shares(line({ width: "fixed" })) as Array<unknown[]>).slice(1).map((k) => (k as unknown[])[1]), [175.5, 175.5]);
});
