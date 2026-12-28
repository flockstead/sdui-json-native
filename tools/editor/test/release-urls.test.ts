import assert from "node:assert/strict";
import { test } from "node:test";
import type { Json } from "../src/json.ts";
import { checkUrls } from "../src/release-urls.ts";

const screen = (action: Json): Json => ({
  version: 1,
  state: { word: "", shop: { memo: "" }, page: 1 },
  body: { type: "column", children: [{ type: "button", props: { title: "探す" }, onTap: [action] }, { type: "textField", props: { bind: "word" } }, { type: "textField", props: { bind: "shop.memo" } }] },
});
const found = (url: string, type = "openURL") => checkUrls(screen({ type, url })).map((i) => i.path);

test("打った文字をそのまま ? より後ろに入れた URL を見つける（入れ子の bind・share・2 つ目の値も）", () => {
  const at = ["/body/children/0/onTap/0/url"];
  assert.deepEqual(found("https://www.example.com/search?q=${state.word}"), at);
  assert.deepEqual(found("https://www.example.com/search?q=${ state.word }&n=1", "share"), at);
  assert.deepEqual(found("mailto:shop@example.com?subject=問い合わせ&body=${state.shop.memo}"), at);
  assert.deepEqual(found("https://www.example.com/?p=${state.page}&q=${state.word}"), at);
  assert.match(checkUrls(screen({ type: "openURL", url: "https://a.example/?q=${state.word}" }))[0]?.message ?? "", /\$\{encodeURL\(state\.word\)\}/);
});

test("包んだもの・打つ値でないもの・? の前・URL 全体・URL を取らないアクションは黙って通す", () => {
  assert.deepEqual(found("https://www.example.com/search?q=${encodeURL(state.word)}"), []);
  assert.deepEqual(found("https://www.example.com/search?p=${state.page}"), []);
  assert.deepEqual(found("https://www.example.com/${state.word}"), []);
  assert.deepEqual(found("${state.word}"), []);
  assert.deepEqual(found("https://www.example.com/?q=${state.word}", "track"), []);
  assert.deepEqual(checkUrls(null), []);
});

test("trim・??・? : を通しただけ、別の書き方の道、画面の検索欄も見つける。同じ値を 2 回入れても知らせは 1 つ", () => {
  const at = ["/body/children/0/onTap/0/url"];
  for (const source of ["trim(state.word)", "state.word ?? ''", "state['word']", "(state.word)", "state.page > 1 ? 'x' : trim(state.word ?? '')"]) {
    assert.deepEqual(found(`https://a.example/?q=\${${source}}`), at, source);
  }
  assert.deepEqual(found("https://a.example/?q=${state.word}&r=${state.word}"), at);
  assert.deepEqual(found("https://a.example/?q=${length(state.word)}&r=${state.word == '' ? 'a' : 'b'}"), []);
  const search = { version: 1, state: { word: "" }, navigation: { search: { bind: "word", onSubmit: [{ type: "openURL", url: "https://a.example/?q=${state.word}" }] } }, body: { type: "spacer" } };
  assert.equal(checkUrls(search).length, 1);
});

test("encodeURL の無い版のアプリにも届ける画面は、直しようが無いので知らせない", () => {
  const document = screen({ type: "openURL", url: "https://a.example/?q=${state.word}" });
  assert.equal(checkUrls(document, "0.3.0").length, 0);
  assert.equal(checkUrls(document, "0.4.0").length, 1);
});
