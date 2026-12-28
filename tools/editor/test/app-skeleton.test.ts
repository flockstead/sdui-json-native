import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import {
  addTab,
  unseenBarColors,
  newTabRoute,
  setTabRoute,
  BAR_COLORS,
  isBarColor,
  problemPlace,
  barColor,
  MAX_TABS,
  moveTab,
  newApp,
  nextTabId,
  removeTab,
  renameTab,
  setAppAppearance,
  setBarColor,
  setInitialTab,
  setTabField,
  setTabIconImage,
  tabIconImage,
  tabId,
  tabsOf,
} from "../src/app-skeleton.ts";
import type { Json, JsonObject } from "../src/json.ts";
import { createAppValidator } from "../src/validate.ts";

const repo = join(import.meta.dirname, "..", "..", "..");
const schema = JSON.parse(readFileSync(join(repo, "schema", "sdui.schema.json"), "utf8")) as Json;
const validate = createAppValidator(schema);

function app(count: number): JsonObject {
  return { version: 1, tabs: Array.from({ length: count }, (_, i) => ({ id: `t${i}`, label: `タブ ${i}`, route: `screen-${i}` })) };
}

const ids = (value: JsonObject) => tabsOf(value).map(tabId);

test("アプリの骨格: 新しく作った形も、見本の骨格も、スキーマに通る", () => {
  assert.deepEqual(validate(newApp("home")), []);
  const samples = join(repo, "tools", "editor", "samples");
  const files = readdirSync(samples).filter((name) => name.endsWith(".app.json"));
  assert.ok(files.length > 0);
  for (const name of files) assert.deepEqual(validate(JSON.parse(readFileSync(join(samples, name), "utf8")) as Json), [], name);
  // タブが無い・6 つ（上限 + 1）は通らない。
  assert.notDeepEqual(validate({ tabs: [] }), []);
  assert.notDeepEqual(validate(app(MAX_TABS + 1)), []);
  assert.deepEqual(validate(app(MAX_TABS)), []);
});

test("アプリの骨格: タブを足すのは上限まで。足した id は重ならない", () => {
  let value = app(MAX_TABS - 2);
  value = addTab(value, "home") as JsonObject;
  assert.equal(tabId(tabsOf(value).at(-1)), "tab");
  value = addTab(value, "home") as JsonObject;
  assert.equal(tabId(tabsOf(value).at(-1)), "tab2");
  assert.equal(tabsOf(value).length, MAX_TABS);
  assert.equal(addTab(value, "home"), null);
  assert.deepEqual(validate(value), []);
  assert.equal(nextTabId({ tabs: [{ id: "tab" }, { id: "tab3" }] }), "tab2");
});

test("アプリの骨格: 最後の 1 つは消せず、最初に選ぶタブを消したら initialTab も消す", () => {
  assert.equal(removeTab(app(1), 0), null);
  assert.equal(removeTab(app(2), 2), null);
  const value = setInitialTab(app(3), "t1");
  const removed = removeTab(value, 1) as JsonObject;
  assert.deepEqual(ids(removed), ["t0", "t2"]);
  assert.equal(Object.hasOwn(removed, "initialTab"), false);
  assert.equal((removeTab(value, 0) as JsonObject).initialTab, "t1");
  // 元の値は変えない。
  assert.equal(tabsOf(value).length, 3);
});

test("アプリの骨格: 動かす・id を変える（重なる id は断り、initialTab も追う）", () => {
  assert.deepEqual(ids(moveTab(app(3), 0, 3) as JsonObject), ["t1", "t2", "t0"]);
  assert.deepEqual(ids(moveTab(app(3), 2, 0) as JsonObject), ["t2", "t0", "t1"]);
  const same = app(3);
  assert.equal(moveTab(same, 0, 1), null);
  const value = setInitialTab(app(2), "t0");
  assert.equal(renameTab(value, 0, "t1"), null);
  assert.equal(renameTab(value, 0, ""), null);
  const renamed = renameTab(value, 0, "ホーム🏠") as JsonObject;
  assert.deepEqual(ids(renamed), ["ホーム🏠", "t1"]);
  assert.equal(renamed.initialTab, "ホーム🏠");
  assert.deepEqual(validate(renamed), []);
});

