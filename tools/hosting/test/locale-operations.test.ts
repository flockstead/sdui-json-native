// 操作 × 言語の表：エディタの公開などの操作のあと、日本語（元の画面）と英語（訳した画面）のお客さんに、同じ公開の中身が出るか。
// エディタが使うのと同じ関数を、本物の管理 API と配信につないで通す。
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Json, JsonObject } from "../../editor/src/json.ts";
import { entryKey, initialChoice, releaseCandidates } from "../../editor/src/release.ts";
import { publishLocales } from "../../editor/src/screen-locales.ts";
import { loadLanguage, loadResources, startTranslations, syncAllLanguages, syncLanguage } from "../../editor/src/translate-load.ts";
import { withTranslation } from "../../editor/src/translate.ts";
import { editorClient, value } from "./editor-client.ts";

const NAMES = ["home", "_components.shop", "_app.shop"] as const;
type Name = (typeof NAMES)[number];
const [HOME] = NAMES;

/** `n` 回目の中身。文は訳し、版の印（訳さない所）で、日本語と英語が同じ公開かを見る。 */
const node = (n: string): JsonObject => ({ type: "column", id: n, children: [{ type: "text", props: { text: `こんにちは${n}` } }] });
const content = (name: Name, n: string): JsonObject =>
  name === "_components.shop" ? { version: 1, components: { banner: { body: node(n) } } } : name === "_app.shop" ? { version: 1, tabs: [{ id: n, label: `こんにちは${n}`, icon: "house", route: "home" }] } : { version: 1, body: node(n) };

function shop() {
  const { client, send } = editorClient();
  const target = (name: Name) => name.slice(name.indexOf(".") + 1);
  const saved = new Map<Name, string>();
  const save = async (name: Name, n: string, document: Json = content(name, n)): Promise<string> => {
    const put = name === "_components.shop" ? client.saveComponentLibrary : name === "_app.shop" ? client.saveApp : client.saveDraft;
    const { draftHash } = await value(put(target(name), document, saved.get(name)));
    saved.set(name, draftHash);
    return draftHash;
  };
  /** 版の印はそのままで、文だけを `text` のものにする。 */
  const reword = (name: Name, n: string, text: string) => save(name, n, JSON.parse(JSON.stringify(content(name, n)).replace(`こんにちは${n}`, `こんにちは${text}`)) as Json);
  /** 今の文を英語に訳す（翻訳の画面の保存）。 */
  const translate = async (name: Name, n: string, text = `Hello${n}`) => {
    const data = await loadResources(client);
    assert.ok(data.ok);
    const state = await loadLanguage(client, data.value, "en");
    assert.ok(state.ok);
    const resource = data.value.resources.find((entry) => entry.base === name);
    assert.ok(resource);
    const result = await syncLanguage(client, data.value.resources, { ...state.value, table: withTranslation(state.value.table, resource, `こんにちは${n}`, text) });
    assert.deepEqual([result.errors, result.conflict], [[], false]);
  };
  /** 公開の窓を開いて、初めに選ばれているものを公開する。 */
  const publish = async (name: Name | "translation"): Promise<string> => {
    assert.deepEqual((await syncAllLanguages(client)).errors, []);
    const [{ screens }, { apps }, { components }, { locales }] = await Promise.all([value(client.list()), value(client.listApps()), value(client.listComponentLibraries()), value(client.listLocales())]);
    const candidates = releaseCandidates(screens, null, apps, components, [], [], locales);
    const kind = name === "_components.shop" ? "components" : name === "_app.shop" ? "app" : "screen";
    const chosen = initialChoice(candidates, name === "translation" ? { kind: "translation" } : { kind, name: target(name) });
    return (await value(client.createRelease("", candidates.filter((entry) => chosen.has(entryKey(entry)))))).release.id;
  };
  /** お客さんに出ている中身（無ければ null）。 */
  const shown = async (name: Name, language: string): Promise<string | null> => {
    const path = name === "_components.shop" ? "components/shop" : name === "_app.shop" ? "apps/shop" : `screens/${name}`;
    const answer = await send(`/v1/${path}?locale=${language}`);
    if (answer.status !== 200) return null;
    const text = await answer.text();
    return [/"id":"([^"]+)"/, /(こんにちは|Hello|Hi)[^"]*/].map((pattern) => pattern.exec(text)?.[pattern.source.startsWith('"id') ? 1 : 0]).join(" ");
  };
  const both = async (name: Name = HOME) => [await shown(name, "ja"), await shown(name, "en")];
  /** 直して、（訳して）公開する。 */
  const release = async (name: Name, n: string, translated = true): Promise<string> => {
    await save(name, n);
    if (translated) await translate(name, n);
    return publish(name);
  };
  const hashOf = (name: string) => value(client.get(name)).then((detail) => detail.draftHash ?? "");
  return { client, save, reword, translate, publish, release, both, saved, hashOf };
}

