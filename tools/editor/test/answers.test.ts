import assert from "node:assert/strict";
import { test } from "node:test";
import { answerChoices, answerOf, lostAnswers, picksLostOption, withAnswer } from "../src/answers.ts";
import { isUnusedInput } from "../src/input-bind.ts";
import type { Json, JsonObject } from "../src/json.ts";
import { periodOf } from "../src/period.ts";
import { segments } from "../src/embedded-text.ts";
import { evaluate } from "../src/evaluate.ts";

const toggle: JsonObject = { type: "toggle", props: { bind: "form.toggle", label: "ギフト包装🎁" } };
const picker = (...values: Json[]): JsonObject => ({ type: "picker", props: { bind: "form.picker", placeholder: "店舗", options: values.map((value) => ({ value, label: `店 ${value}` })) } });
const page = (...children: Json[]): JsonObject => ({ version: 1, body: { type: "column", children } });
const text = (visible?: Json): JsonObject => ({ type: "text", props: { text: "説明" }, ...(visible === undefined ? {} : { visible }) });
const holds = (visible: Json | undefined, state: Json): Json => {
  const part = segments(visible as string)[0];
  return part?.kind === "expression" ? evaluate(part.source, { state, env: { now: 0 } }) : null;
};

test("スイッチのオン・オフ、選択肢の 1 つずつで出し分けられる", () => {
  const choices = answerChoices(page(toggle, picker("a", 2, "it's \\"), text()));
  assert.deepEqual(choices.map(({ label }) => label), ["スイッチ「ギフト包装🎁」がオンのとき", "スイッチ「ギフト包装🎁」がオフのとき", "選択肢「店舗」で「店 a」を選んだとき", "選択肢「店舗」で「店 2」を選んだとき", "選択肢「店舗」で「店 it's \\」を選んだとき", "選択肢「店舗」をまだ選んでいないとき"]);
  // 何も選ぶ前・選んだ後に、それぞれちょうどその答えの部品だけが出る。
  const shown = (state: Json) => choices.flatMap(({ rest }, i) => (holds(withAnswer(undefined, rest), state) === true ? [i] : []));
  assert.deepEqual(shown({}), [1, 5]);
  assert.deepEqual(shown({ form: { toggle: true, picker: "a" } }), [0, 2]);
  assert.deepEqual(shown({ form: { toggle: false, picker: 2 } }), [1, 3]);
  assert.deepEqual(shown({ form: { picker: "it's \\" } }), [1, 4]);
});

test("自分の中の入力と、データで決まる選択肢では出し分けない。名前が無ければ番号で呼ぶ", () => {
  assert.deepEqual(answerChoices(page(toggle), toggle), []);
  assert.deepEqual(answerChoices(page(toggle), { type: "column", children: [toggle] }), []);
  assert.deepEqual(answerChoices(page({ type: "picker", props: { bind: "a", options: "${data.x}" } }, { type: "toggle", props: { bind: "${args.a}" } })), []);
  assert.deepEqual(answerChoices(page(toggle, { type: "toggle", props: { bind: "b" } })).at(-1)?.label, "2 つ目のスイッチがオフのとき");
});

test("出す期間は残し、開発する人の書いた条件は変えさせない", () => {
  const choices = answerChoices(page(toggle));
  const rest = choices[0]?.rest as string;
  const dated = "${env.now < timestamp('2026-12-31T23:59:59+09:00')}";
  const both = withAnswer(dated, rest);
  assert.equal(periodOf(both)?.end, "2026-12-31T23:59:59+09:00");
  assert.equal(answerOf(both, choices), rest);
  assert.equal(withAnswer(both, ""), dated);
  assert.equal(withAnswer(withAnswer(undefined, rest), ""), undefined);
  assert.equal(answerOf(undefined, choices), "");
  assert.equal(answerOf("${data.x.open}", choices), null);
  assert.equal(answerOf(false, choices), null);
});

test("出し分けに使った入力は、使い道の無い入力でなくなる", () => {
  assert.equal(isUnusedInput(page(toggle, text()), toggle), true);
  assert.equal(isUnusedInput(page(toggle, text("${state.form.toggle == true}")), toggle), false);
});

test("消した選択肢で出す部品だけを知らせる", () => {
  const notes = (draft: Json) => lostAnswers([{ name: "home", draft }], (name) => name).map(({ at }) => at);
  assert.deepEqual(notes(page(picker("a"), text("${state.form.picker == 'b'}"), text("${state.form.picker == 'a'}"))), ["/body/children/1"]);
  assert.deepEqual(notes(page(picker("a"), text("${state.form.picker == null}"), text("${state.other == 'b'}"), text(false))), []);
  assert.deepEqual(notes(page(picker("a"), { type: "button", onTap: { type: "setState", path: "form.picker", value: "b" } }, text("${state.form.picker == 'b'}"))), []);
  // 右の欄も同じ判定で、選び直す欄を出す。
  assert.equal(picksLostOption("${state.form.picker == 'b'}", page(picker("a"))), true);
  assert.equal(picksLostOption("${state.form.picker == 'a'}", page(picker("a"))), false);
  assert.equal(picksLostOption(undefined, page(picker("a"))), false);
});

test("設定の行のように、名前が隣の文字にあるスイッチは、読み上げの名前で呼ぶ", () => {
  const spoken: JsonObject = { type: "toggle", props: { bind: "settings.notifications", accessibilityLabel: "メルマガ" } };
  assert.equal(answerChoices(page(spoken))[0]!.label, "スイッチ「メルマガ」がオンのとき");
  assert.equal(answerChoices(page({ ...toggle, props: { ...(toggle.props as JsonObject), accessibilityLabel: "別の名前" } }))[0]!.label, "スイッチ「ギフト包装🎁」がオンのとき");
});