test("アプリの骨格: タブの欄。空の icon・badge は消し、label・route は空でも書く", () => {
  let value = setTabField(app(1), 0, "icon", "bell");
  value = setTabField(value, 0, "badge", "${env.unread}");
  assert.deepEqual(tabsOf(value)[0], { id: "t0", label: "タブ 0", route: "screen-0", icon: "bell", badge: "${env.unread}" });
  value = setTabField(value, 0, "icon", "");
  value = setTabField(value, 0, "badge", undefined);
  value = setTabField(value, 0, "label", "が ❤️");
  assert.deepEqual(tabsOf(value)[0], { id: "t0", label: "が ❤️", route: "screen-0" });
  assert.deepEqual(validate(value), []);
  assert.deepEqual(tabsOf(setTabField(value, 0, "route", ""))[0], { id: "t0", label: "が ❤️", route: "" });
  assert.notDeepEqual(validate(setTabField(value, 0, "route", "")), []);
  assert.equal(setTabField(value, 5, "label", "x"), value);
});

test("アプリの骨格: バーの色。空にしたキーを消し、何も残らなければバーごと消す", () => {
  let value = setBarColor(app(1), "tabBar", "tint", "#0F1419");
  value = setBarColor(value, "tabBar", "background", "@color/background");
  assert.equal(barColor(value, "tabBar", "tint"), "#0F1419");
  assert.deepEqual(validate(value), []);
  value = setBarColor(value, "tabBar", "tint", null);
  assert.deepEqual(value.tabBar, { background: "@color/background" });
  value = setBarColor(value, "tabBar", "background", "");
  assert.equal(Object.hasOwn(value, "tabBar"), false);
  assert.equal(barColor(value, "navigationBar", "background"), null);
});

test("アプリの骨格: 上のバーはボタンと題の色も書ける（#1621）", () => {
  assert.deepEqual(BAR_COLORS.navigationBar, ["background", "tint", "title"]);
  let value = setBarColor(app(1), "navigationBar", "tint", "#C8873A");
  value = setBarColor(value, "navigationBar", "title", "@color/text");
  assert.deepEqual(value.navigationBar, { tint: "#C8873A", title: "@color/text" });
  assert.deepEqual(validate(value), []);
  assert.notDeepEqual(validate(setBarColor(value, "navigationBar", "title", "紺")), []);
});

test("アプリの骨格: 見た目と最初に選ぶタブは null でキーを消す", () => {
  const value = setAppAppearance(setInitialTab(app(2), "t1"), "dark");
  assert.equal(value.appearance, "dark");
  assert.deepEqual(validate(value), []);
  const cleared = setAppAppearance(setInitialTab(value, null), null);
  assert.equal(Object.hasOwn(cleared, "appearance"), false);
  assert.equal(Object.hasOwn(cleared, "initialTab"), false);
});

test("新しいタブは、まだタブに無い画面を開く。開く画面を変えると、人が付けていない名前も合わせる", () => {
  const app = { version: 1, tabs: [{ id: "home", label: "ホーム", icon: "home", route: "home" }] } as JsonObject;
  assert.equal(newTabRoute(app, ["cart", "home"]), "cart");
  assert.equal(newTabRoute(app, ["home"]), "home");
  assert.equal(newTabRoute(app, []), "home");
  const labelOf = (name: string) => ({ home: "ホーム", cart: "カート❤️", sale: "か\u3099いこくセール" })[name] ?? name;
  const added = addTab(app, "cart", labelOf("cart")) as JsonObject;
  const label = (value: JsonObject) => (value.tabs as JsonObject[])[1]?.label;
  assert.equal(label(added), "カート❤️");
  const moved = setTabRoute(added, 1, "sale", labelOf);
  assert.deepEqual([label(moved), (moved.tabs as JsonObject[])[1]?.route], ["か\u3099いこくセール", "sale"]);
  // 人が付けた名前は変えない。
  const named = setTabField(added, 1, "label", "かご");
  assert.equal(label(setTabRoute(named, 1, "sale", labelOf)), "かご");
  // 今の画面を複製したものに入れ替えるときも変えない。ほかの画面の複製なら合わせる。
  const copies = (name: string) => ({ copy: "カート❤️のコピー", other: "ホームのコピー" })[name] ?? labelOf(name);
  assert.equal(label(setTabRoute(added, 1, "copy", copies)), "カート❤️");
  assert.equal(label(setTabRoute(added, 1, "other", copies)), "ホームのコピー");
});

