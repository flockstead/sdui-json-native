// 画面の中の文字を探す・まとめて置き換える（text-search.ts）。

import assert from "node:assert/strict";
import { test } from "node:test";
import type { Json } from "../src/json.ts";
import { findText, replacedText, replaceEverywhere, replaceText, tabsWith } from "../src/text-search.ts";

const page = (...children: Json[]): Json => ({ version: 1, navigation: { title: "冬のセール" }, body: { type: "column", children } });
const text = (value: string, extra: { [key: string]: Json } = {}): Json => ({ type: "text", props: { text: value, ...extra } });

test("題・文字・ボタン・コンポーネントに渡す文字を、画面の順に見つけ、部品の場所を返す", () => {
  const docs = new Map<string, Json | null>([
    ["a", page(text("冬のセール開催中❄️"), { type: "image", props: { url: "https://example.com/冬のセール.png" } }, { type: "button", props: { title: "見る" }, onTap: [{ type: "navigate", route: "冬のセール" }] })],
    ["b", { version: 1, body: { type: "column", children: [{ type: "@component/banner", args: { title: "冬のｾｰﾙ" } }] } }],
    ["c", null],
  ]);
  assert.deepEqual(findText(docs, "冬のセール"), [
    { screen: "a", text: "冬のセール", path: null, link: false },
    { screen: "a", text: "冬のセール開催中❄️", path: [{ slot: "children", index: 0 }], link: false },
    { screen: "b", text: "冬のｾｰﾙ", path: [{ slot: "children", index: 0 }], link: false },
  ]);
  assert.deepEqual(findText(docs, " 　"), []);
});

test("置き換えるのは書いたとおりの文字だけ。URL・画面の名前・式の中は変えない", () => {
  const before = page(text("冬のセール、冬のセール"), text("${state.冬のセール} 冬のセール"), { type: "image", props: { url: "冬のセール.png" } }, { type: "button", props: { title: "見る" }, onTap: [{ type: "navigate", route: "冬のセール" }] });
  const same: Json = { version: 1, body: text("関係ない") };
  const { docs, count } = replaceText([["a", before], ["b", same], ["c", null]], "冬のセール", "春$&のセール🌸");
  assert.equal(count, 3);
  assert.deepEqual([...docs.keys()], ["a"]);
  const after = docs.get("a") as { navigation: Json; body: { children: Json[] } };
  assert.deepEqual(after.navigation, { title: "春$&のセール🌸" });
  assert.deepEqual(after.body.children.slice(0, 2), [text("春$&のセール🌸、春$&のセール🌸"), text("${state.冬のセール} 春$&のセール🌸")]);
  assert.deepEqual(after.body.children.slice(2), (before as { body: { children: Json[] } }).body.children.slice(2));
  assert.deepEqual((before as { navigation: Json }).navigation, { title: "冬のセール" });
});

test("場合によって変わる文字は、その文字だけを置き換える", () => {
  const { docs, count } = replaceText([["a", { version: 1, body: text("${state.on ? '冬のセール中' : '準備中'}") }]], "冬", "春");
  assert.equal(count, 1);
  assert.deepEqual(docs.get("a"), { version: 1, body: text("${state.on ? '春のセール中' : '準備中'}") });
});

test("置き換えの端：NFD・エスケープ・閉じていない式・空", () => {
  assert.equal(replacedText("か\u3099くせい", "がく", "学"), "学せい");
  assert.equal(replacedText("$${a} 冬", "冬", "春"), "$${a} 春");
  // 「$」が次の式とくっついて、式が文字に変わらない。
  assert.equal(replacedText("合計 ¥${item.price}", "¥", "$"), "合計 ${'$'}${item.price}");
  assert.equal(replacedText("合計 ¥", "¥", "$"), "合計 $");
  assert.equal(replacedText("冬 ${a", "冬", "春"), null);
  assert.equal(replacedText("冬", "", "春"), null);
  assert.equal(replacedText("夏", "冬", "春"), null);
  assert.equal(replacedText("冬の", "冬", ""), "の");
});

