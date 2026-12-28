import assert from "node:assert/strict";
import { test } from "node:test";
import { themeInUse, themeOnScreen } from "../src/appearance.ts";
import type { Json } from "../src/json.ts";
import { checkDrafts } from "../src/release-check.ts";

test("色を比べる見た目は、アプリ全体の設定がテーマに勝ち、骨格ごとに違えば両方", () => {
  assert.equal(themeInUse({ appearance: "dark" }, []).appearance, "dark");
  assert.equal(themeInUse({ appearance: "dark" }, [{ appearance: "light" }]).appearance, "light");
  assert.equal(themeInUse(null, [{ appearance: "light" }, { appearance: "light" }]).appearance, "light");
  assert.equal(themeInUse(null, [{ appearance: "light" }, {}]).appearance, "system");
});

test("公開の窓は、白いカードの色を書いていない文字を、ダークになるアプリでだけ知らせる。テーマが無くても見る", () => {
  const draft: Json = { version: 1, body: { type: "column", props: { background: "#FFFFFF" }, children: [{ type: "text", props: { text: "か\u3099" } }] } };
  const found = (themes: Json[], app: Json) => checkDrafts([{ name: "a", draft }], [{ name: "main", draft: app }], themes.map((theme, i) => ({ name: `t${i}`, draft: theme }))).filter(({ kind }) => kind === "theme").map(({ path }) => path);
  const app = { version: 1, tabs: [{ id: "a", route: "a", label: "あ" }] };
  assert.deepEqual(found([], app), ["/body/children/0/props/color"]);
  assert.deepEqual(found([{}], { ...app, appearance: "light" }), []);
  assert.deepEqual(found([{ appearance: "light" }], app), []);
  // どのテーマで描くか決まらなければ見ない。
  assert.deepEqual(found([{}, {}], app), []);
});

test("画面で決めた見た目は、アプリの見た目に勝つ", () => {
  assert.deepEqual(themeOnScreen({ appearance: "light", colors: {} }, { navigation: { appearance: "dark" } }), { appearance: "dark", colors: {} });
  assert.deepEqual(themeOnScreen(null, { navigation: { appearance: "light" } }), { appearance: "light" });
  assert.deepEqual(themeOnScreen({ appearance: "light" }, { navigation: { appearance: "system" } }), { appearance: "light" });
  assert.equal(themeOnScreen(null, null), null);
});