const same = (n: string) => [`${n} こんにちは${n}`, `${n} Hello${n}`];
/** 訳が無いときは、英語のお客さんにも元の画面が出る。 */
const untranslated = (n: string) => [`${n} こんにちは${n}`, `${n} こんにちは${n}`];

for (const name of NAMES) {
  test(`${name}：公開の取り消しで、英語も前の公開に戻る`, async (t) => {
    await t.test("一緒に出した公開", async () => {
      const { client, release, both } = shop();
      await release(name, "a");
      const second = await release(name, "b");
      assert.deepEqual(await both(name), same("b"));
      await value(client.rollbackRelease(second));
      assert.deepEqual(await both(name), same("a"));
    });
    await t.test("英語を初めて足した公開", async () => {
      const { client, release, both } = shop();
      await release(name, "a", false);
      const second = await release(name, "b");
      await value(client.rollbackRelease(second));
      assert.deepEqual(await both(name), untranslated("a"));
    });
    await t.test("英語を後から直した公開", async () => {
      // 文だけを直した公開には、前の訳のままの英語は入らない。その後に訳を直して出した。
      const { client, release, reword, translate, publish, both } = shop();
      await release(name, "a");
      await reword(name, "a", "b");
      const second = await publish(name);
      await translate(name, "b");
      await publish("translation");
      assert.deepEqual(await both(name), ["a こんにちはb", "a Hellob"]);
      await value(client.rollbackRelease(second));
      assert.deepEqual(await both(name), same("a"));
    });
    await t.test("訳だけの公開は、訳だけが戻る", async () => {
      const { client, release, translate, publish, both } = shop();
      await release(name, "a");
      await translate(name, "a", "Hi");
      const second = await publish("translation");
      assert.deepEqual(await both(name), ["a こんにちはa", "a Hi"]);
      await value(client.rollbackRelease(second));
      assert.deepEqual(await both(name), same("a"));
    });
  });
}

test("履歴の「この公開に戻す…」で、英語もその公開の時に戻る", async (t) => {
  await t.test("どちらも出ていた公開", async () => {
    const { client, release, both, saved } = shop();
    await release(HOME, "a");
    const first = saved.get(HOME) as string;
    await release(HOME, "b");
    await release(HOME, "c");
    await value(client.rollback(HOME, first));
    assert.deepEqual(await both(), same("a"));
  });
  await t.test("英語がまだ無かった公開", async () => {
    const { client, release, both, saved } = shop();
    await release(HOME, "a", false);
    const first = saved.get(HOME) as string;
    await release(HOME, "b");
    await value(client.rollback(HOME, first));
    assert.deepEqual(await both(), untranslated("a"));
    // 直して出し直せば、英語もまた出る。もう一度戻しても同じ。
    await release(HOME, "c");
    assert.deepEqual(await both(), same("c"));
    await value(client.rollback(HOME, first));
    assert.deepEqual(await both(), untranslated("a"));
  });
  await t.test("後から英語を足した公開（足した訳も残る）", async () => {
    const { client, release, translate, publish, both, saved } = shop();
    await release(HOME, "a", false);
    const first = saved.get(HOME) as string;
    await translate(HOME, "a");
    await publish("translation");
    await release(HOME, "b");
    await value(client.rollback(HOME, first));
    assert.deepEqual(await both(), same("a"));
  });
  await t.test("英語を取り消した後の公開", async () => {
    const { client, release, both, saved } = shop();
    await release(HOME, "a", false);
    const first = saved.get(HOME) as string;
    await value(client.rollbackRelease(await release(HOME, "b")));
    await release(HOME, "c");
    await value(client.rollback(HOME, first));
    assert.deepEqual(await both(), untranslated("a"));
  });
});

test("一部のお客さんに試す", async (t) => {
  const tried = async () => {
    const made = shop();
    await made.release(HOME, "a");
    const hash = await made.save(HOME, "b");
    await made.translate(HOME, "b");
    await value(made.client.setRollout(HOME, hash, { percent: 1, minAppVersion: null, platforms: null }));
    return { ...made, hash };
  };
  await t.test("やめると、どちらも前のまま", async () => {
    const { client, both } = await tried();
    await value(client.stopRollout(HOME));
    assert.deepEqual(await both(), same("a"));
  });
  await t.test("全員に出して、取り消す", async () => {
    const { client, both, hash } = await tried();
    await value(client.publish(HOME, hash));
    assert.deepEqual(await publishLocales(client, HOME, hash), []);
    assert.deepEqual(await both(), same("b"));
    const { releases } = await value(client.releases());
    await value(client.rollbackRelease(releases.find(({ entries }) => entries.some(({ kind }) => kind === "screen"))?.id ?? ""));
    assert.deepEqual(await both(), same("a"));
  });
});