test("アプリの処理に渡す値と、出し分けの条件に使う文字は置き換えない。式は「…」で見せ、中身には当てない", () => {
  const custom = (label: string): Json => ({ type: "button", props: { title: "冬" }, onTap: [{ type: "custom", name: "send", args: { label } }] });
  const row: Json = { type: "list", props: { items: [{ title: "冬" }] }, template: text("${item.title == '冬' ? 'A' : item.title}") };
  const used = (title: string): Json => ({ type: "@component/banner", args: { title } });
  const { docs, count } = replaceText([["a", page(custom("冬"), used("冬物"))], ["b", { version: 1, body: { type: "column", children: [row] } }]], "冬", "春");
  assert.equal(count, 3);
  assert.deepEqual([...docs.keys()], ["a"]);
  assert.deepEqual((docs.get("a") as { body: { children: Json[] } }).body.children, [{ ...(custom("冬") as object), props: { title: "春" } }, used("春物")]);
  const price = new Map<string, Json>([["a", { version: 1, body: text("合計 ${item.price} 円") }]]);
  assert.deepEqual(findText(price, "price"), []);
  assert.equal(findText(price, "合計")[0]?.text, "合計 … 円");
});

test("途中だけ太字にした文字・部分ごとに分けた文字も、画面で見えるとおりに探せる", () => {
  const spans: Json = { type: "text", props: { spans: [{ text: "冬の" }, { text: "セール", fontWeight: "bold" }, { text: "❤️" }] } };
  const docs: Array<[string, Json]> = [["a", page(text("冬の**セール**開催", { format: "markdown" }), spans, text("a**b", {}))]];
  const found = (query: string) => findText(docs, query).map((hit) => hit.text);
  assert.deepEqual(found("冬のセール"), ["冬のセール", "冬のセール開催", "冬のセール❤️"]);
  assert.deepEqual(found("セール❤️"), ["冬のセール❤️"]);
  assert.deepEqual(found("セール"), ["冬のセール", "冬のセール開催", "セール"]);
  assert.deepEqual(found("a**b"), ["a**b"]);
});

test("リンクの URL の中は、URL を打ったときだけ置き換える", () => {
  const link = text("[sale を見る](https://example.jp/sale)、https://example.jp/sale の sale", { format: "markdown" });
  const replaced = (from: string, to: string) => ((replaceText([["a", page(link)]], from, to).docs.get("a") as { body: { children: Array<{ props: Json }> } }).body.children[0] as { props: { text: string } }).props.text;
  assert.equal(replaced("sale", "特集"), "[特集 を見る](https://example.jp/sale)、https://example.jp/sale の 特集");
  assert.equal(replaced("example.jp/sale", "example.jp/spring"), "[sale を見る](https://example.jp/spring)、https://example.jp/spring の sale");
  assert.equal(replaceText([["a", page(text("[見る](https://example.jp/sale)", { format: "markdown" }))]], "sale", "特集").count, 0);
  assert.equal(replaceText([["a", page(text("[本](https://example.jp/本_(小説(上))/第1章)", { format: "markdown" }))]], "第1章", "X").count, 0);
});

test("札のことばを置き換えると、押したときに開く画面へ渡すことばと題も変わる", () => {
  const chip = (word: string): Json => ({ type: "text", props: { text: word }, onTap: { type: "navigate", route: "results", params: { q: word, title: `「${word}」の検索結果` } } });
  const page = (...words: string[]): Json => ({ version: 1, body: { type: "row", children: words.map(chip) } });
  assert.deepEqual(replaceText([["s", page("冬ニット", "コート", "冬小物")]], "冬", "春").docs.get("s"), page("春ニット", "コート", "春小物"));
});

test("字の無い「30%」「¥1,980」だけの札も、探す・まとめて置き換えるで見つかる", () => {
  const page: Json = { version: 1, body: { type: "column", children: ["30%", "３０％", "¥1,980", "3", "$20"].map((text) => ({ type: "text", props: { text } })) } };
  assert.equal(findText([["a", page]], "30%").length, 2);
  assert.equal(replaceText([["a", page]], "30%", "20%").count, 2);
  assert.equal(findText([["a", page]], "1,980").length, 1);
  assert.equal(findText([["a", page]], "$20").length, 1);
  assert.equal(findText([["a", page]], "3").some(({ text }) => text === "3"), false);
});