test("アイコンの画像の URL を書く。url を消すと iconImage ごと消す（#1855）", () => {
  const url = "https://example.com/絵❤️.png";
  const on = setTabIconImage(app(2), 1, "url", url);
  const both = setTabIconImage(on, 1, "selectedUrl", "https://example.com/on.png");
  assert.deepEqual([tabIconImage(tabsOf(both)[1], "url"), tabIconImage(tabsOf(both)[1], "selectedUrl")], [url, "https://example.com/on.png"]);
  assert.deepEqual(validate(both), []);
  assert.deepEqual(setTabIconImage(both, 1, "selectedUrl", ""), on);
  assert.deepEqual(setTabIconImage(both, 1, "url", ""), app(2));
  // url が無いまま selectedUrl だけは書けない。無いタブ・画像の無いタブは空。
  assert.deepEqual(setTabIconImage(app(2), 0, "selectedUrl", url), app(2));
  assert.deepEqual(setTabIconImage(app(2), 5, "url", url), app(2));
  assert.equal(tabIconImage(tabsOf(app(2))[0], "url"), "");
});

test("アプリの骨格: バーの色に書ける文字は、スキーマと同じ", () => {
  for (const value of ["#fff", "#FFFF", "#112233", "#11223344", "@color/赤", "@color/", "#12", "#12345", "赤", "red", "", "${state.c}"]) {
    const document = put(app(1), value);
    assert.equal(isBarColor(value), validate(document).length === 0, value);
  }
  function put(base: JsonObject, value: string): JsonObject {
    return { ...base, tabBar: { tint: value } };
  }
});

test("アプリの骨格: 直す所は、欄の見出しと同じ言葉で知らせる", () => {
  const broken = setTabField(app(2), 1, "icon", "Home Icon");
  assert.deepEqual([...new Set(validate(broken).map((p) => problemPlace(broken, p.path)))], ["2 番目のタブ「タブ 1」のアイコン"]);
  assert.equal(problemPlace(setTabField(app(1), 0, "label", ""), "/tabs/0/route"), "1 番目のタブの開く画面");
  assert.equal(problemPlace(app(1), "/tabs/0"), "1 番目のタブ「タブ 0」");
  assert.equal(problemPlace(app(1), "/navigationBar/tint"), "上のバーの色（ボタンの色）");
  assert.equal(problemPlace(app(1), ""), "全体");
});

test("背景とほとんど同じ色で見えないバーの文字・ボタンを見つける", () => {
  const app = (navigationBar: JsonObject, more: JsonObject = {}): JsonObject => ({ ...newApp("home"), navigationBar, ...more });
  assert.deepEqual(unseenBarColors(app({ background: "#000000" }), null, "navigationBar"), [{ key: "title", mode: "light" }]);
  assert.deepEqual(unseenBarColors(app({ background: "#000000" }, { appearance: "dark" }), null, "navigationBar"), []);
  assert.deepEqual(unseenBarColors(app({ background: "#000000", title: "#FFFFFF", tint: "#000000" }), null, "navigationBar"), [{ key: "tint", mode: null }]);
  assert.deepEqual(unseenBarColors(app({ background: "@color/brand", title: "#AA0000" }), { colors: { brand: "#AA0000" } }, "navigationBar"), [{ key: "title", mode: null }]);
  assert.deepEqual(unseenBarColors(newApp("home"), null, "navigationBar"), []);
  assert.deepEqual(unseenBarColors({ ...newApp("home"), tabBar: { tint: "#FFFFFF", background: "#FFFFFF" } }, null, "tabBar"), [{ key: "tint", mode: null }]);
  assert.deepEqual(unseenBarColors({ ...newApp("home"), tabBar: { background: "#000000" } }, null, "tabBar"), []);
});
