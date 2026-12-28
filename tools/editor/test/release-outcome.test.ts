import assert from "node:assert/strict";
import { test } from "node:test";
import type { HostingRelease, HostingScreenDetail } from "../src/hosting-client.ts";
import { landed, outcomeMessage, releaseMessage, returnTo, showToAll, stopTrying, tryOnSome, type ReleaseAttempt, type ScreenStep } from "../src/release-outcome.ts";

const home = { kind: "screen", name: "home", hash: "h2" } as const;
const release = (id: string, over: Partial<HostingRelease> = {}): HostingRelease => ({ id, kind: "publish", note: "", reverts: null, revertedBy: null, actor: "a", at: "2026-01-01T00:00:00Z", entries: [{ ...home, previousHash: "h1" }], ...over });
const attempt = (answer: ReleaseAttempt["answer"], over: Partial<ReleaseAttempt> = {}): ReleaseAttempt => ({ label: "公開", done: "公開しました", sent: { publish: [home] }, before: new Set(["r1"]), answer, ...over });
const offline = { ok: false, status: 0, message: "インターネットにつながりません" } as const;

test("公開の後: 済んだら、読み直せなくても、済んだことを先に言う", () => {
  assert.deepEqual(releaseMessage(attempt({ ok: true }), { ok: true, releases: [] }), { text: "✓ 公開しました", error: false, done: true });
  const stale = releaseMessage(attempt({ ok: true }), { ok: false, message: "切れた" });
  assert.deepEqual([stale.done, stale.error, stale.again], [true, false, true]);
  assert.match(stale.text, /^✓ 公開しました。ただ、/);
});

test("公開の後: 答えが届かなくても、公開の一覧に増えていれば済んだと言う", () => {
  assert.equal(releaseMessage(attempt(offline), { ok: true, releases: [release("r2"), release("r1")] }).done, true);
  // 前からあった同じ中身の公開・ほかの人の別の公開は、自分のものではない。
  for (const releases of [[], [release("r1")], [release("r2", { entries: [{ ...home, hash: "h3", previousHash: "h1" }] })], [release("r2", { entries: [{ ...home, previousHash: "h1" }, { kind: "theme", name: null, hash: "t", previousHash: null }] })]]) {
    const message = releaseMessage(attempt(offline), { ok: true, releases });
    assert.deepEqual([message.done, message.error, message.again], [undefined, true, undefined]);
    assert.match(message.text, /^公開できていません/);
  }
});

test("公開の後: 答えも一覧も届かなければ、分からないと言って読み直せるようにする", () => {
  const message = releaseMessage(attempt({ ok: false, status: 503, message: "混み合っています" }), { ok: false, message: "切れた" });
  assert.equal(message.again, true);
  assert.match(message.text, /公開できたか分かりません/);
});

test("公開の後: 断られたときは理由だけを言う（一覧に同じものがあっても、済んだとは言わない）", () => {
  const refused = { ok: false, status: 409, message: "下書きが変わりました" } as const;
  assert.deepEqual(releaseMessage(attempt(refused), { ok: true, releases: [release("r2")] }), { text: "公開できませんでした：下書きが変わりました", error: true });
  assert.deepEqual(releaseMessage(attempt(refused), { ok: false, message: "切れた" }), { text: "公開できませんでした：下書きが変わりました", error: true });
});

test("戻す操作: どの公開を戻したかで見分ける", () => {
  const sent = { reverts: "r1" };
  const before = new Set(["r1"]);
  assert.equal(landed({ sent, before }, [release("r2", { kind: "rollback", reverts: "r1" })]), true);
  assert.equal(landed({ sent, before }, [release("r2", { kind: "rollback", reverts: "r0" })]), false);
  assert.equal(landed({ sent, before }, [release("r2")]), false);
});

test("1 つの画面の操作: 答えが届かなくても、読み直した画面が頼んだ形なら済んだと言う", () => {
  const rule = { percent: 10, minAppVersion: null, platforms: ["android", "ios"] as ("ios" | "android")[] };
  const detail = (over: Partial<HostingScreenDetail>): HostingScreenDetail => ({ name: "home", draftHash: "h2", publishedHash: "h1", updatedAt: "", draft: null, history: [], ...over });
  const rollout = { hash: "h2", percent: 10, minAppVersion: null, platforms: ["ios", "android"] as ("ios" | "android")[], actor: "a", updatedAt: "" };
  const says = (step: ScreenStep, now: HostingScreenDetail) => outcomeMessage({ ...step, answer: offline }, { ok: true, landed: step.reached(now) }, "この欄");
  assert.deepEqual(says(returnTo("h1"), detail({})), { text: "✓ 戻しました", error: false, done: true });
  assert.match(says(returnTo("h0"), detail({})).text, /^戻すことができていません/);
  assert.equal(says(showToAll("h2"), detail({ publishedHash: "h2" })).done, true);
  // OS の並びは見ない。割合が違えば、まだ変わっていない。
  assert.equal(says(tryOnSome("h2", rule, true), detail({ rollout })).done, true);
  assert.equal(says(tryOnSome("h2", { ...rule, percent: 20 }, false), detail({ rollout })).error, true);
  assert.equal(says(tryOnSome("h2", rule, true), detail({ rollout: null })).error, true);
  assert.equal(says(stopTrying("h2"), detail({ rollout: null })).done, true);
  assert.equal(says(stopTrying("h2"), detail({ rollout })).error, true);
  // 済むとアプリから無くなる中身（下書きにそのまま残っていたら知らせる）。
  assert.equal(stopTrying("h2").leaves?.hash, "h2");
  assert.equal(returnTo("h0", "h1").leaves?.hash, "h1");
  assert.equal(returnTo("h0").leaves, undefined);
  assert.equal(showToAll("h2").leaves, undefined);
});
