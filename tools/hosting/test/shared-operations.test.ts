// 操作 × 一緒に動く物の表：共通のコンポーネント・店の色・アプリ全体の設定・試している版と画面を、公開・取り消し・前の公開に戻す・
// 消す・アーカイブしたあと、頼んだもの以外が変わらないかと、いっしょに変わらない画面の困りごとを、操作の前に言えるか。
import assert from "node:assert/strict";
import { test } from "node:test";
import type { HostingRelease, ReleaseEntryInput } from "../../editor/src/hosting-client.ts";
import type { Json, JsonObject } from "../../editor/src/json.ts";
import { liveEffects, returnMoves, type LiveMove } from "../../editor/src/live-effects.ts";
import { editorClient, value } from "./editor-client.ts";

const text = (words: string, props: JsonObject = {}): JsonObject => ({ type: "text", props: { text: words, ...props } });
const page = (...children: Json[]): JsonObject => ({ version: 1, body: { type: "column", children } });
const uses = (name: string): JsonObject => ({ type: `@component/${name}` });
const opens = (route: string): JsonObject => ({ type: "button", props: { title: "見る" }, onTap: [{ type: "navigate", route }] });
const library = (...names: string[]): JsonObject => ({ version: 1, components: Object.fromEntries(names.map((name) => [name, { body: text(name) }])) });
const colors = (...names: string[]): JsonObject => ({ colors: Object.fromEntries(names.map((name) => [name, "#112233"])) });
const app = (...routes: string[]): JsonObject => ({ version: 1, tabs: routes.map((route) => ({ id: route, label: `${route}のタブ`, icon: "house", route })) });

type Entry = Pick<ReleaseEntryInput, "kind" | "name">;
const SHOP: Record<string, Entry> = { 束: { kind: "components", name: "shop" }, 色: { kind: "theme", name: null }, 設定: { kind: "app", name: "shop" } };

function shop() {
  const { client, send } = editorClient();
  const hashes = new Map<string, string>();
  const save = async (name: string, document: Json): Promise<string> => {
    const put = name === "束" ? client.saveComponentLibrary : name === "設定" ? client.saveApp : client.saveDraft;
    const base = hashes.get(name);
    const { draftHash } = await value(name === "色" ? client.saveTheme(document, base) : put(name in SHOP ? "shop" : name, document, base));
    hashes.set(name, draftHash);
    return draftHash;
  };
  /** 書いたものを、まとめて 1 回で公開する。 */
  const publish = async (documents: Record<string, Json>): Promise<HostingRelease> => {
    const entries: ReleaseEntryInput[] = [];
    for (const [name, document] of Object.entries(documents)) entries.push({ ...(SHOP[name] ?? { kind: "screen", name }), hash: await save(name, document) } as ReleaseEntryInput);
    return (await value(client.createRelease("", entries))).release;
  };
  /** お客さんに出ているもの全部（読めないものは無い）。 */
  const shown = async () => {
    const all: Record<string, Json> = {};
    for (const name of ["home", "sale", "spring", ...Object.keys(SHOP)]) {
      const answer = await send(name === "束" ? "/v1/components/shop" : name === "色" ? "/v1/theme" : name === "設定" ? "/v1/apps/shop" : `/v1/screens/${name}`);
      if (answer.status === 200) all[name] = (await answer.json()) as Json;
    }
    return all;
  };
  const effects = async (moves: readonly LiveMove[] | null) => {
    assert.ok(moves);
    const found = await liveEffects(client, moves, (name) => name);
    assert.ok(found);
    return found.lines;
  };
  /** 公開 [release] を戻す前に言うことと、戻した後に変わったもの。 */
  const undo = async (release: HostingRelease) => {
    const before = await shown();
    const told = await effects(await returnMoves(client, release.entries));
    await value(client.rollbackRelease(release.id));
    const after = await shown();
    const changed = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((name) => JSON.stringify(before[name]) !== JSON.stringify(after[name])).sort();
    return { told, changed };
  };
  const trying = async (name: string) => (await value(client.get(name))).rollout ?? null;
  const tryOn = async (name: string, document: Json) => value(client.setRollout(name, await save(name, document), { percent: 10, minAppVersion: null, platforms: null }));
  return { client, save, publish, shown, effects, undo, trying, tryOn, hashes };
}

