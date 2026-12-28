import assert from "node:assert/strict";
import { test } from "node:test";
import { documentHash, type HostingClient } from "../src/hosting-client.ts";
import type { Json } from "../src/json.ts";
import { loadLanguage, loadResources, syncAllLanguages } from "../src/translate-load.ts";
import { mergeTables, saveTranslations } from "../src/translate-merge.ts";
import { withTranslation, type TranslationTable } from "../src/translate.ts";

const table = (records: Record<string, string>, base = "home"): TranslationTable => ({ version: 1, entries: Object.keys(records).length === 0 ? {} : { [base]: Object.fromEntries(Object.entries(records).map(([pointer, text]) => [pointer, { source: `元 ${pointer.replace(/\d$/, "")}`, text }])) } });

test("訳を合わせる: 別々の文なら両方を残し、消した訳は消えたまま", () => {
  const base = table({ a: "A", b: "B" });
  assert.deepEqual(mergeTables(base, table({ a: "A!", b: "B" }), table({ a: "A", b: "B", c: "C" })), { table: table({ a: "A!", b: "B", c: "C" }), clashes: [] });
  assert.deepEqual(mergeTables(base, table({ b: "B" }), table({ a: "A", b: "B!" })), { table: table({ b: "B!" }), clashes: [] });
  assert.deepEqual(mergeTables(base, table({}), table({ a: "A", b: "B" })), { table: table({}), clashes: [] });
  // 同じ訳にしていたら、聞かない。
  assert.deepEqual(mergeTables(table({}), table({ a: "A" }), table({ a: "A" })), { table: table({ a: "A" }), clashes: [] });
});

test("訳を合わせる: 同じ文を違う訳にしていたら、自分の訳を残して 1 回だけ聞く", () => {
  const merged = mergeTables(table({}), table({ "あ1": "mine", "あ2": "mine" }), table({ "あ1": "theirs", "あ2": "theirs", z: "Z" }));
  assert.deepEqual(merged.table, table({ "あ1": "mine", "あ2": "mine", z: "Z" }));
  assert.deepEqual(merged.clashes, [{ base: "home", source: "元 あ", mine: "mine", theirs: "theirs" }]);
  // 片方が消し、片方が直した。
  assert.deepEqual(mergeTables(table({ a: "A" }), table({}), table({ a: "A!" })).clashes, [{ base: "home", source: "元 a", mine: "", theirs: "A!" }]);
});

/** 画面 1 つと、その英語の版・訳の表だけを持つ配信。 */
function server() {
  const home: Json = { version: 1, body: { type: "column", children: [{ type: "text", props: { text: "こんにちは" } }, { type: "text", props: { text: "さようなら" } }] } };
  const docs = new Map<string, Json>([["home", home]]);
  let down = false;
  const lost = { ok: false, status: 0, message: "切れた", problems: [] } as const;
  const get = async (key: string) => (down ? lost : docs.has(key) ? { ok: true, value: { draft: docs.get(key), draftHash: await documentHash(docs.get(key) as Json) } } : { ok: false, status: 404, message: "無い", problems: [] });
  const put = async (key: string, document: Json, hash?: string) => {
    const now = docs.has(key) ? await documentHash(docs.get(key) as Json) : undefined;
    if (now !== hash) return { ok: false, status: 412, message: "重なった", problems: [] };
    docs.set(key, structuredClone(document));
    return { ok: true, value: { draftHash: await documentHash(document) } };
  };
  const list = async (key: string, entries: () => Promise<Json>) => (down ? lost : { ok: true, value: { [key]: await entries() } });
  const client = {
    list: () => list("screens", async () => [{ name: "home", draftHash: "h" }]),
    listApps: () => list("apps", async () => []),
    listComponentLibraries: () => list("components", async () => []),
    listLocales: () => list("locales", async () => (docs.has("home@en") ? [{ name: "home@en", screen: "home", locale: "en", draftHash: "h" }] : [])),
    listTranslations: () => list("translations", async () => (docs.has("en") ? [{ name: "en" }] : [])),
    get, getApp: get, getComponentLibrary: get,
    getLocale: (screen: string, locale: string) => get(`${screen}@${locale}`),
    getTranslations: get,
    saveLocale: (screen: string, locale: string, document: Json, hash?: string) => put(`${screen}@${locale}`, document, hash),
    saveTranslations: put,
  } as unknown as HostingClient;
  const open = async () => {
    const data = await loadResources(client);
    assert.ok(data.ok);
    const state = await loadLanguage(client, data.value, "en");
    assert.ok(state.ok);
    return { data: data.value, state: state.value, pristine: state.value.table, write: (source: string, text: string) => ({ ...state.value, table: withTranslation(state.value.table, data.value.resources[0] as never, source, text) }) };
  };
  return { client, open, docs, fail: (value: boolean) => (down = value) };
}
const texts = (value: Json | undefined): string => JSON.stringify(value);

