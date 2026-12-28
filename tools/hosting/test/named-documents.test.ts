import assert from "node:assert/strict";
import { test } from "node:test";
import { testApi } from "./test-api.ts";

// アプリの骨格・部品の束・名前付きのテーマは、画面と同じ仕組みで下書き・公開・配信する（札は画面の一覧・manifest の画面には出ない）。
// 種類ごとの決まり（スキーマ・大きさ・見本からの公開）は apps.test.ts・components.test.ts・themes.test.ts。

const KINDS = {
  apps: { version: 1, initialTab: "home", tabs: [{ id: "home", label: "ホーム", icon: "house", route: "kotonoha-home" }, { id: "inbox", label: "通知", icon: "bell", route: "kotonoha-inbox", badge: "${env.unread}" }] },
  components: { version: 1, components: { card: { args: { title: "無題" }, body: { type: "text", props: { text: "${args.title}" } } } } },
  themes: { colors: { shopBg: { light: "#FBF8F3", dark: "#1C1A17" } } },
};
const PLACES = ["screens", ...Object.keys(KINDS)];

for (const [kind, document] of Object.entries(KINDS)) {
  const body = JSON.stringify(document);
  const setup = () => {
    const { call } = testApi({ now: () => Date.UTC(2026, 11, 9) });
    const status = async (...args: Parameters<typeof call>) => (await call(...args)).status;
    const json = async (...args: Parameters<typeof call>) => (await call(...args)).json();
    return { call, status, json };
  };
  const anyone = { user: null };

  test(`${kind}: 下書き → 公開 → 配信。manifest の ${kind} に載り、ほかの種類の一覧には出ない`, async () => {
    const { call, status, json } = setup();
    assert.equal(await status("GET", `/v1/admin/${kind}/shop`), 404);
    assert.equal(await status("GET", `/v1/${kind}/shop`, anyone), 404);
    assert.deepEqual(await json("GET", `/v1/admin/${kind}`), { [kind]: [] });

    const saved = await call("PUT", `/v1/admin/${kind}/shop/draft`, { body });
    assert.equal(saved.status, 200, await saved.clone().text());
    const { draftHash } = (await saved.json()) as { draftHash: string };
    const detail = (await json("GET", `/v1/admin/${kind}/shop`)) as { draft: unknown; publishedHash: string | null };
    assert.deepEqual([detail.draft, detail.publishedHash], [document, null]);
    assert.equal(await status("GET", `/v1/${kind}/shop`, anyone), 404);
    assert.deepEqual(await json("GET", "/v1/manifest", anyone), { screens: {} });

    assert.equal(await status("POST", `/v1/admin/${kind}/shop/publish`, { body: JSON.stringify({ hash: draftHash }) }), 200);
    const delivered = await call("GET", `/v1/${kind}/shop`, anyone);
    assert.equal(delivered.status, 200);
    assert.deepEqual(await delivered.json(), document);
    assert.equal(delivered.headers.get("Access-Control-Allow-Origin"), "*");
    // 段階的な公開は画面だけ（どちらを返したかの見出しは付けない）。
    assert.equal(delivered.headers.get("X-Sdui-Variant"), null);
    assert.deepEqual(await json("GET", "/v1/manifest", anyone), { screens: {}, [kind]: { shop: { hash: draftHash, version: 1 } } });
    const list = (await json("GET", `/v1/admin/${kind}`)) as Record<string, Array<{ name: string; publishedHash: string }>>;
    assert.deepEqual(list[kind]?.map((d) => [d.name, d.publishedHash]), [["shop", draftHash]]);
    // 別の名前とは分かれ、同じ名前のほかの種類とはぶつからない。
    assert.equal(await status("GET", `/v1/${kind}/other`, anyone), 404);
    for (const other of PLACES.filter((p) => p !== kind)) {
      assert.deepEqual(await json("GET", `/v1/admin/${other}`), { [other]: [] });
      assert.equal(await status("GET", `/v1/${other}/shop`, anyone), 404);
    }
  });

  test(`${kind}: ?channel=draft にプレビュー用トークンが要り、消すと配信と manifest から消える`, async () => {
    const { status, json } = setup();
    const { draftHash } = (await json("PUT", `/v1/admin/${kind}/a/draft`, { body })) as { draftHash: string };
    const hash = JSON.stringify({ hash: draftHash });
    await status("POST", `/v1/admin/${kind}/a/publish`, { body: hash });
    assert.equal(await status("GET", `/v1/${kind}/a?channel=draft`, anyone), 401);
    const { token } = (await json("POST", "/v1/admin/preview-tokens", { body: "{}" })) as { token: string };
    assert.equal(await status("GET", `/v1/${kind}/a?channel=draft`, { ...anyone, headers: { Authorization: `Bearer ${token}` } }), 200);
    assert.equal(await status("DELETE", `/v1/admin/${kind}/a`, { body: hash }), 200);
    assert.equal(await status("GET", `/v1/${kind}/a`, anyone), 404);
    assert.deepEqual(await json("GET", "/v1/manifest", anyone), { screens: {} });
  });

  test(`${kind}: ログインしていない保存と、使えない名前は断る`, async () => {
    const { status } = setup();
    assert.equal(await status("PUT", `/v1/admin/${kind}/a/draft`, { body, ...anyone }), 401);
    assert.equal(await status("GET", `/v1/admin/${kind}/_x`), 400);
    assert.equal(await status("PUT", `/v1/admin/${kind}/_x/draft`, { body }), 400);
    assert.equal(await status("GET", `/v1/${kind}/_x`, anyone), 404);
    assert.equal(await status("GET", `/v1/${kind}/a/b`, anyone), 404);
  });
}
