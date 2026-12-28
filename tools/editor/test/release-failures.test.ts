import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

import type { Json } from "../src/json.ts";
import { checkFailures } from "../src/release-failures.ts";

const found = (document: unknown) => checkFailures(document as Json).map((i) => `${i.path} ${i.message.includes("onFailure が無い") ? "silent" : "stuck"}`);
const send = (extra: object = {}) => ({ type: "request", request: { endpoint: "order.send" }, ...extra });
const toast = { type: "toast", message: "送りました" };
const set = (path: string, value: unknown) => ({ type: "setState", path, value });
const button = (onTap: unknown, disabled?: string, extra: object = {}) => ({
  version: 1,
  state: { sending: false },
  body: { type: "button", props: { title: "送る", ...(disabled === undefined ? {} : { disabled }) }, onTap },
  ...extra,
});

test("成功は見せるのに onFailure の無い request を見つける（#2106）", () => {
  assert.deepEqual(found(button(send({ onSuccess: [toast] }))), ["/body/onTap silent"]);
  assert.deepEqual(found(button([send(), toast])), ["/body/onTap/0 silent"]);
  assert.deepEqual(found(button(send({ onSuccess: { type: "if", condition: "${result.ok}", then: { type: "back" } } }))), ["/body/onTap silent"]);
  assert.deepEqual(found(button({ type: "if", condition: "${state.ok}", then: [send({ onSuccess: { type: "reload", source: "a" } })] })), ["/body/onTap/then/0 silent"]);
  // 確認の窓のボタンも押す操作。
  assert.deepEqual(found(button({ type: "alert", title: "送りますか", buttons: [{ label: "送る", onTap: send({ onSuccess: toast }) }] })), ["/body/onTap/buttons/0/onTap silent"]);
  // 名前付きのアクションの先。呼ぶ所がいくつあっても 1 回だけ。
  const twice = { version: 1, actions: { go: send({ onSuccess: toast }) }, body: { type: "column", children: [button({ type: "call", name: "go" }).body, button({ type: "call", name: "go" }).body] } };
  assert.deepEqual(found(twice), ["/body/children/0/onTap silent"]);
});

test("失敗を書いたもの・成功も見せないもの・押す操作でないものは見ない", () => {
  assert.deepEqual(found(button(send({ onSuccess: toast, onFailure: toast }))), []);
  assert.deepEqual(found(button(send({ onSuccess: toast, onFailure: [] }))), []);
  assert.deepEqual(found(button({ do: [send({ onSuccess: toast })], finally: [set("sending", false)] })), []);
  assert.deepEqual(found(button(send())), []);
  assert.deepEqual(found(button([toast, send()])), []);
  assert.deepEqual(found(button(send({ onSuccess: set("sending", false) }))), []);
  assert.deepEqual(found({ version: 1, body: { type: "column", onAppear: send({ onSuccess: toast }) } }), []);
  const loop = button({ type: "call", name: "a" }, undefined, { actions: { a: [{ type: "call", name: "b" }], b: [{ type: "call", name: "a" }] } });
  assert.deepEqual(found(loop), []);
});

test("失敗すると disabled のまま戻らない書き方を見つける", () => {
  const failed = { type: "toast", message: "送れませんでした" };
  const stuck = [set("sending", true), send({ onSuccess: [set("sending", false), toast], onFailure: failed })];
  assert.deepEqual(found(button(stuck, "${state.sending}")), ["/body/onTap/1 stuck"]);
  assert.deepEqual(found(button(stuck, "${isEmpty(state.text)}")), []);
  assert.deepEqual(found(button([set("sending", true), send({ onFailure: failed }), set("sending", false)], "${state.sending || isEmpty(state.t)}")), ["/body/onTap/1 stuck"]);
  // 失敗・finally・ほかの所で戻す。
  assert.deepEqual(found(button([set("sending", true), send({ onSuccess: set("sending", false), onFailure: [set("sending", false), failed] })], "${state.sending}")), []);
  assert.deepEqual(found(button({ do: stuck, finally: [set("sending", false)] }, "${state.sending}")), []);
  // 送る前に true にして使うだけの印（disabled で読まない・真のときに押せる）。
  assert.deepEqual(found(button(stuck, "${!state.sending}")), []);
  assert.deepEqual(found(button(stuck)), []);
});

