// 操作 × アシスタントの道具の表：道具からの公開・取り消しが、公開の窓から同じことをしたときと、選ぶもの・見せる注意・断る条件・出るものまで同じか。
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Json, JsonObject } from "../../editor/src/json.ts";
import type { Fetch } from "../../editor/src/hosting-client.ts";
import { planRelease, planRollback, sendRelease, sendRollback, type PlanOptions, type ReleasePlan } from "../../editor/src/release-by-tool.ts";
import { readReleaseLists } from "../../editor/src/release-load.ts";
import { DRAFT_REMAINS, entryKey, initialChoice, TRYING_NOTE } from "../../editor/src/release.ts";
import { loadLanguage, loadResources } from "../../editor/src/translate-load.ts";
import { saveTranslations } from "../../editor/src/translate-merge.ts";
import { withTranslation } from "../../editor/src/translate.ts";
import { editorClient, FAILURES, value } from "./editor-client.ts";

const text = (words: string): JsonObject => ({ type: "text", props: { text: words } });
const page = (title: string, ...children: Json[]): JsonObject => ({ version: 1, navigation: { title }, body: { type: "column", children } });
const opens = (route: string): JsonObject => ({ type: "button", props: { title: "見る" }, onTap: [{ type: "navigate", route }] });
const uses = (name: string): JsonObject => ({ type: `@component/${name}` });
const library = (...names: string[]): JsonObject => ({ version: 1, components: Object.fromEntries(names.map((name) => [name, { body: text(name) }])) });

function shop(wrap?: (send: Fetch) => Fetch) {
  const { client, send, other } = editorClient(wrap);
  /** 画面 [name] を保存する。 */
  const save = async (name: string, document: Json, by = client) => {
    const now = await client.get(name);
    return (await value(by.saveDraft(name, document, now.ok ? (now.value.draftHash ?? undefined) : undefined))).draftHash;
  };
  const publish = async (name: string, document: Json) => value(client.publish(name, await save(name, document)));
  const plan = async (only: PlanOptions["only"] = null): Promise<ReleasePlan> => {
    const got = await planRelease(client, { only, now: new Date("2026-12-27T00:00:00Z"), timeZone: "Asia/Tokyo" });
    assert.ok(got.ok, got.ok ? "" : got.error);
    return got.value;
  };
  const release = async (made: ReleasePlan) => sendRelease(client, made, "");
  const shown = async (path: string) => {
    const answer = await send(path);
    return answer.status === 200 ? JSON.stringify(await answer.json()) : null;
  };
  return { client, other, save, publish, plan, release, shown };
}
const ids = (entries: ReadonlyArray<{ id: string }>) => entries.map(({ id }) => id).sort();
const notesOf = (plan: ReleasePlan, id: string) => plan.entries.find((entry) => entry.id === id)?.notes.join(" ") ?? assert.fail(`${id} が無い`);

test("画面を言えば、公開の窓をその画面から開いたときと同じものだけが選ばれて、出る", async () => {
  const { client, save, publish, plan, release, shown } = shop();
  await publish("home", page("ホーム", text("前")));
  await save("home", page("ホーム", text("直した")));
  await save("sale", page("冬のセール 🎄", text("途中")));
  await value(client.saveTheme({ colors: { main: "#112233" } }));
  const made = await plan(["home"]);
  const lists = await readReleaseLists(client);
  assert.ok(lists.ok);
  assert.deepEqual(ids(made.entries), [...initialChoice(lists.value.candidates, { kind: "screen", name: "home" })].sort());
  assert.deepEqual(ids(made.rest), ["screen:sale", "theme"]);
  assert.deepEqual(made.entries.map(({ what }) => what), ["画面「ホーム」"]);
  assert.deepEqual(await release(made), { ok: true, notes: [] });
  assert.match((await shown("/v1/screens/home")) ?? "", /直した/);
  assert.equal(await shown("/v1/screens/sale"), null);
  // 印でも選べる。無いもの・変更の無いものは、黙って抜かずに断る。
  assert.deepEqual(ids((await plan(["screen:sale", "theme"])).entries), ["screen:sale", "theme"]);
  for (const only of [["home"], ["sale", "nowhere"], ["app:main"], [""]]) {
    const got = await planRelease(client, { only, now: new Date() });
    assert.ok(!got.ok, only.join());
    assert.match(got.error, /出していない変更が無い/);
  }
});

