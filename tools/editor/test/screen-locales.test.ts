import assert from "node:assert/strict";
import { test } from "node:test";
import { publishLocales } from "../src/screen-locales.ts";

test("全員に出した画面の公開中の言語の版を、同じ中身から作り直して公開する。下書きをその後に直していたら出さない", async () => {
  const words = (text: string) => ({ version: 1, body: { type: "column", children: [{ type: "text", props: { text } }] } });
  const table = { version: 1, entries: { home: { "/body/children/0/props/text": { source: "新しい", text: "New" } } } };
  const saved: string[] = [];
  let version = "old";
  const missing = { ok: false, status: 404, message: "無い" };
  const client = (draftHash: string) =>
    ({
      list: async () => ({ ok: true, value: { screens: [{ name: "home", draftHash }] } }),
      listApps: async () => ({ ok: true, value: { apps: [] } }),
      listComponentLibraries: async () => ({ ok: true, value: { components: [] } }),
      listTranslations: async () => ({ ok: true, value: { translations: [{ name: "en" }] } }),
      listLocales: async () => ({ ok: true, value: { locales: [{ screen: "home", locale: "en", draftHash: version, publishedHash: "old" }] } }),
      get: async (name: string) => (name === "home" ? { ok: true, value: { draft: words("新しい"), draftHash } } : missing),
      getLocale: async () => ({ ok: true, value: { draft: words("Old"), draftHash: version } }),
      getTranslations: async () => ({ ok: true, value: { draft: table, draftHash: "t" } }),
      saveTranslations: async () => ({ ok: true, value: { draftHash: "t" } }),
      saveLocale: async (_: string, __: string, document: unknown) => (saved.push(JSON.stringify(document)), (version = "new"), { ok: true, value: { draftHash: "new" } }),
      publishLocale: async (screen: string, locale: string, hash: string) => (saved.push(`${screen}@${locale} ${hash}`), { ok: true }),
    }) as never;
  assert.deepEqual(await publishLocales(client("edited"), "home", "tried"), ["英語（en）"]);
  assert.deepEqual(saved, []);
  assert.deepEqual(await publishLocales(client("tried"), "home", "tried"), []);
  assert.deepEqual(saved, [JSON.stringify(words("New")), "home@en new"]);
});