test("下のタブの名前も探す（かなの違い・全角は同じとみなす）。タブが無い・何も打っていないなら空", () => {
  const app: Json = { version: 1, tabs: [{ id: "a", label: "ホーム", route: "home" }, { id: "b", label: "お気に入り", route: "fav" }, { id: "c", route: "x" }] };
  assert.deepEqual(tabsWith(app, "お気に入り"), ["お気に入り"]);
  assert.deepEqual(tabsWith(app, " ほーむ "), ["ホーム"]);
  assert.deepEqual(tabsWith(app, "セール"), []);
  assert.deepEqual(tabsWith(app, " "), []);
  assert.deepEqual(tabsWith(null, "ホーム"), []);
});

test("URL を打つと、タップすると開く URL も探して置き換える（ふつうの言葉・日付では変えない）", () => {
  const button = (url: string): Json => ({ type: "button", props: { title: "会社案内を見る" }, onTap: [{ type: "haptic" }, { type: "openURL", url }] });
  const page = (url: string): Json => ({ version: 1, body: { type: "column", children: [button(url), { type: "text", props: { text: "見る" }, onTap: { type: "share", text: "見る", url } }] } });
  const old = page("https://old.example/news/12/28?id=${state.id}");
  assert.deepEqual(findText([["a", old]], "old.example"), [0, 1].map((index) => ({ screen: "a", text: "https://old.example/news/12/28?id=…", path: [{ slot: "children", index }], link: true })));
  const replaced = replaceText([["a", old]], "old.example", "new.example/shop");
  assert.deepEqual([replaced.count, replaced.docs.get("a")], [2, page("https://new.example/shop/news/12/28?id=${state.id}")]);
  for (const query of ["news", "12/28", "1.5"]) assert.deepEqual([findText([["a", old]], query).length, replaceText([["a", old]], query, "X").count], [0, 0], query);
});

test("電話番号を探すと、電話をかけるボタンの番号も見つかり、一緒に替わる", () => {
  const page = (shown: string, url: string): Json => ({ version: 1, body: { type: "column", children: [{ type: "text", props: { text: `お電話は ${shown}` }, onTap: { type: "openURL", url } }] } });
  const before = page("03-1234-5678", "tel:0312345678");
  assert.deepEqual(findText([["a", before]], "03-1234-5678").map(({ link }) => link), [false, true]);
  assert.deepEqual(replaceText([["a", before]], "03-1234-5678", "06-9876-5432").docs.get("a"), page("06-9876-5432", "tel:0698765432"));
  assert.equal(findText([["a", before]], "03-1234").length, 1, "番号の途中では、かけ先まで見ない");
  assert.deepEqual(replaceText([["a", before]], "03-1234-5678", "準備中").docs.get("a"), page("準備中", "tel:0312345678"), "番号でないものには替えない");
});

test("まとめて置き換えると、店の共通のコンポーネントの中の文字も一緒に替わる", () => {
  const text = (value: string): Json => ({ type: "text", props: { text: value } });
  const library: Json = { version: 1, components: { shelf: { args: { title: "冬のセール❤️" }, body: { type: "column", children: [text("冬のセール中"), text("別の文")] } }, card: { body: text("別の文") } } };
  const both = replaceEverywhere(new Map([["home", { version: 1, body: text("冬のセール") }]]), new Map([["store", library]]), "冬のセール", "春");
  assert.deepEqual([...both.docs], [["home", { version: 1, body: text("春") }]]);
  assert.deepEqual([...both.libraries], [["store", { version: 1, components: { shelf: { args: { title: "春❤️" }, body: { type: "column", children: [text("春中"), text("別の文")] } }, card: { body: text("別の文") } } }]]);
  assert.equal(both.count, 3);
  // 画面にしか無い・どちらにも無い。
  assert.equal(replaceEverywhere(new Map([["home", { version: 1, body: text("夏") }]]), new Map([["store", library]]), "夏", "秋").libraries.size, 0);
  assert.equal(replaceEverywhere(new Map(), new Map([["store", null]]), "夏", "秋").count, 0);
});