test("何も言わなければ、アーカイブした画面のほかの全部。残したものは rest で言う", async () => {
  const { client, save, plan } = shop();
  await save("home", page("ホーム"));
  await save("old", page("去年"));
  await value(client.saveMeta({ old: { archived: true } }));
  const made = await plan();
  assert.deepEqual([ids(made.entries), ids(made.rest)], [["screen:home"], ["screen:old"]]);
  assert.match(made.rest[0]?.notes.join() ?? "", /アーカイブ/);
  assert.deepEqual(ids((await plan(["old"])).entries), ["screen:old"]);
});

test("一部に試している画面・ほかの人が直した画面を、そう言う。出すと全員に出て、試すのは終わる", async () => {
  const { client, other, save, publish, plan, release } = shop();
  await publish("home", page("ホーム", text("前")));
  await value(client.setRollout("home", await save("home", page("ホーム", text("試す"))), { percent: 10, minAppVersion: null, platforms: null }));
  await publish("sale", page("セール", text("前")));
  await save("sale", page("セール", text("途中")), other);
  const made = await plan();
  assert.ok(notesOf(made, "screen:home").includes(TRYING_NOTE));
  assert.doesNotMatch(notesOf(made, "screen:home"), /直しも一緒に/);
  assert.match(notesOf(made, "screen:sale"), /aoi@example\.com の直しも一緒に出ます/);
  assert.deepEqual(await release(made), { ok: true, notes: [] });
  assert.equal((await value(client.get("home"))).rollout ?? null, null);
});

test("見せた後に下書きが変わっていたら、何も出さない", async () => {
  const { client, other, save, plan, release, shown } = shop();
  await save("home", page("ホーム", text("見せた")));
  await save("sale", page("セール"));
  const made = await plan();
  await save("home", page("ホーム", text("後から")), other);
  assert.notEqual((await plan()).mark, made.mark);
  const got = await release(made);
  assert.ok(!got.ok && !got.unsure);
  assert.match(got.message, /ほかの人.*まだ何も公開していません/);
  assert.deepEqual([await shown("/v1/screens/home"), await shown("/v1/screens/sale")], [null, null]);
  assert.equal((await value(client.releases())).releases.length, 0);
});

test("まだ出していない共通のコンポーネントを使う画面だけは出せない。一緒に選べば出せる。直しただけなら知らせる", async () => {
  const { client, save, plan, release } = shop();
  const { draftHash } = await value(client.saveComponentLibrary("store", library("帯")));
  await save("home", page("ホーム", uses("帯")));
  assert.match((await plan(["home"])).blocked.join(), /「帯」は店の共通のコンポーネントですが、まだアプリに出していません/);
  const both = await plan(["home", "components:store"]);
  assert.deepEqual(both.blocked, []);
  assert.equal((await release(both)).ok, true);
  await value(client.saveComponentLibrary("store", { version: 1, components: { 帯: { body: text("新しい帯") } } }, draftHash));
  await save("home", page("ホーム", text("足した"), uses("帯")));
  const left = await plan(["home"]);
  assert.deepEqual(left.blocked, []);
  assert.match(left.notes.join(), /まだ出していない変更があります/);
});

test("出ているほかの画面が困ること・押しても開かない入口を言う", async () => {
  const { client, save, publish, plan } = shop();
  const { draftHash } = await value(client.saveComponentLibrary("store", library("帯", "棚")));
  await value(client.publishComponentLibrary("store", draftHash));
  await publish("sale", page("セール", uses("棚")));
  await value(client.saveComponentLibrary("store", library("帯"), draftHash));
  await save("home", page("ホーム", opens("new")));
  await save("new", page("新しい特集"));
  assert.match((await plan(["components:store"])).notes.join(), /ほかの画面が困ります。「セール」に置いた共通のコンポーネント「棚」の所が、空になります/);
  assert.match((await plan(["home"])).notes.join(), /画面「新しい特集」は、まだ公開していません/);
  assert.deepEqual((await plan(["home", "new"])).notes, []);
});

test("画面のテストが失敗していれば、公開の窓と同じに止める", async () => {
  const { client, save, plan } = shop();
  await save("home", page("ホーム", text("こんにちは")));
  await value(client.saveScreenTests("home", { screen: "home", tests: [{ name: "無い数", steps: [{ expect: { state: { qty: 2 } } }] }] }));
  assert.match((await plan(["home"])).blocked.join(), /ホーム：1 件中 1 件失敗: 無い数/);
});

