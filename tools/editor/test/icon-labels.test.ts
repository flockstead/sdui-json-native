import assert from "node:assert/strict";
import { test } from "node:test";
import { findIcons, iconLabel } from "../src/icon-labels.ts";
import { ICON_PATHS } from "../src/icons.generated.ts";

const names = Object.keys(ICON_PATHS);

test("標準のアイコンは、どれも日本語の呼び名を持つ", () => {
  assert.deepEqual(names.filter((name) => iconLabel(name) === name), []);
  assert.equal(iconLabel("heart.fill"), "ハート・お気に入り（塗り）");
  assert.equal(iconLabel("appLogo"), "appLogo");
  assert.equal(iconLabel("constructor"), "constructor");
});

test("日本語でも名前でも探せる", () => {
  assert.deepEqual(findIcons(names, "ｶｰﾄ"), ["cart", "cart.fill"]);
  assert.deepEqual(findIcons(names, "CART　塗り"), ["cart.fill"]);
  assert.equal(findIcons(names, " ").length, names.length);
  assert.deepEqual(findIcons(names, "🍵"), []);
});

test("運営の人の言葉・空白の有無・ひらがなでも見つかる", () => {
  for (const [query, name] of [["Tシャツ", "tshirt"], ["レビュー", "star"], ["お店", "store"], ["はーと", "heart"], ["マイページ", "person"], ["右矢印", "chevronForward"], ["買い物かご", "cart"], ["虫眼鏡", "search"]] as const) assert.ok(findIcons(names, query).includes(name), query);
  assert.deepEqual(findIcons(names, "🌸"), []);
});
