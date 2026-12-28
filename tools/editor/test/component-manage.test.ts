import assert from "node:assert/strict";
import { test } from "node:test";
import { componentView } from "../src/component-edit.ts";
import { canRenameComponent, containsComponent, holdsItself, ownComponents, removeComponent, renameComponent, unusedComponents, withoutIdleComponents } from "../src/component-manage.ts";
import { uniqueComponentName } from "../src/components.ts";
import type { Json, JsonObject } from "../src/json.ts";
import { checkDrafts } from "../src/release-check.ts";
import { countRows, EMPTY_TABLE, rowsOf, withTranslation, type TranslateResource } from "../src/translate.ts";

const use = (name: string): JsonObject => ({ type: `@component/${name}` });
const box = (...children: JsonObject[]): JsonObject => ({ type: "column", children });
const screen = (): JsonObject => ({
  version: 1,
  components: { 夏のカード: { body: box() }, "が": { body: box(use("夏のカード")) }, 余り: { body: box(use("が")) } },
  body: box(use("夏のカード"), use("が"), use("店の棚")),
});

test("この画面のコンポーネントを、探す文字で絞って出す", () => {
  assert.deepEqual(new Set(ownComponents(screen(), "")), new Set(["夏のカード", "が", "余り"]));
  assert.deepEqual(ownComponents(screen(), "カード"), ["夏のカード"]);
  assert.deepEqual(ownComponents(null, ""), []);
  assert.deepEqual(ownComponents({ version: 1, body: box() }, ""), []);
});

test("中身を直している間は、自分を含むコンポーネントを出さない", () => {
  assert.deepEqual(ownComponents(componentView(screen(), "夏のカード"), ""), []);
  assert.deepEqual(ownComponents(componentView(screen(), "余り"), "").length, 2);
  // 互いに使い合う壊れた定義でも止まる。
  assert.equal(containsComponent("a", "c", { a: { body: use("b") }, b: { body: use("a") } }), false);
});

test("どこでも使っていないものだけ消せる", () => {
  assert.deepEqual(unusedComponents(screen()), ["余り"]);
  assert.equal(removeComponent(screen(), "が"), null);
  assert.equal(removeComponent(screen(), "無い"), null);
  const removed = removeComponent(screen(), "余り")!;
  assert.deepEqual(Object.keys(removed.components as JsonObject), ["夏のカード", "が"]);
  assert.equal(Object.hasOwn(removeComponent({ version: 1, components: { a: { body: box() } }, body: box() }, "a")!, "components"), false);
  // 写しからは、画面の木で使っているかが分からない。
  assert.deepEqual(unusedComponents(componentView(screen(), "余り")), []);
});

test("名前を変えると、画面とほかのコンポーネントの中の使う所も変わる", () => {
  const next = renameComponent(screen(), "夏のカード", "秋のカード")!;
  assert.deepEqual(Object.keys(next.components as JsonObject), ["秋のカード", "が", "余り"]);
  assert.deepEqual(next.body, box(use("秋のカード"), use("が"), use("店の棚")));
  assert.deepEqual((next.components as { が: JsonObject })["が"], { body: box(use("秋のカード")) });
  assert.equal(renameComponent(screen(), "夏のカード", "が"), null);
  assert.equal(renameComponent(screen(), "店の棚", "棚"), null);
  // 店の共通のものと同じ名前にすると、画面に置いた共通のものまで入れ替わる。
  assert.equal(renameComponent(screen(), "夏のカード", "店の棚", { 店の棚: { body: box() } }), null);
  assert.equal(uniqueComponentName(screen(), "店の棚", { 店の棚: { body: box() } }), "店の棚2");
  // 値の中の type は、部品ではない。
  const state = { rows: [use("夏のカード")] };
  assert.deepEqual(renameComponent({ ...screen(), state }, "夏のカード", "秋")!.state, state);
  assert.equal(canRenameComponent(componentView(screen(), "余り")!, "夏のカード"), false);
});

test("名前を変えても、訳は外れない", () => {
  const document: JsonObject = { version: 1, components: { a: { args: { title: "見出し" }, body: { type: "text", props: { text: "中の文" } } } }, body: box({ ...use("a"), args: { title: "春" } }) };
  const before: TranslateResource = { base: "home", kind: "screen", document };
  let table = EMPTY_TABLE;
  for (const [source, text] of [["見出し", "Title"], ["中の文", "Inside"], ["春", "Spring"]] as const) table = withTranslation(table, before, source, text);
  const after = { ...before, document: renameComponent(document, "a", "b")! };
  assert.deepEqual(countRows(rowsOf(after, table)), { total: 3, untranslated: 0, stale: 0 });
  // 1 つ直した後も、ほかの訳は今の場所に移って残る。
  table = withTranslation(table, after, "春", "SPRING");
  assert.deepEqual(rowsOf(after, table).map((row) => row.text).sort(), ["Inside", "SPRING", "Title"]);
  assert.ok(Object.keys(table.entries.home!).every((key) => !key.startsWith("/components/a/")));
});

test("コンポーネントの中に自分を（ほかのコンポーネント越しでも）入れる変更が分かる", () => {
  const shared = { card: { body: box() }, shelf: { body: box(use("card")) }, page: { body: box(use("shelf")) } };
  const inside = (...children: JsonObject[]) => ({ version: 1, components: shared, body: box(...children) });
  assert.equal(holdsItself(inside(use("card")), "card", {}), true);
  assert.equal(holdsItself(inside(use("page")), "card", {}), true);
  assert.equal(holdsItself(inside(use("card")), "page", {}), false);
  assert.equal(holdsItself({ version: 1, body: box(use("shelf")) }, "card", shared), true);
  assert.equal(holdsItself(null, "card", shared), false);
});

test("切り離した後などに残った、使っていないコンポーネントの中は、公開の窓の検査で見ない", () => {
  const go = (route: string): Json => ({ body: { type: "button", props: { title: "見る" }, onTap: [{ type: "navigate", route }] } });
  const page = (body: Json): JsonObject => ({ version: 1, body, components: { 残り: { body: { type: "column", children: [{ type: "@component/中" }] } }, 中: go("nai") } });
  const missing = (document: Json) => checkDrafts([{ name: "a", draft: document }], []).filter(({ kind }) => kind === "route").length;
  const left = page({ type: "text", props: { text: "あ" } });
  assert.equal(missing(left), 0);
  assert.equal(withoutIdleComponents(left), withoutIdleComponents(left));
  // 間に挟んでも、使っていれば見る。
  const used = page({ type: "@component/残り" });
  assert.equal(missing(used), 1);
  assert.equal(withoutIdleComponents(used), used);
  assert.deepEqual(Object.keys((withoutIdleComponents(page({ type: "@component/中" })) as { components: JsonObject }).components), ["中"]);
});
