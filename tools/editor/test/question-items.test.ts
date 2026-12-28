import assert from "node:assert/strict";
import { test } from "node:test";

import type { Json, JsonObject } from "../src/json.ts";
import { copyUnit } from "../src/margin-box.ts";
import { templateInfo } from "../src/part-names.ts";
import { placedNode } from "../src/tree.ts";
import { isQuestionItem, questionItemAt } from "../src/question-items.ts";
import { clickTarget, dragTarget } from "../src/select.ts";
import { stateToShow } from "../src/state-to-show.ts";
import { nodeAt, updateAt, type Path } from "../src/tree.ts";

const at = (...indexes: number[]): Path => indexes.map((index) => ({ slot: "children", index }));
const page: JsonObject = { type: "scroll", children: [{ type: "column", children: [{ type: "text", props: { text: "はじめての方へ" } }, placedNode("template:faq")] }] };
const group = at(0, 1);
const items = (root: Json) => nodeAt(root, group)?.children as JsonObject[];

test("質問を押すと、まとまりでなくその 1 組を選び、答えが開いて見える", () => {
  const item = [...group, ...at(1)];
  for (const inside of [at(0), at(0, 0), at(1), at(2)]) {
    assert.deepEqual(clickTarget([...item, ...inside], null, "click", page), item);
    assert.deepEqual(clickTarget([...item, ...inside], [...group, ...at(0)], "click", page), item);
  }
  assert.deepEqual(clickTarget([...item, ...at(0, 0)], item, "enter", page), [...item, ...at(0)]);
  assert.deepEqual(dragTarget([...item, ...at(0, 0)], null, "click", page), group);
  assert.deepEqual(stateToShow(page, item, { state: null }), { faq2: true });
  assert.equal(stateToShow(page, group, { state: null }), null);
  const boxed: JsonObject = { type: "column", children: [{ type: "text" }, { type: "column", children: [{ type: "text" }, placedNode("template:faq")] }] };
  assert.deepEqual(clickTarget(at(1, 1, 0, 0), null, "click", boxed), at(1), "カードの中なら、1 回目は外のまとまり");
});

test("質問の文・答え・線のどれを選んで複製しても、1 組増える", () => {
  for (const inside of [[], at(0), at(0, 0), at(1), at(2)]) {
    const copied = copyUnit(page, [...group, ...at(1), ...inside]);
    assert.equal(items(copied?.root ?? null).length, 4);
    assert.ok(items(copied?.root ?? null).every(isQuestionItem));
    assert.equal(new Set(items(copied?.root ?? null).map((item) => JSON.stringify((item.children as JsonObject[])[0]?.onTap))).size, 4, "別々に開く");
    assert.deepEqual(copied?.path.slice(0, 3), [...group, ...at(2)]);
  }
});

test("線を消しても、答えに写真を足しても、名前は「質問と答え」のまま", () => {
  const changed = (children: (own: JsonObject[]) => JsonObject[]) => updateAt(page, [...group, ...at(0)], (node) => ({ ...node, children: children(node.children as JsonObject[]) })) as JsonObject;
  for (const root of [changed((own) => own.slice(0, 2)), changed(([row, answer, line]) => [row, { type: "column", visible: answer?.visible ?? null, children: [answer, { type: "image" }] }, line] as JsonObject[])]) {
    assert.equal(templateInfo(items(root)[0] ?? null)?.label, "質問と答え");
    assert.equal(templateInfo(nodeAt(root, group))?.label, "押すと開く質問");
  }
  const orphan = changed((own) => own.slice(1));
  assert.equal(questionItemAt(orphan, [...group, ...at(0, 0)]), null);
  assert.notEqual(templateInfo(items(orphan)[0] ?? null)?.label, "質問と答え");
});
