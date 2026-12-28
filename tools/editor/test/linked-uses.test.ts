import assert from "node:assert/strict";
import { test } from "node:test";
import { detachComponent } from "../src/component-detach.ts";
import type { Json, JsonObject } from "../src/json.ts";
import { linkedComponents, linkedUses } from "../src/linked-uses.ts";
import { placedNode } from "../src/tree.ts";

const use = (name: string): JsonObject => ({ type: `@component/${name}` });
const table: JsonObject = { tabs: { body: placedNode("template:segmentTabs") }, form: { body: { type: "column", children: [placedNode("textField")] } }, card: { body: { type: "text", props: { text: "札" } } } };
const page = (...children: Json[]): JsonObject => ({ version: 1, components: table, body: { type: "column", children } });
const at = (index: number) => [{ slot: "children", index }];

test("中にタブ・入力欄を持つコンポーネントを 2 つ置いたときだけ知らせる", () => {
  for (const name of ["tabs", "form"]) {
    assert.deepEqual(linkedUses(page(use(name), use(name)), name), ["/body/children/0", "/body/children/1"], name);
    assert.deepEqual(linkedUses(page(use(name)), name), [], name);
  }
  assert.deepEqual(linkedUses(page(use("card"), use("card")), "card"), []);
  // 店の共通のコンポーネントも見る。
  const shared = { version: 1, body: { type: "column", children: [use("tabs"), use("tabs")] } };
  assert.deepEqual(linkedComponents([{ name: "a", draft: shared }, { name: "b", draft: null }], table, (name) => name).map((found) => found.at), ["/body/children/1"]);
});

test("片方を切り離すと、タブも入力欄も別々に動く", () => {
  for (const [name, own] of [["tabs", "tab"], ["form", "form.textField"]] as const) {
    const made = detachComponent(page(use(name), use(name)), at(1));
    assert.ok(made.ok);
    const body = JSON.stringify((made.value.document.body as JsonObject).children);
    assert.ok(body.includes(`"${own}2"`), body);
    assert.ok(!body.includes(`"${own}"`) && !body.includes(`state.${own} `), body);
    // 1 つだけのものは、画面のほかの所が読んでいるかもしれないので、名前を変えない。
    const alone = detachComponent(page(use(name)), at(0));
    assert.ok(alone.ok && JSON.stringify(alone.value.document.body).includes(`"${own}"`));
  }
});
