// ほかの道具の名前で書いたキー・type に、正しい名前を添える（release-names.ts）。

import assert from "node:assert/strict";
import { test } from "node:test";
import type { Json } from "../src/json.ts";
import { BUILTIN_FUNCTIONS, checkExpression } from "../src/release-expressions.ts";
import { checkKeys } from "../src/release-keys.ts";
import { checkTypes } from "../src/release-types.ts";

/** 知らせの最後の（…）だけを取る。 */
const hint = (message: string | undefined): string => /（([^（）]*)）$/.exec(message ?? "")?.[1] ?? "";
const nodeHint = (node: Json): string => hint(checkKeys({ version: 1, body: node })[0]?.message);
const prop = (type: string, key: string): string => nodeHint({ type, props: { [key]: 1 } });

test("ほかの道具の名前には、綴りの近い名前でなく、同じ意味の名前を勧める", () => {
  assert.equal(nodeHint({ type: "button", props: {}, onClick: { type: "back" } }), "onTap のこと？");
  assert.equal(nodeHint({ type: "text", props: {}, if: "${state.a}" }), "visible のこと？");
  assert.equal(nodeHint({ type: "list", props: {}, renderItem: { type: "text" } }), "template のこと？");
  assert.equal(prop("column", "gap"), "spacing のこと？");
  assert.match(prop("text", "margin"), /^外側の余白は無い/);
  assert.match(prop("text", "hidden"), /visible を false/);
  assert.equal(prop("picker", "data"), "両 OS で読み飛ばす");
  assert.equal(prop("row", "alignItems"), "alignment のこと？");
  assert.equal(prop("image", "src"), "url のこと？");
  assert.equal(prop("list", "data"), "items のこと？");
  assert.equal(prop("textField", "type"), "keyboard のこと？");
});

test("同じ名前でも、その部品にある方を勧める", () => {
  assert.equal(prop("button", "label"), "title のこと？");
  assert.equal(prop("text", "label"), "text のこと？");
  assert.equal(prop("textField", "value"), "bind のこと？");
  assert.equal(prop("text", "value"), "text のこと？");
  assert.equal(prop("divider", "value"), "両 OS で読み飛ばす");
});

test("書く所だけが違うキーには、所を言う", () => {
  assert.equal(nodeHint({ type: "text", text: "a" }), "props の中に書く");
  assert.equal(prop("text", "visible"), "props の外、type と同じ段に書く");
  assert.equal(prop("button", "onTap"), "props の外、type と同じ段に書く");
  assert.equal(prop("button", "onClick"), "onTap のこと？ props の外、type と同じ段に書く");
  assert.equal(prop("column", "child"), "children のこと？ props の外、type と同じ段に書く");
});

test("綴り違いは、これまでどおり近い名前を勧める", () => {
  assert.equal(prop("button", "titel"), "title の書き間違い？");
  assert.equal(nodeHint({ type: "column", chidren: [] }), "children の書き間違い？");
});

test("部品で名前が違うキー（color と tint など）は、その部品の名前を言う", () => {
  assert.equal(prop("progress", "tint"), "color のこと？");
  assert.equal(prop("icon", "tint"), "color のこと？");
  assert.equal(prop("slider", "accentColor"), "tint のこと？");
  // 前の名前は、今のアプリも同じ意味で読む（old-names.ts）。
  assert.equal(prop("pager", "showsIndicator"), "");
  assert.equal(prop("chart", "showLegend"), "");
  assert.equal(prop("chart", "showlegend"), "showsLegend のこと？");
  assert.equal(prop("image", "scaleType"), "contentMode のこと？");
});

test("アクションのキーと、部品・アクションの type", () => {
  const action = (value: Json): string => nodeHint({ type: "button", props: {}, onTap: value });
  assert.equal(action({ type: "navigate", screen: "a" }), "route のこと？");
  assert.equal(action({ type: "setState", key: "a", value: 1 }), "path のこと？");
  const type = (body: Json): string => checkTypes({ version: 1, body })[0]?.message ?? "";
  assert.match(type({ type: "VStack" }), /（column のこと？）/);
  assert.match(type({ type: "Switch" }), /（toggle のこと？）/);
  assert.match(type({ type: "constructor" }), /にも無い。/);
  assert.match(type({ type: "button", props: {}, onTap: { type: "goBack" } }), /（back のこと？）/);
});

