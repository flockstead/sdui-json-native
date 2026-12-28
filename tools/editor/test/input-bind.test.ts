import assert from "node:assert/strict";
import { test } from "node:test";
import { isUnusedInput, selfContainedPlaces, withOwnBinds } from "../src/input-bind.ts";
import type { Json, JsonObject } from "../src/json.ts";
import { placeNew } from "../src/placing.ts";
import { duplicateAt, newNode } from "../src/tree.ts";

const input = (bind: string): JsonObject => ({ type: "textField", props: { bind } });
const column = (...children: Json[]): JsonObject => ({ type: "column", children });
const binds = (root: Json) => [...JSON.stringify(root).matchAll(/"(?:bind|path)":"([^"]*)"/g)].map((match) => match[1]);

test("同じ入力を続けて置くと、置き場所の名前が重ならない", () => {
  let root: Json = column();
  for (let i = 0; i < 3; i++) root = placeNew(root, { parent: [], slot: "children", index: i }, "textField", [])?.root as Json;
  assert.deepEqual(binds(root), ["form.textField", "form.textField2", "form.textField3"]);
  assert.deepEqual(binds(duplicateAt(root, [{ slot: "children", index: 0 }])?.root as Json), ["form.textField", "form.textField4", "form.textField2", "form.textField3"]);
});

test("人が決めた名前は変えない。中で読んでいる式も一緒に付け替える", () => {
  const root = column(input("form.email"), input("form.textField"));
  assert.deepEqual(withOwnBinds(root, input("form.email")), input("form.email"));
  const form = column(input("form.textField"), { type: "text", props: { text: "名前 🍵：${state.form.textField} ${state.form.textField2} ${state.form.textFieldX}" } });
  const copy = withOwnBinds(root, form) as { children: JsonObject[] };
  assert.deepEqual(binds(copy as unknown as Json), ["form.textField2"]);
  assert.match(JSON.stringify(copy), /\$\{state\.form\.textField2\} \$\{state\.form\.textField2\} \$\{state\.form\.textFieldX\}/);
});

test("期間のカレンダーの中を読む式も付け替え、コンポーネントの中の入力とも重ねない", () => {
  const calendar: JsonObject = { type: "calendar", props: { bind: "form.calendar", range: true } };
  const box = column(calendar, { type: "text", props: { text: "${state.form.calendar.start}" } });
  assert.match(JSON.stringify(withOwnBinds(box, box)), /state\.form\.calendar2\.start/);
  assert.deepEqual(binds(withOwnBinds(column(), input("form.textField"), { components: [{ search: { body: input("form.textField") } }] })), ["form.textField2"]);
  const placed = placeNew(column(), { parent: [], slot: "children", index: 0 }, "textField", [{ version: 1, body: column(), components: { a: { body: input("form.textField") } } }], { b: { body: input("form.textField2") } });
  assert.deepEqual(binds(placed?.root as Json), ["form.textField3"]);
});

test("タブのテンプレを 2 つ置くと別々に切り替わる。タブのボタンの複製は同じ組のまま", () => {
  const tabs = newNode("template:segmentTabs");
  const second = JSON.stringify(withOwnBinds(column(tabs), newNode("template:segmentTabs")));
  assert.equal(/"path":"tab"|state\.tab\b/.test(second), false);
  assert.match(second, /"path":"tab2"/);
  assert.match(second, /state\.tab2 \?\? 'all'/);
  const one = ((tabs.children as JsonObject[])[0]?.children as JsonObject[])[1] as JsonObject;
  assert.deepEqual(withOwnBinds(column(tabs), one, { inputsOnly: true }), one);
  // 中身ごとまるごと複製した組は、別々に切り替わる。
  assert.match(JSON.stringify(withOwnBinds(column(tabs), tabs, { inputsOnly: true })), /"path":"tab2"/);
});

test("押すと開く質問は、2 つ置いても 1 組を複製しても、別々に開く", () => {
  const faq = newNode("template:faq");
  assert.deepEqual(binds(faq), ["faq", "faq2", "faq3"]);
  const second = withOwnBinds(column(faq), newNode("template:faq"));
  assert.deepEqual(binds(second), ["faq4", "faq5", "faq6"]);
  assert.doesNotMatch(JSON.stringify(second), /state\.faq[23]?\b/);
  const copied = duplicateAt(faq, [{ slot: "children", index: 0 }])?.root as JsonObject;
  assert.deepEqual(binds(copied), ["faq", "faq4", "faq2", "faq3"]);
  assert.equal([...JSON.stringify((copied.children as Json[])[1]).matchAll(/state\.faq4\b/g)].length, 4);
  // 答えだけの複製は、同じ質問の答えのまま。
  assert.match(JSON.stringify(duplicateAt(faq, [{ slot: "children", index: 0 }, { slot: "children", index: 1 }])?.root), /(?:state\.faq == true.*){4}/);
});

test("入れた値を誰も読まない入力", () => {
  const body = (...others: Json[]) => ({ version: 1, body: column(input("form.textField"), ...others) });
  const text = (value: string): Json => ({ type: "text", props: { text: value } });
  assert.equal(isUnusedInput(body(), input("form.textField")), true);
  assert.equal(isUnusedInput(body(text("${state.form.textField2}"), text("state.form.textField")), input("form.textField")), true);
  for (const value of ["${state.form.textField}", "${state.form.textField ?? ''}", "${state.form}", "${state}", "${state.form.textField.a}"]) assert.equal(isUnusedInput(body(text(value)), input("form.textField")), false, value);
  assert.equal(isUnusedInput(body(), { ...input("form.textField"), onChange: { type: "reload" } }), false);
  assert.equal(isUnusedInput(body({ type: "pager", props: { bind: "form.textField" } }), input("form.textField")), false);
  assert.equal(isUnusedInput(body(), input("form.textField"), { search: { body: text("${state.form.textField}") } }), false);
  assert.equal(isUnusedInput(body(), { type: "textField", props: { bind: "form.textField", disabled: true } }), false);
  assert.equal(isUnusedInput(body(), { type: "text", props: { bind: "a" } }), false);
  // 開発する人が名前を付けた置き場所は、アプリの側で読むことがある。
  assert.equal(isUnusedInput(body(), input("notify")), false);
});

test("ページ送りを写すと、人が決めた名前でも別々にめくれる。まとまりの中の点・番号も新しいほうを読む", () => {
  const banner = (bind: string): JsonObject => ({ type: "column", children: [{ type: "pager", props: { bind }, children: [{ type: "text", props: { text: "1" } }] }, { type: "text", props: { text: `\${state.${bind} + 1} / 5` } }] });
  const root: JsonObject = { type: "column", children: [banner("banner")] };
  assert.deepEqual(withOwnBinds(root, banner("banner"), { inputsOnly: true }), banner("banner2"));
  assert.deepEqual(withOwnBinds({ type: "column", children: [banner("banner"), banner("banner2")] }, banner("banner2"), { inputsOnly: true }), banner("banner3"));
  // 重ならなければ変えない。
  assert.deepEqual(withOwnBinds({ type: "column", children: [] }, banner("banner"), { inputsOnly: true }), banner("banner"));
  // 外の点が読む番号は、写しても元のほうのまま。画面のほかの所が読むなら、共通にするときは中だけの物とみなさない。
  assert.deepEqual(selfContainedPlaces(banner("banner"), { version: 1, body: { type: "text", props: { text: "あ" } } }), ["banner"]);
  assert.deepEqual(selfContainedPlaces(banner("banner"), { version: 1, body: { type: "text", props: { text: "${state.banner}" } } }), []);
});