test("名前付きのアクションの中の finally・共有して使う戻すアクションを、書いてあるとみなす", () => {
  const go = (list: unknown, more: object = {}) => button({ type: "call", name: "go" }, "${state.sending}", { actions: { go: list, ...more } });
  assert.deepEqual(found(go({ do: [send(), toast], finally: [toast] })), []);
  const reset = { reset: set("sending", false) };
  const call = { type: "call", name: "reset" };
  assert.deepEqual(found(go([set("sending", true), send({ onSuccess: [call, toast], onFailure: [call, toast] })], reset)), []);
  assert.deepEqual(found(go({ do: [set("sending", true), send({ onSuccess: [call, toast], onFailure: toast })], finally: call }, reset)), []);
  assert.deepEqual(found(go([set("sending", true), send({ onSuccess: [call, toast], onFailure: toast })], reset)), ["/body/onTap stuck"]);
  // 束の部品が画面のアクションを呼ぶ（呼び先が見えない）。
  assert.deepEqual(found(go([set("sending", true), send({ onFailure: { type: "call", name: "elsewhere" } })])), []);
});

test("ほかの書き方で戻る・画面を離れる・押した部品と関係の無い disabled は見ない", () => {
  const fail = (onFailure: unknown) => [set("form.busy", true), send({ onFailure })];
  assert.deepEqual(found(button(fail(toast), "${state.form.busy}")), ["/body/onTap/1 stuck"]);
  assert.deepEqual(found(button(fail([set("form", { busy: false }), toast]), "${state.form.busy}")), []);
  assert.deepEqual(found(button(fail([toast, { type: "back" }]), "${state.form.busy}")), []);
  assert.deepEqual(found(button(fail({ type: "alert", title: "失敗", buttons: [{ label: "閉じる", onTap: set("form.busy", false) }] }), "${state.form.busy}")), []);
  const beside = (sibling: unknown, disabled?: string) => ({ version: 1, body: { type: "column", children: [button(fail(toast), disabled).body, sibling] } });
  assert.deepEqual(found(beside({ type: "toggle", props: { bind: "form.busy" } }, "${state.form.busy}")), []);
  assert.deepEqual(found(beside({ type: "text", props: { text: "やめる" }, onTap: set("form.busy", false) }, "${state.form.busy}")), []);
  assert.deepEqual(found(beside({ type: "button", props: { title: "ほか", disabled: "${state.form.busy}" } })), []);
});

test("if・確認の窓を挟んでも見る。囲む finally はボタンの中にも効く", () => {
  const ask = (onTap: unknown) => ({ type: "alert", title: "送りますか", buttons: [{ label: "送る", onTap }] });
  assert.deepEqual(found(button([set("sending", true), { type: "if", condition: "${state.ok}", then: send({ onFailure: toast }) }, set("sending", false)], "${state.sending}")), ["/body/onTap/1/then stuck"]);
  assert.deepEqual(found(button([set("sending", true), ask(send({ onFailure: toast }))], "${state.sending}")), ["/body/onTap/1/buttons/0/onTap stuck"]);
  assert.deepEqual(found(button({ do: [ask([send(), toast])], finally: [toast] })), []);
});

test("call の輪・枝分かれ・深い入れ子でも止まる", { timeout: 10_000 }, () => {
  const loop = { type: "if", condition: "${state.x}", then: { type: "call", name: "a" }, else: { type: "call", name: "a" } };
  assert.deepEqual(found(button({ type: "call", name: "a" }, undefined, { actions: { a: loop } })), []);
  const wide = Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`a${i}`, i === 39 ? [send(), toast] : [{ type: "call", name: `a${i + 1}` }, { type: "call", name: `a${i + 1}` }]]));
  assert.deepEqual(found(button({ type: "call", name: "a0" }, undefined, { actions: wide })), ["/body/onTap silent"]);
  let deep: unknown = send({ onSuccess: toast });
  for (let i = 0; i < 3000; i++) deep = [deep];
  assert.deepEqual(found(button(deep)), []);
});

test("見本の画面では見つからない", () => {
  const root = new URL("../samples/", import.meta.url);
  let screens = 0;
  for (const file of readdirSync(root, { recursive: true }) as string[]) {
    if (!file.endsWith(".json")) continue;
    screens++;
    assert.deepEqual(checkFailures(JSON.parse(readFileSync(new URL(file, root), "utf8")) as Json), [], file);
  }
  assert.ok(screens > 50);
});
