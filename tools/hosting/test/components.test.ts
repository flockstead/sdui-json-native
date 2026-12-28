import assert from "node:assert/strict";
import { test } from "node:test";
import { checkComponentLibrary, MAX_COMPONENT_LIBRARY_BYTES } from "../src/document.ts";
import { exportBase } from "../src/export.ts";
import { collectSamples } from "../src/publish.ts";
import { entryView, parseReleaseInput } from "../src/release-api.ts";
import { testApi } from "./test-api.ts";

// 部品の束（仕様 1.6 節の JSON）の決まり。下書き・公開・配信は named-documents.test.ts。

const library = JSON.stringify({
  version: 1,
  components: { card: { args: { title: "無題" }, body: { type: "text", props: { text: "${args.title}" } } } },
});

const setup = () => testApi({ now: () => Date.UTC(2026, 11, 9) }).call;

test("部品の束のスキーマに合わない本文は断る", async () => {
  const call = setup();
  for (const body of ["[]", '{"components": []}', '{"components": {}, "extra": 1}', '{"version": 0, "components": {}}']) {
    const response = await call("PUT", "/v1/admin/components/a/draft", { body, headers: { "If-None-Match": "*" } });
    assert.equal(response.status, 422, body);
  }
  const big = await checkComponentLibrary(" ".repeat(MAX_COMPONENT_LIBRARY_BYTES + 1));
  assert.equal(big.ok, false);
  const checked = await checkComponentLibrary(JSON.stringify({ version: 3, components: {} }));
  assert.equal(checked.ok && checked.version, 3);
});

test("見本の <名前>.components.json は部品の束として画面より先に公開し、リリース・書き出しも束を扱う", () => {
  const { entries, problems } = collectSamples([
    { path: "shop/shop-home.json", text: "{}" },
    { path: "shop.components.json", text: library },
    { path: "shop.app.json", text: "{}" },
  ]);
  assert.deepEqual(problems, []);
  assert.deepEqual(entries.map((e) => [e.kind, e.name]), [["components", "shop"], ["screen", "shop-home"], ["app", "shop"]]);
  assert.deepEqual(entryView("_components.shop"), { kind: "components", name: "shop" });
  const parsed = parseReleaseInput({ entries: [{ kind: "components", name: "shop", hash: "a".repeat(64) }] });
  assert.deepEqual(parsed.ok && parsed.entries, [{ name: "_components.shop", hash: "a".repeat(64) }]);
  assert.equal(exportBase("_components.shop"), "components/shop");
});