test("公開の前の検査は、選んだものに関わる知らせだけを見る", async () => {
  const { save, publish, plan } = shop();
  await publish("live", page("出ている"));
  await save("home", page("ホーム"));
  await save("draft", page("途中"));
  const issue = (screen: string | null, app?: string) => ({ screen, path: "", kind: "schema", message: "直す所", ...(app === undefined ? {} : { app }) });
  const issues = [issue("home"), issue("draft"), issue("live"), issue(null, "main")];
  assert.deepEqual((await plan(["home"])).concerned(issues), [issue("home")]);
});

test("英語の版も一緒に出る。元の文を直して訳していなければ、そう言う", async () => {
  const { client, save, plan, release, shown } = shop();
  await save("home", page("ホーム", text("こんにちは")));
  const data = await loadResources(client);
  assert.ok(data.ok);
  const start = await loadLanguage(client, data.value, "en");
  assert.ok(start.ok);
  const table = data.value.resources.reduce((now, resource) => withTranslation(now, resource, "こんにちは", "Hello"), start.value.table);
  assert.equal((await saveTranslations(client, data.value, { ...start.value, table }, start.value.table)).kind, "saved");
  const made = await plan(["home"]);
  assert.deepEqual(ids(made.entries), ["locale:home@en", "screen:home"]);
  assert.equal((await release(made)).ok, true);
  assert.match((await shown("/v1/screens/home?locale=en")) ?? "", /Hello/);
  await save("home", page("ホーム", text("こんばんは")));
  assert.match((await plan(["home"])).entries.flatMap(({ notes }) => notes).join(), /英語（en）：|元の文/);
});

test("取り消し：直前の公開と、何が起きるかを言って戻す。下書きが残ることも言う", async () => {
  const { client, save, publish, plan, release, shown } = shop();
  const none = await planRollback(client);
  assert.deepEqual(none, { ok: true, value: null });
  await publish("home", page("ホーム", text("前")));
  await save("home", page("ホーム", text("後")));
  await save("sale", page("セール"));
  assert.equal((await release(await plan())).ok, true);
  const made = await planRollback(client);
  assert.ok(made.ok && made.value !== null);
  assert.equal(made.value.by, "自分");
  assert.equal(made.value.blocked, null);
  assert.match(made.value.notes.join(), /画面「セール」は、アプリから消えます/);
  assert.deepEqual(await sendRollback(client, made.value, ""), { ok: true, notes: [DRAFT_REMAINS.slice(1)] });
  assert.match((await shown("/v1/screens/home")) ?? "", /前/);
  assert.equal(await shown("/v1/screens/sale"), null);
});

test("取り消し：その後に画面だけを前の公開に戻していたら、頼む前に断る", async () => {
  const { client, publish } = shop();
  const { publishedHash } = await publish("home", page("ホーム", text("前")));
  await publish("home", page("ホーム", text("後")));
  await value(client.rollback("home", publishedHash));
  const made = await planRollback(client);
  assert.ok(made.ok && made.value !== null);
  const sent = await client.rollbackRelease(made.value.release.id);
  assert.equal(made.value.blocked !== null, !sent.ok);
});

for (const failure of FAILURES) {
  test(`公開・取り消しの頼みが${failure.name}`, async () => {
    let armed = false;
    const { client, save, plan, release } = shop((base) => async (input, init) => {
      if (!armed || !input.startsWith("/v1/admin/releases") || init?.method !== "POST") return base(input, init);
      armed = false;
      if (failure.arrived) await base(input, init);
      return failure.fail();
    });
    await save("home", page("ホーム"));
    const made = await plan();
    armed = true;
    const got = await release(made);
    assert.equal(got.ok, failure.arrived);
    if (!got.ok) assert.equal(got.unsure, failure.name !== "ログイン切れ");
    if (!failure.arrived) assert.equal((await release(made)).ok, true);
    const back = await planRollback(client);
    assert.ok(back.ok && back.value !== null);
    armed = true;
    assert.equal((await sendRollback(client, back.value, "")).ok, failure.arrived);
    assert.equal((await value(client.get("home"))).publishedHash === null, failure.arrived);
    assert.equal(entryKey(made.chosen[0] ?? assert.fail()), "screen:home");
  });
}
