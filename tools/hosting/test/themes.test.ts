import assert from "node:assert/strict";
import { test } from "node:test";
import { exportBase } from "../src/export.ts";
import { collectSamples } from "../src/publish.ts";
import { entryView, parseReleaseInput } from "../src/release-api.ts";
import { testApi } from "./test-api.ts";

// 名前付きのテーマ（骨格の theme が指す）の決まり。既定のテーマ（/v1/theme）とは別の札。下書き・公開・配信は named-documents.test.ts。

const shop = JSON.stringify({ colors: { shopBg: { light: "#FBF8F3", dark: "#1C1A17" } } });
const cafe = JSON.stringify({ colors: { brand: "#6B4A2F" } });

const setup = () => testApi({ now: () => Date.UTC(2026, 11, 9) }).call;

test("名前付きのテーマは、既定のテーマとは別の札。不正な本文は断る", async () => {
  const call = setup();
  const publish = async (path: string, body: string) => {
    const { draftHash } = (await (await call("PUT", `${path}/draft`, { body })).json()) as { draftHash: string };
    await call("POST", `${path}/publish`, { body: JSON.stringify({ hash: draftHash }) });
  };
  await publish("/v1/admin/themes/shop", shop);
  assert.equal((await call("GET", "/v1/theme", { user: null })).status, 404);
  await publish("/v1/admin/theme", cafe);
  assert.deepEqual(await (await call("GET", "/v1/theme", { user: null })).json(), JSON.parse(cafe));
  assert.deepEqual(await (await call("GET", "/v1/themes/shop", { user: null })).json(), JSON.parse(shop));
  const list = (await (await call("GET", "/v1/admin/themes")).json()) as { themes: Array<{ name: string }> };
  assert.deepEqual(list.themes.map((t) => t.name), ["shop"]);
  for (const body of ["[]", '{"colors": []}', '{"unknown": 1}']) {
    assert.equal((await call("PUT", "/v1/admin/themes/b/draft", { body, headers: { "If-None-Match": "*" } })).status, 422, body);
  }
});

test("見本の <名前>.theme.json は、骨格の theme が指せば名前付きのテーマ、指さなければ既定のテーマ。リリース・書き出しも扱う", () => {
  const { entries, problems } = collectSamples([
    { path: "cafe.theme.json", text: cafe },
    { path: "shop.theme.json", text: shop },
    { path: "shop.app.json", text: JSON.stringify({ theme: "shop", tabs: [] }) },
    { path: "cafe.app.json", text: "{ not json" },
    { path: "shop/shop-home.json", text: "{}" },
  ]);
  assert.deepEqual(problems, []);
  assert.deepEqual(entries.map((e) => [e.kind, e.name]), [["screen", "shop-home"], ["theme", "theme"], ["namedTheme", "shop"], ["app", "cafe"], ["app", "shop"]]);
  // どの骨格も指していないテーマが 2 つあれば、既定が決まらないので問題にする。
  const two = collectSamples([
    { path: "a.theme.json", text: cafe },
    { path: "b.theme.json", text: shop },
  ]);
  assert.equal(two.problems.length, 1);
  assert.deepEqual(entryView("_themes.shop"), { kind: "namedTheme", name: "shop" });
  const parsed = parseReleaseInput({ entries: [{ kind: "namedTheme", name: "shop", hash: "a".repeat(64) }, { kind: "theme", hash: "b".repeat(64) }] });
  assert.deepEqual(parsed.ok && parsed.entries, [{ name: "_themes.shop", hash: "a".repeat(64) }, { name: "_theme", hash: "b".repeat(64) }]);
  assert.equal(parseReleaseInput({ entries: [{ kind: "namedTheme", hash: "a".repeat(64) }] }).ok, false);
  assert.equal(exportBase("_themes.shop"), "themes/shop");
});