test("訳を保存する: 2 人が別々の文を訳したら、後から保存した人が両方を合わせて保存する", async () => {
  const { client, open, docs } = server();
  const [first, second] = [await open(), await open()];
  assert.equal((await saveTranslations(client, first.data, first.write("こんにちは", "Hello"), first.pristine)).kind, "saved");
  const result = await saveTranslations(client, second.data, second.write("さようなら", "Bye"), second.pristine);
  assert.equal(result.kind, "saved");
  assert.ok(result.kind === "saved" && result.data !== null);
  // 訳の表も、その言語の画面も、両方の訳を持つ。
  for (const key of ["en", "home@en"]) assert.match(texts(docs.get(key)), /Hello.*Bye/);
});

test("訳を保存する: 同じ文なら保存せずに返し、もう一度保存すると選んだほうになる", async () => {
  const { client, open, docs } = server();
  const [first, second] = [await open(), await open()];
  await saveTranslations(client, first.data, first.write("こんにちは", "Hello"), first.pristine);
  const result = await saveTranslations(client, second.data, second.write("こんにちは", "Hi"), second.pristine);
  assert.ok(result.kind === "clash");
  assert.deepEqual(result.clashes, [{ base: "home", source: "こんにちは", mine: "Hi", theirs: "Hello" }]);
  assert.match(texts(docs.get("en")), /Hello/);
  assert.equal((await saveTranslations(client, result.data, result.state, result.theirs)).kind, "saved");
  assert.match(texts(docs.get("home@en")), /Hi/);
});

test("訳を保存する: 重なった後に読み直せなければ、打った訳を持ったまま返す", async () => {
  const { client, open, fail } = server();
  const [first, second] = [await open(), await open()];
  await saveTranslations(client, first.data, first.write("こんにちは", "Hello"), first.pristine);
  fail(true);
  const typed = second.write("さようなら", "Bye");
  const result = await saveTranslations(client, second.data, typed, second.pristine);
  assert.equal(result.kind, "failed");
  assert.equal(result.state.table, typed.table);
  fail(false);
  assert.equal((await saveTranslations(client, second.data, result.state, second.pristine)).kind, "saved");
});

test("公開の窓: 元の文を直した後は、前の訳のまま出る所と、まだ訳していない文を数える", async () => {
  const { client, open, docs } = server();
  const first = await open();
  await saveTranslations(client, first.data, first.write("こんにちは", "Hello"), first.pristine);
  assert.deepEqual([...(await syncAllLanguages(client)).left], [["home@en", { untranslated: 1, stale: 0 }]]);
  docs.set("home", JSON.parse(JSON.stringify(docs.get("home")).replace("こんにちは", "こんばんは 🌙")));
  assert.deepEqual([...(await syncAllLanguages(client)).left], [["home@en", { untranslated: 1, stale: 1 }]]);
  assert.match(texts(docs.get("home@en")), /Hello/);
});

test("公開の窓: 訳した文を全部消したら、言語の版からも消え、文を戻せば訳も戻る", async () => {
  const { client, open, docs } = server();
  const first = await open();
  await saveTranslations(client, first.data, first.write("こんにちは", "Hello"), first.pristine);
  const before = docs.get("home") as Json;
  docs.set("home", { version: 1, body: { type: "column", children: [{ type: "divider" }, { type: "text", props: { text: "さようなら" } }] } });
  assert.equal((await syncAllLanguages(client)).saved, 1);
  assert.deepEqual(docs.get("home@en"), docs.get("home"));
  assert.equal((await syncAllLanguages(client)).saved, 0);
  docs.set("home", before);
  await syncAllLanguages(client);
  assert.match(texts(docs.get("home@en")), /Hello/);
});

test("訳を保存する: 訳している間に元の画面の前に文が足されても、両方の訳が元の文に付く", async () => {
  const { client, open, docs } = server();
  const first = await open();
  docs.set("home", { version: 1, body: { type: "column", children: ["お知らせ", "こんにちは", "さようなら"].map((text) => ({ type: "text", props: { text } })) } });
  const second = await open();
  assert.equal((await saveTranslations(client, second.data, second.write("こんにちは", "Hello"), second.pristine)).kind, "saved");
  assert.equal((await saveTranslations(client, first.data, first.write("さようなら", "Bye"), first.pristine)).kind, "saved");
  assert.match(texts(docs.get("home@en")), /お知らせ.*Hello.*Bye/);
});