test("画面を消す", async (t) => {
  const removed = async () => {
    const made = shop();
    await made.release(HOME, "a");
    await value(made.client.deleteScreen(HOME, await made.hashOf(HOME)));
    assert.deepEqual(await made.both(), [null, null]);
    made.saved.delete(HOME);
    return made;
  };
  await t.test("元に戻して公開すると、訳も戻る", async () => {
    const { save, publish, both } = await removed();
    await save(HOME, "a");
    await publish(HOME);
    assert.deepEqual(await both(), same("a"));
  });
  await t.test("同じ名前で別の画面を作ると、前の訳は出ない", async () => {
    const { client, save, publish, both } = await removed();
    await startTranslations(client, HOME, null);
    await save(HOME, "z");
    await publish(HOME);
    assert.deepEqual(await both(), untranslated("z"));
  });
});

test("片方の言語だけを直して公開しても、もう片方は変わらない", async (t) => {
  await t.test("元の画面の直しは、まだ出していない", async () => {
    const { client, release, save, translate, publish, both } = shop();
    await release(HOME, "a");
    await release("_app.shop", "a");
    // 別の人が画面を直している間に、訳だけを直して公開する。
    await save(HOME, "b");
    await translate(HOME, "b");
    await translate("_app.shop", "a", "Hi");
    await publish("translation");
    assert.deepEqual(await both(), same("a"));
    assert.deepEqual(await both("_app.shop"), ["a こんにちはa", "a Hi"]);
    // 元の画面を出すと、直した訳も一緒に出る。
    await publish(HOME);
    assert.deepEqual(await both(), same("b"));
    assert.ok((await client.releases()).ok);
  });
  await t.test("元の画面だけを、訳を直さずに出す", async () => {
    const { release, both } = shop();
    await release(HOME, "a");
    await release(HOME, "b", false);
    assert.deepEqual(await both(), ["b こんにちはb", "b Helloa"]); // 形は同じ公開のもの。文は、訳を直すまで前の訳。
  });
});

test("期間・題を直した画面、アーカイブして戻した画面も、英語が一緒に変わる", async () => {
  const { client, release, save, publish, both } = shop();
  const live = async () => (await value(client.getPublished("screen", HOME, "1"))).published;
  await release(HOME, "a");
  const { body } = content(HOME, "a");
  const dated: Json = { version: 1, title: "冬のセール", body: { ...(body as JsonObject), visible: "${env.now >= toMillis('2027-01-01T00:00:00+09:00')}" } };
  await save(HOME, "a", dated);
  await publish(HOME);
  assert.deepEqual(await live(), dated);
  const english = await value(client.getLocale(HOME, "en"));
  assert.equal(english.publishedHash, english.draftHash);
  assert.deepEqual((english.draft as { body: JsonObject }).body.visible, (dated.body as JsonObject).visible);
  // アーカイブは、棚を片付けるだけで、どちらの言語の配信も変えない。
  await value(client.saveMeta({ [HOME]: { archived: true } }));
  assert.deepEqual(await both(), same("a"));
  await value(client.saveMeta({ [HOME]: { archived: false } }));
  assert.deepEqual(await both(), same("a"));
});

test("画面を複製すると、変えていない文の訳だけを引き継ぐ", async () => {
  const { client, save, translate, publish, release } = shop();
  const words = (...texts: string[]): Json => ({ version: 1, body: { type: "column", children: texts.map((text) => ({ type: "text", props: { text } })) } });
  const english = async () => JSON.stringify((await value(client.getLocale("copy", "en"))).draft);
  await save(HOME, "", words("こんにちはa", "こんにちは冬のセール🎄", "こんにちは返品"));
  await translate(HOME, "a");
  await translate(HOME, "冬のセール🎄", "Winter sale");
  await translate(HOME, "返品", "Returns");
  await publish(HOME);
  await startTranslations(client, "copy", HOME);
  await value(client.saveDraft("copy", words("こんにちはa", "こんにちは春のセール🎄", "こんにちは返品")));
  assert.deepEqual((await syncAllLanguages(client)).errors, []);
  // 直した文には、去年の訳を出さない（訳すまでは元の言語のまま）。場所がずれても同じ。
  assert.equal(await english(), JSON.stringify(words("Helloa", "こんにちは春のセール🎄", "Returns")));
  await value(client.saveDraft("copy", words("こんにちは春のセール🎄", "こんにちは返品", "こんにちはa"), await value(client.get("copy")).then((detail) => detail.draftHash ?? "")));
  const { left } = await syncAllLanguages(client);
  assert.equal(await english(), JSON.stringify(words("こんにちは春のセール🎄", "Returns", "Helloa")));
  assert.deepEqual(left.get("copy@en"), { untranslated: 1, stale: 0 });
  // 元の画面の訳は変わらない。
  await release(HOME, "b", false);
  assert.match(JSON.stringify((await value(client.getLocale(HOME, "en"))).draft), /Helloa/);
});