test("公開の取り消し：頼んだ公開のものだけが戻り、残る画面の困りごとを先に言う", async (t) => {
  await t.test("共通のコンポーネントを足した公開（後から別の画面にも置いた）", async () => {
    const { publish, undo } = shop();
    await publish({ 束: library("card"), home: page(uses("card")) });
    const second = await publish({ 束: library("card", "banner"), home: page(uses("banner")) });
    await publish({ sale: page(uses("banner")) });
    assert.deepEqual(await undo(second), { told: ["「sale」に置いた共通のコンポーネント「バナー」の所が、空になります"], changed: ["home", "束"] });
  });
  await t.test("一緒に戻る画面だけが使うなら、何も言わない", async () => {
    const { publish, undo } = shop();
    await publish({ 束: library("card"), home: page(uses("card")) });
    const second = await publish({ 束: library("card", "banner"), home: page(uses("banner")) });
    assert.deepEqual(await undo(second), { told: [], changed: ["home", "束"] });
  });
  await t.test("色を足した公開（共通のコンポーネントの中と画面で使った）", async () => {
    const { publish, undo } = shop();
    await publish({ 色: colors("a"), home: page(text("x")) });
    const second = await publish({ 色: colors("a", "b") });
    await publish({ sale: page(text("x", { color: "@color/b" })), 束: { version: 1, components: { card: { body: text("y", { color: "@color/b" }) } } }, home: page(uses("card")) });
    assert.deepEqual(await undo(second), { told: ["「home」、「sale」で使っている店の色などが無くなり、その所の見た目が変わります"], changed: ["色"] });
  });
  await t.test("初めて出した画面（後から下のタブとほかの画面に入口を足した）", async () => {
    const { publish, undo } = shop();
    await publish({ home: page(text("x")), 設定: app("home") });
    const second = await publish({ sale: page(text("s")) });
    await publish({ 設定: app("home", "sale"), home: page(opens("sale")) });
    assert.deepEqual(await undo(second), { told: ["「home」の入口、下のタブ「saleのタブ」を押しても、「sale」が開かなくなります"], changed: ["sale"] });
  });
  await t.test("下のタブを直した公開（前のタブの画面は、もう消した）", async () => {
    const { client, publish, undo, hashes } = shop();
    await publish({ home: page(text("x")), sale: page(text("s")), 設定: app("home", "sale") });
    const second = await publish({ 設定: app("home") });
    await value(client.deleteScreen("sale", hashes.get("sale") as string));
    assert.deepEqual(await undo(second), { told: ["下のタブ「saleのタブ」を押しても、「sale」が開かなくなります"], changed: ["設定"] });
  });
});

test("画面だけを前の公開に戻す：共通のコンポーネントや色は戻さず、無くなったものを先に言う", async () => {
  const { client, publish, effects, shown, hashes } = shop();
  await publish({ 束: library("card", "old"), 色: colors("a", "old"), sale: page(text("s")), home: page(uses("old"), text("x", { color: "@color/old" }), opens("sale")) });
  const [first, last] = [hashes.get("home") as string, hashes.get("sale") as string];
  await publish({ home: page(uses("card")) });
  assert.deepEqual(await effects(await returnMoves(client, [{ kind: "screen", name: "home", hash: "", previousHash: first }])), []);
  await publish({ 束: library("card"), 色: colors("a") });
  await value(client.deleteScreen("sale", last));
  const before = await shown();
  assert.deepEqual(await effects(await returnMoves(client, [{ kind: "screen", name: "home", hash: "", previousHash: first }])), [
    "「home」に置いた共通のコンポーネント「old」の所が、空になります",
    "「home」の入口を押しても、「sale」が開かなくなります",
    "「home」で使っている店の色などが無くなり、その所の見た目が変わります",
  ]);
  await value(client.rollback("home", first));
  const after = await shown();
  assert.deepEqual([after.束, after.色], [before.束, before.色]);
});

