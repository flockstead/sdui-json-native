import assert from "node:assert/strict";
import { test } from "node:test";
import { isPlainSource } from "../src/locale-texts.ts";
import { distinctResourceName, leftText, nextUnfinished, pathOf, placeName, resourceName, rowPlace, sourceParts, stepResource } from "../src/translate-view.ts";
import type { Json } from "../src/json.ts";
import { rowsOf, EMPTY_TABLE, type TranslateResource } from "../src/translate.ts";

const cart: TranslateResource = {
  base: "cart",
  kind: "screen",
  document: {
    navigation: { title: "カート ❤️" },
    body: {
      type: "column",
      children: [
        { type: "text", props: { text: "カート ❤️" } },
        { type: "button", props: { label: "注文する" } },
        { type: "promoBanner", args: { title: "か\u3099いこく" } },
      ],
    },
  },
};

test("場所の呼び名：部品の呼び名とキーの呼び名をつなぐ", () => {
  assert.equal(placeName(cart.document, "/navigation/title"), "上の帯の題");
  assert.equal(placeName(cart.document, "/body/children/1/props/label"), "ボタンの文字");
  assert.equal(placeName(cart.document, "/body/children/2/args/title"), "お知らせのバナーの見出し");
  assert.equal(placeName({ body: { type: "@component/promoBanner", args: { note: "31 日まで" } } }, "/body/args/note"), "お知らせのバナーの添え書き");
  assert.equal(placeName({ title: "ホーム" }, "/title"), "画面の題");
  assert.equal(placeName({ components: { storeHeader: { body: { label: "x" } } } }, "/components/storeHeader/body/label"), "店の頭（ロゴ・検索）の文字");
  assert.equal(placeName(cart.document, "/body/children/0/props/text"), "文");
  assert.equal(placeName({}, "/unknownKey"), "unknownKey");
});

test("同じ文が何か所にもあれば「ほか N か所」", () => {
  const rows = rowsOf(cart, EMPTY_TABLE);
  assert.equal(rowPlace(cart, rows.find((row) => row.source === "カート ❤️")!), "上の帯の題（ほか 1 か所）");
  assert.equal(rowPlace(cart, rows.find((row) => row.source === "注文する")!), "ボタンの文字");
});

test("JSON Pointer を場所に（~1・~0 と番号）", () => {
  assert.deepEqual(pathOf("/a~1b/0/c~0d/10"), ["a/b", 0, "c~d", 10]);
  assert.deepEqual(pathOf("/01"), ["01"]);
  assert.deepEqual(pathOf(""), []);
});

test("訳すものの呼び名は画面の題（無ければ名前）", () => {
  assert.equal(resourceName(cart), "カート ❤️");
  const twin = { base: "screen2", kind: "screen" as const, document: cart.document };
  assert.deepEqual([distinctResourceName(cart, [cart]), distinctResourceName(twin, [cart, twin])], ["カート ❤️", "カート ❤️（screen2）"]);
  assert.equal(resourceName({ base: "x", kind: "screen", document: {} }), "x");
  assert.equal(resourceName({ base: "_app.main", kind: "app", document: {} }), "アプリ全体（タブなど）");
});

test("前・次へ送る（端で止まる）", () => {
  assert.equal(stepResource(["a", "b", "c"], "b", 1), "c");
  assert.equal(stepResource(["a", "b", "c"], "c", 1), null);
  assert.equal(stepResource(["a", "b", "c"], "a", -1), null);
  assert.equal(stepResource(["a"], null, 1), "a");
});

test("アクションの文言とボタンの題の呼び名", () => {
  const document: Json = { body: { type: "button", props: { title: "消す" }, onTap: [{ type: "alert", title: "消しますか？" }, { type: "toast", message: "消しました" }] } };
  assert.equal(placeName(document, "/body/props/title"), "ボタンの文字");
  assert.equal(placeName(document, "/body/onTap/0/title"), "確認の窓の題");
  assert.equal(placeName(document, "/body/onTap/1/message"), "短い知らせの文");
});

