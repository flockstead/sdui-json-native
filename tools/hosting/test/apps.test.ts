import assert from "node:assert/strict";
import { test } from "node:test";
import { checkApp, MAX_APP_BYTES } from "../src/document.ts";
import { testApi } from "./test-api.ts";

// アプリの骨格（仕様 18 節の JSON）の決まり。下書き・公開・配信は named-documents.test.ts。

const app = JSON.stringify({ version: 1, initialTab: "home", tabs: [{ id: "home", label: "ホーム", icon: "house", route: "kotonoha-home" }, { id: "inbox", label: "通知", icon: "bell", route: "kotonoha-inbox", badge: "${env.unread}" }] });

const setup = () => testApi({ now: () => Date.UTC(2026, 10, 23) }).call;

test("アプリの骨格のスキーマに合わない本文・名前は断る", async () => {
  const call = setup();
  const tab = { id: "a", label: "A", route: "a" };
  for (const body of [
    "{}",
    '{"tabs": []}',
    JSON.stringify({ tabs: Array.from({ length: 6 }, (_, i) => ({ ...tab, id: `t${i}` })) }),
    JSON.stringify({ tabs: [{ ...tab, icon: "${x}" }] }),
    JSON.stringify({ tabs: [{ ...tab, badge: [1] }] }),
    JSON.stringify({ tabs: [tab], theme: {} }),
    "[]",
    "null",
  ]) {
    assert.equal((await call("PUT", "/v1/admin/apps/a/draft", { body })).status, 422, body);
  }
  assert.equal((await call("PUT", "/v1/admin/apps/a/draft", { body: JSON.stringify({ tabs: Array.from({ length: 5 }, (_, i) => ({ ...tab, id: `t${i}` })) }) })).status, 200);
  // 画面ドキュメントは骨格としては受けない（逆も同じ）。
  assert.equal((await call("PUT", "/v1/admin/apps/b/draft", { body: '{"body": {"type": "text"}}' })).status, 422);
  assert.equal((await call("PUT", "/v1/admin/screens/home/draft", { body: app })).status, 422);
  assert.equal((await call("GET", "/v1/admin/screens/_app.a")).status, 400);
});

test("アプリの骨格の大きさの上限（cap-1・cap・cap+1）", async () => {
  const fill = (bytes: number) => {
    const base = JSON.stringify({ tabs: [{ id: "a", label: "", route: "a" }] });
    return JSON.stringify({ tabs: [{ id: "a", label: "x".repeat(bytes - base.length), route: "a" }] });
  };
  assert.equal(new TextEncoder().encode(fill(MAX_APP_BYTES)).byteLength, MAX_APP_BYTES);
  assert.equal((await checkApp(fill(MAX_APP_BYTES - 1))).ok, true);
  assert.equal((await checkApp(fill(MAX_APP_BYTES))).ok, true);
  const over = await checkApp(fill(MAX_APP_BYTES + 1));
  assert.equal(over.ok ? 0 : over.status, 413);
});
