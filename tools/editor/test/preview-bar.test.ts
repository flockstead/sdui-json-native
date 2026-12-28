import assert from "node:assert/strict";
import { test } from "node:test";
import type { Json, JsonObject } from "../src/json.ts";
import { badgeText, barLook, barSearch, drawnBar, hasBackButton, hasLargeTitle, screenScheme, topBand } from "../src/preview-bar.ts";
import { iconMask, splitEmoji } from "../src/preview-ink.ts";
import { inkGradient, inkOf } from "../src/preview-paint.ts";
import { textStyleOf } from "../src/preview-text.ts";
import { appAppearance, colorsByScheme, schemeOf } from "../src/theme.ts";

const page = (navigation: JsonObject, body: JsonObject = { type: "column", children: [] }): JsonObject => ({ version: 1, navigation, body });
const wide: JsonObject = { type: "scroll", props: { ignoresSafeArea: "top" }, children: [] };
const look = { background: "#112233" };

test("見た目の固定は、画面・アプリ全体の設定・テーマ・端末の順に決める", () => {
  assert.equal(screenScheme(page({ appearance: "dark" }), "light"), "dark");
  assert.equal(screenScheme(page({ appearance: "system" }), "light"), "light");
  assert.equal(screenScheme(null, "dark"), "dark");
  assert.equal(schemeOf({ appearance: "light" }, "light", { appearance: "dark" }), "dark");
  assert.equal(schemeOf({ appearance: "light" }, "dark", { appearance: "system" }), "dark");
  assert.equal(schemeOf({ appearance: "light" }, "dark", {}), "light");
  assert.equal(appAppearance({ appearance: "purple" }, null), "system");
  const colors = colorsByScheme({ colors: { text: { light: "#111111", dark: "#EEEEEE" } } }, []);
  assert.deepEqual([colors.light.get("text"), colors.dark.get("text")], ["#111111", "#EEEEEE"]);
});

test("上のバーの色はアプリ全体の設定から読み、テーマの名前も引く", () => {
  const app: Json = { navigationBar: { background: "@color/bar", tint: "#FF0000", title: "@color/none" } };
  assert.deepEqual(barLook(app, new Map([["bar", "#ABCDEF"]])), { background: "#ABCDEF", tint: "#FF0000", title: undefined });
  assert.deepEqual(barLook(null, new Map()), { background: undefined, tint: undefined, title: undefined });
});

test("透明なバーは、中身がバーの下まで広がるときだけ重ねる", () => {
  assert.deepEqual(topBand(page({ title: "a" }, wide), look), { overlaid: false, background: "#112233" });
  assert.deepEqual(topBand(page({ barStyle: "scrollEdge" }, wide), look), { overlaid: true });
  assert.deepEqual(topBand(page({ barStyle: "transparent" }, { type: "column", children: [wide] }), look), { overlaid: true });
  // 大きさの決まった写真だけを広げる画面・重ねる枠の中は、後ろの部品の場所が変わってしまうので重ねない。
  assert.deepEqual(topBand(page({ barStyle: "transparent" }, { type: "column", children: [{ type: "image", props: { ignoresSafeArea: "top" } }] }), look), { overlaid: false });
  assert.deepEqual(topBand(page({ barStyle: "transparent" }, { type: "stack", children: [wide] }), look), { overlaid: false });
  // navigation の無い画面にも、アプリは色の付いたバーを出す。
  assert.deepEqual(topBand({ version: 1, body: wide }, look), { overlaid: false, background: "#112233" });
});

test("バーは、隠した画面のほかはいつも描く（題を書く前から、アプリと同じ場所を取る）", () => {
  const body: JsonObject = { type: "column" };
  for (const document of [{ version: 1, body }, { version: 1, navigation: null, body }, page({}), page({ title: "" }), page({ title: "初売り" })]) assert.notEqual(drawnBar(document), null);
  // 部品だけの見本・読めない画面には描かない。
  for (const document of [page({ bar: "hidden" }), body, null, "x", { version: 1, navigation: [], body }] as Json[]) assert.equal(drawnBar(document), null);
});

test("戻るボタンは、下のタブの最初の画面には描かない", () => {
  const app: Json = { tabs: [{ id: "home", route: "home" }, null] };
  assert.equal(hasBackButton(app, "home"), false);
  assert.equal(hasBackButton(app, "初売り"), true);
  assert.equal(hasBackButton({}, "home"), true);
  assert.equal(hasBackButton(null, "home"), false);
});

test("バーを隠した画面の状態バーは、いちばん外の枠の色で塗る", () => {
  const body = (props: JsonObject): JsonObject => ({ type: "column", props, children: [] });
  assert.equal(topBand(page({ bar: "hidden" }, body({ background: "#FAF6F0" })), look).background, "#FAF6F0");
  assert.equal(topBand(page({ bar: "hidden" }, body({ background: "#FAF6F0", cornerRadius: 8 })), look).background, undefined);
  assert.equal(topBand(page({ bar: "hidden", barStyle: "transparent" }, body({ background: "#FAF6F0" })), look).background, undefined);
  assert.equal(topBand(page({ bar: "hidden" }, wide), look).overlaid, true);
});

test("バッジは 1 以上の整数・文字・印だけを出す", () => {
  const values: Json[] = [0, 1, 99, 100, 1.5, -1, "", "新着", true, false, null, {}];
  assert.deepEqual(values.map(badgeText), [null, "1", "99", "99+", null, null, null, "新着", "", null, null, null]);
});

test("大きなタイトルと検索欄は、読める形のときだけ描く", () => {
  assert.equal(hasLargeTitle(page({ titleDisplay: "large" })), true);
  assert.equal(hasLargeTitle(page({ titleDisplay: "large", titleImage: { url: "https://example.com/a.png", aspectRatio: 2 } })), false);
  assert.equal(hasLargeTitle(page({ title: "a" })), false);
  assert.equal(barSearch(page({ search: { bind: "q" } }))?.bind, "q");
  for (const search of [null, {}, { bind: "" }, "q"] as Json[]) assert.equal(barSearch(page({ search })), null);
});

test("文字の色のグラデーションを読み、1 色で塗る所は最初の色にする", () => {
  const color: Json = { linear: { colors: ["#F5B700", "#FF6A3D"], from: "start", to: "end" } };
  assert.match(inkGradient(color) ?? "", /^linear-gradient\(90deg, #F5B700/);
  assert.equal(inkGradient("#F5B700"), undefined);
  assert.equal(textStyleOf({ color }).color, "#F5B700");
  assert.equal(inkOf({ radial: { colors: ["#111111", "#222222"] } }), "#111111");
  assert.equal(inkOf({ linear: { colors: ["#111111"] } }), undefined);
});

test("絵文字は塗らないように分ける", () => {
  assert.deepEqual(splitEmoji("期間限定✨セール"), [{ text: "期間限定", emoji: false }, { text: "✨", emoji: true }, { text: "セール", emoji: false }]);
  assert.deepEqual(splitEmoji("❤️👨‍👩‍👧👍🏽🇯🇵1️⃣").map(({ emoji }) => emoji), [true]);
  assert.deepEqual(splitEmoji("か\u3099 50% #1"), [{ text: "か\u3099 50% #1", emoji: false }]);
  assert.deepEqual(splitEmoji(""), []);
  assert.match(iconMask("M0 0"), /^url\("data:image\/svg\+xml,%3Csvg/);
});
