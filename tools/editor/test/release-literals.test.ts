// 式のつもりで書いた、ただの文字（release-literals.ts）。

import assert from "node:assert/strict";
import { test } from "node:test";
import type { Json } from "../src/json.ts";
import { checkLiterals } from "../src/release-literals.ts";

const paths = (body: Json, rest: Record<string, Json> = {}): string[] => checkLiterals({ version: 1, ...rest, body }).map((i) => i.path);
const messages = (body: Json, rest: Record<string, Json> = {}): string => checkLiterals({ version: 1, ...rest, body }).map((i) => i.message).join("\n");
const field = (bind: string): Json => ({ type: "textField", props: { bind } });
const text = (value: string): Json => ({ type: "text", props: { text: value } });
const row = (value: string): Json => ({ type: "list", props: { items: "${state.rows}", key: "id" }, template: text(value) });
/** 文字の検査で使う、画面にある名前。 */
const shop: Record<string, Json> = { state: { name: "", rows: [] }, data: { cart: { request: "/cart" } } };

test("書く先のパスに付けた state. を見つける", () => {
  assert.deepEqual(paths(field("state.name"), { state: { name: "" } }), ["/body/props/bind"]);
  assert.match(messages(field("state.name")), /"name" と書く/);
  const set: Json = { type: "button", props: { title: "a" }, onTap: { do: [{ type: "setState", path: "state.a.b", value: 1 }] } };
  assert.deepEqual(paths(set), ["/body/onTap/do/0/path"]);
  assert.deepEqual(paths(text("a"), { navigation: { search: { bind: "state.q" } } }), ["/navigation/search/bind"]);
  // state という名前のキーを本当に持つ画面・名前の頭が state なだけのキー。
  assert.deepEqual(paths(field("state.name"), { state: { state: { name: "" } } }), []);
  assert.deepEqual(paths(field("stateName")), []);
  assert.deepEqual(paths(field("state")), []);
});

test("書く先に書いた、今の値の式を見つける", () => {
  assert.deepEqual(paths(field("${state.name}"), { state: { name: "" } }), ["/body/props/bind"]);
  assert.deepEqual(paths(field("${state.form.name}"), { state: { form: { name: "" } } }), ["/body/props/bind"]);
  // 書く先の名前を state に持つ画面と、途中だけを式で決めるパス。
  assert.deepEqual(paths(field("${state.target}"), { state: { target: "form.a", form: { a: "" } } }), []);
  assert.deepEqual(paths(field("form.${state.key}"), { state: { key: "a", form: { a: "" } } }), []);
  assert.deepEqual(paths(field("${state.form.target}"), { state: { form: { target: "name" }, name: "" } }), []);
  assert.deepEqual(paths(field("${state.target}"), { state: { target: null, form: { a: "" } } }), []);
  const picks: Json = { type: "column", children: [{ type: "button", props: { title: "a" }, onTap: { type: "setState", path: "target", value: "form.a" } }, field("${state.target}")] };
  assert.deepEqual(paths(picks, { state: { target: "", form: { a: "" } } }), []);
});

test("${} を付け忘れた出し分けを見つける", () => {
  const shown = (visible: Json): Json => ({ type: "text", visible, props: { text: "a" } });
  assert.match(messages(shown("state.open")), /"\$\{state\.open\}" と書く/);
  assert.match(messages(shown("{{state.open}}")), /"\$\{state\.open\}" と書く/);
  assert.match(messages(shown("false")), /（false と書く）/);
  for (const visible of ["", "!${state.open}", "${state.a} && ${state.b}", "{state.a} && {state.b}"]) assert.match(messages(shown(visible)), /式全体を 1 つの/, visible);
  for (const visible of [true, false, null, "${state.open}", "${state.a && state.b}", "a${state.count}"]) assert.deepEqual(paths(shown(visible)), []);
});

test("ほかの道具の埋め込みと、パスだけの文字を見つける", () => {
  for (const value of ["{{state.name}} さん", "{{ name }}", "{state.name}", "合計 {data.cart.value.total} 円❤️", "state.name", "data.cart.value"]) {
    assert.deepEqual(paths(text(value), shop), ["/body/props/text"], value);
  }
  for (const value of ["{item['price']}", "{{item.price}}", "item.price"]) assert.deepEqual(paths(row(value), shop), ["/body/template/props/text"], value);
  assert.match(messages(text("{{ name }}"), shop), /"\$\{state\.name\}" と書く/);
  // 画面に無い名前（ファイル名・サーバに送るひな形）と、式の中の文字列。
  for (const value of ["data.json", "data.csv", "item.price", "state.other", "{{user}}", "{{item.price}}", "${replace(state.name, '{{name}}', 'A')}"]) {
    assert.deepEqual(paths(text(value), shop), [], value);
  }
  for (const value of ["${state.name}", "$${state.name}", "{0} 件", "{id}", "{}", "{{", "${ {a} }", "state", "state.", "a.b", "state.name を読む", "が{{❤️}}"]) {
    assert.deepEqual(paths(text(value), shop), [], value);
  }
  assert.deepEqual(paths({ type: "button", props: { title: "a" }, onTap: { type: "request", request: { path: "/p/{state.name}" } } }, shop), ["/body/onTap/request/path"]);
  assert.deepEqual(paths(text("a"), { ...shop, navigation: { title: "{{state.name}}" } }), ["/navigation/title"]);
});