test("欄の見出し・誤りの文・async の中身・送る先のキーに、書き方を言う", () => {
  assert.match(prop("textField", "label"), /placeholder/);
  assert.match(prop("textField", "errorText"), /visible で出し分ける/);
  assert.equal(prop("button", "error"), "両 OS で読み飛ばす");
  assert.equal(prop("pager", "error"), "両 OS で読み飛ばす");
  assert.equal(nodeHint({ type: "async", source: "a", content: { type: "spacer" }, success: { type: "spacer" } }), "content のこと？");
  assert.equal(nodeHint({ type: "async", source: "a", content: { type: "spacer" }, failure: { type: "spacer" } }), "error のこと？");
  const action = (value: Json): string => hint(checkKeys({ version: 1, body: { type: "button", props: { title: "a" }, onTap: value } })[0]?.message);
  assert.equal(action({ type: "focus", target: null, id: "a" }), "target のこと？");
  assert.equal(action({ type: "scrollTo", id: "a" }), "target のこと？");
});

test("組み込みに無い関数に、同じことの書き方を言う。勧める関数は組み込みにある", () => {
  const message = (source: string): string => checkExpression(source)[0]?.message ?? "";
  assert.match(message("find(state.a, 'id', 1)"), /filter\(a, 'id', x\)\[0\]/);
  assert.match(message("toFixed(1.5, 1)"), /formatNumber.*round/);
  assert.match(message("now()"), /formatDate\(env\.now, 'M\/d', 'ja', env\.timeZone\)/);
  for (const name of ["get", "json", "at"]) assert.doesNotMatch(message(`${name}(1)`), /書き間違い/, name);
  assert.match(message("encodeURIComponent(state.a)"), /encodeURL\(x\)/);
  assert.match(message("lenght(state.a)"), /length の書き間違い/);
  for (const name of ["count", "first", "last", "map", "includes", "startsWith", "push", "sort", "search", "now", "toString", "parseInt", "format", "if", "coalesce"]) {
    const text = message(`${name}(1)`);
    assert.match(text, /（[^（]*.*）$/, name);
    for (const m of text.split("（").slice(2).join("（").matchAll(/([A-Za-z]+)\(/g)) assert.ok(BUILTIN_FUNCTIONS.has(m[1] ?? ""), `${name}: ${m[1]}`);
  }
});

test("request に直に書いた通信のキー・待つアクション・両端に離す指定に、書き方を言う", () => {
  const button = (value: Json): Json => ({ version: 1, body: { type: "button", props: { title: "a" }, onTap: value } });
  for (const key of ["url", "method", "body"]) assert.match(checkKeys(button({ type: "request", request: { endpoint: "a" }, [key]: "a" }))[0]?.message ?? "", /request の中に/, key);
  assert.doesNotMatch(checkKeys(button({ type: "toast", message: "a", method: "a" }))[0]?.message ?? "", /request の中に/);
  assert.match(checkTypes(button([{ type: "delay", ms: 1 }]))[0]?.message ?? "", /onExpire/);
  assert.match(prop("row", "justifyContent"), /spacer/);
});

test("ほかの言語の and・or・not・?. に、式の書き方を言う", () => {
  const message = (source: string): string => checkExpression(source)[0]?.message ?? "";
  assert.match(message("state.a > 0 and state.b"), /かつは `&&`/);
  assert.match(message("state.a or state.b"), /または は `\|\|`/);
  assert.match(message("not state.a"), /否定は `!`/);
  assert.match(message("state.a?.name"), /`\?\.` でなく `\.`/);
  assert.doesNotMatch(message("state.a 1"), /かつ|または|否定/);
});
