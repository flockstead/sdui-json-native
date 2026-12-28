import assert from "node:assert/strict";
import { test } from "node:test";
import type { Json, JsonObject } from "../src/json.ts";
import { shownNode, withShownNode } from "../src/margin-box.ts";
import { placeNew } from "../src/placing.ts";
import { nodeAt } from "../src/tree.ts";

const placed = () => {
  const found = placeNew({ type: "column", children: [] }, { parent: [], slot: "children", index: 0 }, "button", []);
  assert.ok(found !== null);
  return found;
};
const PERIOD = "${env.now < timestamp('2026-12-31T23:59:59+09:00')}";

test("余白の箱に入ったボタンの出す期間・出入りの動きは、箱に付ける（出ないときに余白を残さない）", () => {
  const { root, path } = placed();
  const box = path.slice(0, -1);
  const button = nodeAt(root, path) as JsonObject;
  const next = withShownNode(root, path, { ...button, visible: PERIOD, transition: "fade", id: "a" }) as JsonObject;
  assert.deepEqual([nodeAt(next, box)?.visible, nodeAt(next, box)?.transition], [PERIOD, "fade"]);
  const inner = nodeAt(next, path) as JsonObject;
  assert.deepEqual([inner.visible, inner.transition, inner.id], [undefined, undefined, "a"]);
  // ボタンを文字に変えたら、文字のほうに付ける。
  const text = withShownNode(next, path, { type: "text", visible: PERIOD }) as JsonObject;
  assert.deepEqual([nodeAt(text, box)?.visible, nodeAt(text, path)?.visible], [undefined, PERIOD]);
  // 右の欄には、ボタンのものとして出る。外すと、置いたときの形に戻る。
  const shown = shownNode(next, path, inner);
  assert.equal(shown.visible, PERIOD);
  const { visible: _, transition: __, id: ___, ...plain } = shown;
  assert.deepEqual(withShownNode(next, path, plain), root);
});

test("前に中のボタンへ付けた条件は、次に直したときに箱へ移す。両方にあれば混ぜない", () => {
  const { root, path } = placed();
  const button = nodeAt(root, path) as JsonObject;
  const step = path[0]?.index ?? 0;
  const old = { ...root, children: (root.children as Json[]).map((box, i) => (i === step ? { ...(box as JsonObject), children: [{ ...button, visible: PERIOD }] } : box)) } as JsonObject;
  assert.equal(shownNode(old, path, nodeAt(old, path) as JsonObject).visible, PERIOD);
  const moved = withShownNode(old, path, { ...button, visible: PERIOD, id: "b" }) as JsonObject;
  assert.equal(nodeAt(moved, path.slice(0, -1))?.visible, PERIOD);
  const both = { ...old, children: (old.children as JsonObject[]).map((box, i) => (i === step ? { ...box, visible: "${state.a}" } : box)) } as JsonObject;
  assert.equal(shownNode(both, path, nodeAt(both, path) as JsonObject).visible, PERIOD);
  assert.equal(nodeAt(withShownNode(both, path, { ...button, id: "c" }), path.slice(0, -1))?.visible, "${state.a}");
});

test("箱に入っていない部品は、そのまま", () => {
  const root: JsonObject = { type: "column", children: [{ type: "text", props: { text: "あ" } }] };
  const path = [{ slot: "children", index: 0 }];
  assert.deepEqual(withShownNode(root, path, { type: "text", visible: PERIOD }), { type: "column", children: [{ type: "text", visible: PERIOD }] });
});