test("項目のキーに付けた item. を見つける", () => {
  const list = (key: string): Json => ({ type: "list", props: { items: "${state.rows}", key }, template: text("${item.name}") });
  assert.deepEqual(paths(list("item.id")), ["/body/props/key"]);
  assert.match(messages(list("item.id")), /"id" と書く/);
  assert.deepEqual(paths(list("id")), []);
  assert.deepEqual(paths(list("items.id")), []);
  // 項目の中に item を持つ並び（買い物かごの行）。
  const cart: Json = { type: "list", props: { items: "${data.cart.value}", key: "item.id" }, template: text("${item.item.name}") };
  assert.deepEqual(paths(cart), []);
});

test("アプリの部品の props は見ない", () => {
  assert.deepEqual(paths({ type: "acmeChart", props: { value: "state.name", bind: "state.foo", key: "item.x" } }, shop), []);
});

test("書く先を [ ] で指したら、ドットの書き方を言う", () => {
  const at = (path: string, state: Json = { lines: [{ qty: 1 }] }, bottom: Json[] = []): string[] =>
    checkLiterals({ version: 1, state, body: { type: "list", props: { items: "${state.lines}" }, empty: { type: "column", children: bottom }, template: { type: "button", props: { title: "a" }, onTap: { type: "setState", path, value: 1 } } } }).map((i) => /"([^"]*)" と書く/.exec(i.message)?.[1] ?? "");
  assert.deepEqual(at("lines[0].qty"), ["lines.0.qty"]);
  assert.deepEqual(at("lines[${index}].qty"), ["lines.${index}.qty"]);
  assert.deepEqual(at("lines['${item['id']}'].qty"), ["lines.${item['id']}.qty"]);
  assert.deepEqual(at("lines[index].qty"), ["lines.${index}.qty"]);
  assert.deepEqual(at("lines[item.id].qty"), ["lines.${item.id}.qty"]);
  assert.deepEqual(at("lines[ 0 ].qty"), ["lines.0.qty"]);
  assert.deepEqual(at("state.lines[0].qty"), ["lines.0.qty"]);
  const cart = { lines: [], cart: { lines: [{ qty: 1 }] } };
  assert.deepEqual(at("cart.lines[0].qty", cart), ["cart.lines.0.qty"]);
  // 書き方を決められないものは、知らせるだけ。
  for (const path of ["lines[-1].qty", "lines['a.b']", "lines[007]", "lines[a b]"]) assert.deepEqual(at(path), [""], path);
  // 正しい書き方・画面に無い名前・その名前を state に持つ画面は黙って通す。
  assert.deepEqual(at("lines.${item['id']}.qty"), []);
  assert.deepEqual(at("rows[0].qty"), []);
  assert.deepEqual(at("lines[0].qty", { lines: [], "lines[0]": {} }), []);
  assert.deepEqual(at("lines["), []);
  assert.deepEqual(at("lines[${index}]", { lines: [], "lines[0]": 1 }), []);
  assert.deepEqual(at("lines[1]", { lines: [] }, [text("${state['lines[1]']}")]), []);
});

test("state の初めの値に書いた式を見つける", () => {
  const at = (state: Json): string[] => checkLiterals({ version: 1, state, body: text("a") }).map((i) => i.path);
  assert.deepEqual(at({ colors: "${env.route.colors ?? null}", form: { names: ["", "${data.me.value.name} さん"] } }), ["/state/colors", "/state/form/names/1"]);
  // 書き出した文字・読めない式・何も読まない式は黙って通す。
  assert.deepEqual(at({ a: "$${state.b}", b: "${state.}", c: "${'see data.csv'}", d: "state.b", e: "" }), []);
});

test("if の condition に ${} を付け忘れたら見つける", () => {
  const at = (condition: Json): string[] => paths({ type: "button", props: { title: "a" }, onTap: { type: "if", condition, then: [{ type: "back" }] } });
  assert.deepEqual(at("state.n > 0"), ["/body/onTap/condition"]);
  assert.deepEqual(at("!${state.open}"), ["/body/onTap/condition"]);
  assert.deepEqual(at("{{state.open}}"), ["/body/onTap/condition"]);
  assert.deepEqual(at("${state.n > 0}"), []);
  assert.deepEqual(at(true), []);
});

test("閉じる前の確認の when に ${} を付け忘れたら見つける（いつも確かめてしまう）", () => {
  const at = (when: string): string[] => paths(text("a"), { navigation: { confirmLeave: { when, title: "閉じますか？" } } });
  assert.deepEqual(at("state.name != ''"), ["/navigation/confirmLeave/when"]);
  assert.deepEqual(at("${state.name != ''}"), []);
});