test("一部のお客さんに試している版", async (t) => {
  await t.test("ほかの公開の取り消しでは終わらない。使う共通のコンポーネントが無くなるなら言う", async () => {
    const { publish, undo, trying, tryOn } = shop();
    await publish({ 束: library("card"), home: page(text("x")) });
    const second = await publish({ 束: library("card", "banner") });
    await tryOn("home", page(uses("banner")));
    assert.deepEqual(await undo(second), { told: ["「home」の試している版に置いた共通のコンポーネント「バナー」の所が、空になります"], changed: ["束"] });
    assert.notEqual(await trying("home"), null);
  });
  await t.test("変わらなかった画面が入った公開を取り消しても、後から始めた試す版は終わらない", async () => {
    const { client, save, publish, undo, trying, tryOn, hashes } = shop();
    await publish({ home: page(text("x")), sale: page(text("s")) });
    const saleHash = await save("sale", page(text("t")));
    const second = (await value(client.createRelease("", [{ kind: "screen", name: "home", hash: hashes.get("home") as string }, { kind: "screen", name: "sale", hash: saleHash }]))).release;
    await tryOn("home", page(text("y")));
    assert.deepEqual(await undo(second), { told: [], changed: ["sale"] });
    assert.notEqual(await trying("home"), null);
  });
  await t.test("その画面を戻す・公開する・消すと終わり、作り直した画面には続かない", async () => {
    for (const end of ["戻す", "公開", "消す"]) {
      const { client, publish, undo, trying, tryOn, save, hashes } = shop();
      await publish({ home: page(text("x")) });
      const second = await publish({ home: page(text("y")) });
      await tryOn("home", page(text("z")));
      if (end === "戻す") await undo(second);
      if (end === "公開") await publish({ home: page(text("w")) });
      if (end === "消す") {
        await value(client.deleteScreen("home", hashes.get("home") as string));
        hashes.delete("home");
        await save("home", page(text("new")));
      }
      assert.equal(await trying("home"), null, end);
    }
  });
});

test("公開：共通のコンポーネントや色だけを出すと困る、まだ直しを出していない画面を言う", async () => {
  const { client, publish } = shop();
  await publish({ 束: library("old", "card"), 色: colors("old"), home: page(uses("old")), sale: page(text("x", { color: "@color/old" })), spring: page(uses("card")) });
  const moves: LiveMove[] = [
    { kind: "components", name: "shop", document: library("card") },
    { kind: "theme", name: null, document: colors("new") },
  ];
  const found = await liveEffects(client, moves, (name) => name);
  assert.deepEqual(found?.screens, ["home", "sale"]);
  // 直しを一緒に出す画面は言わない。
  const together = await liveEffects(client, [...moves, { kind: "screen", name: "home", document: page(uses("card")) }], (name) => name, new Set(["home"]));
  assert.deepEqual(together?.screens, ["sale"]);
});

test("アーカイブと下書きの保存は、お客さんに出ているものを何も変えない", async () => {
  const { client, publish, save, shown, tryOn, trying } = shop();
  await publish({ 束: library("card"), 色: colors("a"), 設定: app("home", "sale"), home: page(uses("card")), sale: page(text("s")) });
  await tryOn("home", page(text("y")));
  const before = await shown();
  await value(client.saveMeta({ home: { archived: true }, sale: { archived: true } }));
  for (const [name, document] of Object.entries({ 束: library(), 色: colors("z"), 設定: app("home"), sale: page(text("t")) })) await save(name, document);
  assert.deepEqual(await shown(), before);
  assert.notEqual(await trying("home"), null);
});

test("公開中のものを 1 つでも読めなければ、困らないとは言わない", async () => {
  const { client, publish } = shop();
  const release = await publish({ 束: library("card"), home: page(uses("card")) });
  const moves = await returnMoves(client, release.entries);
  assert.ok(moves);
  const broken = { ...client, getPublished: async () => ({ ok: false, status: 500, message: "", problems: [] }) as never };
  assert.equal(await liveEffects(broken, moves, (name) => name), null);
  assert.equal(await returnMoves(broken, [{ kind: "screen", name: "home", hash: "a", previousHash: "b" }]), null);
});
