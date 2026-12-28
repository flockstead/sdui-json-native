import assert from "node:assert/strict";
import { test } from "node:test";
import type { Json, JsonObject } from "../src/json.ts";
import { addRepeatItem, repeatOf, withItemCaption, type Repeat } from "../src/repeat-items.ts";
import { untouched, untouchedTexts } from "../src/release-untouched.ts";
import { placedNode } from "../src/tree.ts";

const screen = (...children: Json[]): Json => ({ version: 1, body: { type: "column", children } });

test("置いたままの部品は、どれも置いたときのままと分かる", () => {
  for (const type of ["text", "button", "toggle", "picker", "list", "grid", "markdown", "html", "table", "chart", "marquee", "template:card", "template:listRow", "template:sectionHeader", "template:profileHeader", "template:segmentTabs", "template:scrollHeader", "template:faq", "template:couponCode", "template:steps"]) {
    assert.notEqual(untouchedTexts(screen(placedNode(type))).length, 0, type);
  }
  // そのまま出しても通じるもの・見える文字の無いもの。
  for (const type of ["textField", "datePicker", "image", "divider", "template:bottomButton", "template:emptyState", "template:settingRow"]) assert.deepEqual(untouchedTexts(screen(placedNode(type))), [], type);
});

test("直した文字・式・置き場所の値・コンポーネントの定義は数えない", () => {
  const text = (value: string): JsonObject => ({ type: "text", props: { text: value } });
  const draft: Json = { ...(screen(text("見出しは春 🌸"), text("${state.a ?? 'ボタン'}"), { type: "@component/x", args: { title: "見出し" } }) as JsonObject), state: { a: { type: "text", props: { text: "見出し" } } }, components: { x: { body: text("見出し") } } };
  assert.deepEqual(untouchedTexts(draft), []);
  assert.deepEqual(untouchedTexts(null), []);
  // ふつうの言葉でもあるもの（投稿の欄の名前など）は、テンプレの大きさのままのときだけ。
  assert.deepEqual(untouchedTexts(screen(text("タイトル"), text("ひとこと"), { type: "textField", props: { label: "本文" } })), []);
  // 上の帯に題を書いた画面に残った、作ったときの見出しと、帯のボタン。
  const old = screen(text("新しい画面")) as JsonObject;
  assert.deepEqual(untouchedTexts(old), []);
  assert.deepEqual(untouchedTexts({ ...old, navigation: { title: "春", actions: [{ id: "a", label: "ボタン" }] } }).map(({ at }) => at), ["/navigation/actions/0", "/body/children/0"]);
  // 重ねたヘッダーから題が取れる画面の、本文に残った見出しも知らせる。
  const headed: Json = { body: { type: "stack", props: { alignment: "top" }, children: [{ type: "scroll", children: [text("新しい画面")] }, { type: "row", props: { width: "fill" }, children: [text("セール")] }] } };
  assert.deepEqual(untouchedTexts(headed).map(({ at }) => at), ["/body/children/0/children/0"]);
});

test("画面ごとに 1 行の文にし、初めの場所を持つ", () => {
  const found = untouched([{ name: "a", draft: screen({ type: "divider" }, placedNode("template:card"), placedNode("button"), placedNode("list"), placedNode("textField")) }, { name: "b", draft: null }], {}, () => "春");
  assert.deepEqual(found.map(({ at }) => at), ["/body/children/1/children/1", "/body/children/4"]);
  assert.match(found[0]?.text ?? "", /^画面「春」に、置いたときのままの所が 6 か所あります（「見出し」・「説明の文」・「ボタン」 など）/);
  assert.match(found[1]?.text ?? "", /入力欄が 1 か所あります/);
});

test("1 件ごとに足した仮の文字は、書き換えるまで数える", () => {
  const pager = withItemCaption(placedNode("pager")) as JsonObject;
  const rows = (pager.props as JsonObject).items as JsonObject[];
  const written = (...titles: string[]): Json => screen({ ...pager, props: { ...(pager.props as JsonObject), items: rows.map((row, i) => ({ ...row, title: titles[i] ?? "" })) } });
  assert.deepEqual(untouchedTexts(screen(pager)).map(({ text }) => text), rows.map((_, i) => `「見出し ${i + 1}」`));
  assert.deepEqual(untouchedTexts(written("冬のコート❄️", "見出し 2", "見出し 2 つ目")).map(({ text }) => text), ["「見出し 2」"]);
  assert.deepEqual(untouchedTexts(written("春", "見出し ２", "")), []);
  const list = { type: "list", props: { items: [{ name: "春" }] }, template: { type: "text", props: { text: "${item.name}" } } };
  assert.deepEqual(untouchedTexts(screen({ ...list, props: { ...list.props, ...addRepeatItem(repeatOf(list) as Repeat) } })).length, 1);
});