test("元の文を、文と差し込みに分ける（日本語・絵文字・閉じない差し込み）", () => {
  assert.deepEqual(sourceParts("あと ${formatCurrency(n, 'JPY')} で❤️無料"), [
    { text: "あと ", expression: false },
    { text: "${formatCurrency(n, 'JPY')}", expression: true },
    { text: " で❤️無料", expression: false },
  ]);
  assert.deepEqual(sourceParts("${a}${b}"), [{ text: "${a}", expression: true }, { text: "${b}", expression: true }]);
  assert.deepEqual(sourceParts("壊れた ${a"), [{ text: "壊れた ${a", expression: false }]);
  assert.deepEqual(sourceParts(""), []);
});

test("表・グラフ・カレンダー・写真の文言の場所を、英語のキーを出さずに呼ぶ", () => {
  const document: Json = { version: 1, body: { type: "column", children: [{ type: "table", props: { columns: ["日"], rows: [["休み"], { a: { text: "x", alt: "y" } }] } }, { type: "chart", props: { items: [{ m: "1月" }], series: [{ name: "売上" }], valueSuffix: "円" } }, { type: "calendar", props: { labels: { "2027-01-01": "休" } } }, { type: "image", props: { alt: "花 🌸" } }] } };
  const names = ["0/props/columns/0", "0/props/rows/0/0", "0/props/rows/1/a/alt", "1/props/items/0/m", "1/props/series/0/name", "1/props/valueSuffix", "2/props/labels/2027-01-01", "3/props/alt"].map((at) => placeName(document, `/body/children/${at}`));
  assert.deepEqual(names, ["表の列の名前", "表の 1 行目", "表の 2 行目の説明（読み上げ）", "グラフの項目の名前", "グラフの色分けの名前", "グラフの数の後ろに付ける文字", "カレンダーの 2027-01-01 の文字", "画像の説明（読み上げ）"]);
});

test("日本語の入っていない文は、そのまま使える（差し込む値の中に日本語があれば外す）", () => {
  assert.deepEqual(["SALE", "YOUR CART ❤️", "${state.n} / 30%", ""].map(isPlainSource), [true, true, true, true]);
  assert.deepEqual(["カート", "か\u3099いこく", "削除", "ｶｰﾄ", "SALE中", "${state.free ? '送料無料' : ''} SALE"].map(isPlainSource), [false, false, false, false, false, false]);
});

test("次に訳が残っているもの：終わりまで来たら先頭から探し、今のものは選ばない", () => {
  const left = (counts: Record<string, number>) => (base: string) => counts[base] ?? 0;
  assert.equal(nextUnfinished(["a", "b", "c"], "a", left({ a: 1, c: 2 })), "c");
  assert.equal(nextUnfinished(["a", "b", "c"], "c", left({ a: 1, b: 2 })), "a");
  assert.equal(nextUnfinished(["a", "b"], "b", left({ b: 3 })), null);
  assert.equal(nextUnfinished([], null, left({})), null);
});

test("訳の残りは、前の訳のまま出る所と、元の言語のまま出る所を分けて言う", () => {
  assert.equal(leftText({ untranslated: 2, stale: 0 }), "まだ訳していない文が 2 個あります（元の言語のまま出ます）。");
  assert.equal(leftText({ untranslated: 0, stale: 1 }), "元の文を直したのに、前の訳のまま出る文が 1 個あります。");
  assert.equal(leftText({ untranslated: 2, stale: 1 }), "元の文を直したのに、前の訳のまま出る文が 1 個あります。まだ訳していない文が 2 個あります（元の言語のまま出ます）。");
});

test("閉じる前の確認と、開く画面に渡す題の呼び名", () => {
  const document: Json = { version: 1, navigation: { title: "題", confirmLeave: { title: "閉じますか", leave: "閉じる" } }, body: { type: "button", props: { title: "見る" }, onTap: { type: "navigate", route: "list", params: { title: "冬" } } } };
  assert.equal(placeName(document, "/navigation/confirmLeave/leave"), "閉じる前の確認の閉じるボタン");
  assert.equal(placeName(document, "/navigation/confirmLeave/title"), "閉じる前の確認の聞く文");
  assert.equal(placeName(document, "/body/onTap/params/title"), "開く画面の題");
});
