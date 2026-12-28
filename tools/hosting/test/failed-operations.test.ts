// 操作 × 通信の失敗の表：翻訳の保存と、訳した言語の画面の公開。どの頼みがどう失敗しても、本当は済んだものを「できなかった」と言わず、
// もう一度押せば、最後に打った訳が入る。
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Json } from "../../editor/src/json.ts";
import { publishLocales } from "../../editor/src/screen-locales.ts";
import { loadLanguage, loadResources, syncAllLanguages } from "../../editor/src/translate-load.ts";
import { saveTranslations } from "../../editor/src/translate-merge.ts";
import { withTranslation, type TranslationTable } from "../../editor/src/translate.ts";
import { editorClient, FAILURES, value } from "./editor-client.ts";

const screen = (text: string): Json => ({ version: 1, body: { type: "text", props: { text } } });

/** 画面 2 枚の店。`armed` を入れると、`left` 個あとの書き込みが 1 回だけ失敗する。 */
async function shop() {
  const plan: { armed: (typeof FAILURES)[number] | null; left: number; writes: number } = { armed: null, left: 0, writes: 0 };
  const { client, send } = editorClient((base) => async (input, init) => {
    if ((init?.method ?? "GET") === "GET") return base(input, init);
    plan.writes += 1;
    if (plan.armed === null || plan.left-- > 0) return base(input, init);
    const { arrived, fail } = plan.armed;
    plan.armed = null;
    if (arrived) await base(input, init);
    return fail();
  });
  for (const name of ["about", "home"]) await value(client.saveDraft(name, screen(`こんにちは ${name}`)));
  const loaded = await loadResources(client);
  assert.ok(loaded.ok);
  const data = loaded.value;
  const language = async () => {
    const now = await loadResources(client);
    assert.ok(now.ok);
    const got = await loadLanguage(client, now.value, "en");
    assert.ok(got.ok);
    return got.value;
  };
  /** 両方の画面を `word` と訳した表。 */
  const translated = (table: TranslationTable, word: string) => data.resources.reduce((now, resource) => withTranslation(now, resource, `こんにちは ${resource.base}`, `${word} ${resource.base}`), table);
  const shown = async (name: string) => (await send(`/v1/screens/${name}?locale=en`)).text();
  return { plan, client, data, language, translated, shown };
}

for (const failure of FAILURES) {
  // 書き込みは、画面 2 枚の英語の版と、訳の表の 3 つ。
  for (const left of [0, 1, 2]) {
    test(`翻訳の保存：${left + 1} 個目が${failure.name}`, async () => {
      const { plan, client, data, language, translated } = await shop();
      const start = await language();
      const first = { ...start, table: translated(start.table, "Hello") };
      Object.assign(plan, { armed: failure, left, writes: 0 });
      const failed = await saveTranslations(client, data, first, start.table);
      assert.ok(failed.kind === "failed", failed.kind);
      assert.match(failed.message, /もう一度「保存」/);
      // つながらない間は、残りを送り続けて待たせない。
      assert.equal(plan.writes, left + 1);
      // 打ち直してから、もう一度保存する。自分の前の保存を「ほかの人の訳」とは言わない。
      const again = await saveTranslations(client, data, { ...failed.state, table: translated(failed.state.table, "Hi") }, start.table);
      assert.equal(again.kind, "saved");
      const now = await language();
      assert.deepEqual(now.table, translated(start.table, "Hi"));
      for (const name of ["about", "home"]) assert.match(JSON.stringify(now.versions.get(name)?.draft), new RegExp(`Hi ${name}`));
    });
  }

  test(`全員に出したあとの、訳した画面の公開が${failure.name}`, async () => {
    const { plan, client, data, language, translated, shown } = await shop();
    const start = await language();
    assert.equal((await saveTranslations(client, data, { ...start, table: translated(start.table, "Hello") }, start.table)).kind, "saved");
    const versions = (await value(client.listLocales())).locales.filter((entry) => entry.screen === "home");
    const before = await value(client.get("home"));
    await value(client.publish("home", before.draftHash ?? ""));
    for (const { locale, draftHash } of versions) await value(client.publishLocale("home", locale, draftHash ?? ""));
    const { draftHash } = await value(client.saveDraft("home", { version: 1, body: { type: "column", children: [{ type: "text", props: { text: "こんにちは home" } }] } }, before.draftHash ?? ""));
    await value(client.publish("home", draftHash));
    await syncAllLanguages(client);
    Object.assign(plan, { armed: failure, left: 0 });
    assert.deepEqual(await publishLocales(client, "home", draftHash), failure.arrived ? [] : ["英語（en）"]);
    assert.equal((await shown("home")).includes("column"), failure.arrived);
  });
}
