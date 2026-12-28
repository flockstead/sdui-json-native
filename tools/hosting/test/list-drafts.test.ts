// 画面の一覧に下書きの中身を付けて返す（エディタが開くとき、画面の数だけ往復させない）。

import assert from "node:assert/strict";
import { test } from "node:test";
import { createApi } from "../src/api.ts";
import { Store } from "../src/store.ts";
import { createTestDatabase } from "./sqlite-d1.ts";

const document = (text: string) => JSON.stringify({ body: { type: "text", props: { text } } });

async function setup(texts: Record<string, string>) {
  const db = createTestDatabase();
  const store = new Store(db);
  const api = createApi({ store, authenticate: async () => ({ ok: true, email: "me@example.com" }), now: Date.now, randomBytes: (length) => new Uint8Array(length) });
  const call = async (method: string, path: string, body?: string) => {
    const response = await api(new Request(`https://hosting.example${path}`, { method, headers: { "Content-Type": "application/json" }, body }));
    assert.equal(response.status, 200, await response.clone().text());
    return (await response.json()) as { screens: Array<Record<string, unknown>>; draftHash: string; draft: unknown };
  };
  for (const [name, text] of Object.entries(texts)) await call("PUT", `/v1/admin/screens/${name}/draft`, document(text));
  return { db, store, call };
}

test("?drafts=1 の一覧は、1 つずつ読んだときと同じ下書きを持つ。付けなければ札だけ", async () => {
  const { call } = await setup({ cart: "🛒 か\u3099", home: "ホーム" });
  const { screens } = await call("GET", "/v1/admin/screens?drafts=1");
  assert.deepEqual(screens.map((screen) => screen.name), ["cart", "home"]);
  for (const screen of screens) {
    const one = await call("GET", `/v1/admin/screens/${screen.name}`);
    assert.deepEqual([screen.draft, screen.draftHash], [one.draft, one.draftHash]);
  }
  assert.ok((await call("GET", "/v1/admin/screens")).screens.every((screen) => !("draft" in screen)));
});

test("合計が上限ちょうどの画面までは付け、超えた画面には付けない（一覧からは落とさない）", async () => {
  const { store } = await setup({ a: "あ", b: "い", c: "う" });
  const size = new TextEncoder().encode(document("あ")).byteLength;
  const carried = async (max: number) => (await store.listDrafts(max)).map((screen) => `${screen.name}${screen.draft === undefined ? "-" : "+"}`).join(" ");
  assert.equal(await carried(size * 2 - 1), "a+ b- c-");
  assert.equal(await carried(size * 2), "a+ b+ c-");
  assert.equal(await carried(size * 2 + 1), "a+ b+ c-");
  assert.equal(await carried(0), "a- b- c-");
  assert.deepEqual(await new Store(createTestDatabase()).listDrafts(10), []);
});

test("中身が壊れた画面があっても、一覧とほかの画面は返す", async () => {
  const { db, call } = await setup({ a: "一", b: "二" });
  await db.prepare("UPDATE blobs SET body = '{' WHERE hash = (SELECT draft_hash FROM screens WHERE name = 'a')").bind().run();
  const { screens } = await call("GET", "/v1/admin/screens?drafts=1");
  assert.deepEqual(screens.map((screen) => "draft" in screen), [false, true]);
});
