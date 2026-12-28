import assert from "node:assert/strict";
import { test } from "node:test";
import type { HostingEvent } from "../src/hosting-client.ts";
import type { Json } from "../src/json.ts";
import { actorName, draftAuthors, isPerson, lostText, otherAuthors, othersText, ownNewTargets } from "../src/release-authors.ts";

const [ME, AOI] = ["me@example.com", "aoi@example.com"];
const event = (kind: HostingEvent["kind"], actor: string, hash: string, at = hash): HostingEvent => ({ kind, actor, hash, at });
const actors = (history: HostingEvent[], published: string | null = null) => draftAuthors(history, published).map(({ actor }) => actor);

test("今公開中のものより後に直した人だけを、最後に直した順で 1 回ずつ", () => {
  const history = [event("draft", ME, "5"), event("draft", AOI, "4"), event("draft", ME, "3"), event("publish", ME, "2"), event("draft", "old@example.com", "2")];
  assert.deepEqual(draftAuthors(history, "2"), [{ actor: ME, at: "5" }, { actor: AOI, at: "4" }]);
  const back = [event("rollback", ME, "1"), event("publish", ME, "3"), event("draft", AOI, "3"), event("publish", ME, "1"), event("draft", ME, "1"), event("draft", "old@example.com", "0")];
  assert.deepEqual(actors(back, "1"), [AOI], "戻した後も、下書きには直しが残る");
  assert.deepEqual(actors([event("publish", ME, "2"), event("draft", AOI, "3"), event("draft", ME, "2"), event("draft", "old@example.com", "1")], "2"), [AOI], "一部への公開を、後の直しの後で広げた");
  assert.deepEqual(actors([event("draft", ME, "9"), event("publish", ME, "2"), event("draft", "old@example.com", "1")], "2"), [ME], "公開した保存の行が履歴に無い");
  const part = [{ ...event("publish", ME, "p"), partial: true }, event("draft", ME, "5"), event("draft", AOI, "4"), event("publish", ME, "3"), event("draft", "old@example.com", "3")];
  assert.deepEqual(actors(part, "p"), [ME, AOI], "直した所だけを先に出した後も、ほかの人の書きかけは残っている");
  assert.deepEqual(actors([event("draft", ME, "6"), event("draft", ME, "2"), ...history], "2"), [ME], "公開中の中身に戻した後の直しだけ");
  assert.deepEqual(actors([]), []);
});

test("ほかの人の直しは、人を見分けられるときだけ言う", () => {
  const history = [event("draft", "staff:2", "3"), event("draft", "shop.example.com", "2"), event("draft", ME, "1")];
  assert.deepEqual(otherAuthors(history, null, ME).map(({ actor }) => actor), ["staff:2"], "店の名前では、誰かが分からない");
  assert.deepEqual(otherAuthors(history, null, "staff:2").map(({ actor }) => actor), [ME]);
  for (const me of [null, "", "shop.example.com", "staff:"]) assert.deepEqual(otherAuthors(history, null, me), []);
  assert.equal(isPerson("staff:"), false);
  assert.deepEqual([actorName("staff:2", "staff:2"), actorName("staff:3", "staff:2"), actorName("staff:3", null), actorName(AOI, ME), actorName("shop.example.com", ME)], ["自分", "ほかのスタッフ", "スタッフ", AOI, "shop.example.com"]);
});

test("一緒に出ることを言う文。同じ呼び名は 1 回、3 人からは数で", () => {
  const people = (...names: string[]) => names.map((actor) => ({ actor, at: "t" }));
  assert.equal(othersText(people(AOI), ME, false, () => "今日 4:45"), "aoi@example.com の直しも一緒に出ます（最後は 今日 4:45）。「変わった所を見る」で、出してよいか確かめてください。");
  assert.equal(othersText(people("staff:2", "staff:3"), "staff:1", true, () => null), "ほかのスタッフの直しも一緒に出ます。作っている途中でないか、確かめてください。");
  assert.equal(lostText(people(AOI), ME), "aoi@example.com の直しも消えます。");
  assert.equal(lostText([], ME), null);
  assert.match(othersText(people("a@x", "b@x", "c@x"), ME, false, () => null), /^a@x、b@x ほか 1 人の直し/);
});

const to = (...routes: string[]): Json => ({ version: 1, body: { type: "column", children: routes.map((route) => ({ type: "text", props: { text: route }, onTap: [{ type: "navigate", route }] })) } });

test("一緒に選ぶのは、自分だけが作っている新しい画面。その先の新しい画面もたどる", { timeout: 5000 }, async () => {
  const mine = [event("draft", ME, "1")];
  const drafts: Record<string, { draft: Json | null; history: HostingEvent[] } | null> = {
    home: { draft: to("sale", "aoi", "both", "item", "broken"), history: [event("draft", AOI, "9")] },
    sale: { draft: to("coupon", "home"), history: mine },
    coupon: { draft: to("sale"), history: mine },
    aoi: { draft: to("behind"), history: [event("draft", AOI, "1")] },
    both: { draft: to(), history: [event("draft", ME, "2"), event("draft", AOI, "1")] },
    behind: { draft: to(), history: mine },
    item: { draft: to(), history: mine },
    broken: null,
  };
  const read = async (name: string) => drafts[name] ?? null;
  const fresh = new Set(["sale", "coupon", "aoi", "both", "behind", "broken"]);
  assert.deepEqual((await ownNewTargets("home", fresh, read, null, ME)).sort(), ["coupon", "sale"]);
  assert.deepEqual(await ownNewTargets("sale", fresh, read, null, ME), ["coupon"], "開いた画面は入れない");
  assert.deepEqual(await ownNewTargets("home", fresh, read, null, "shop.example.com"), [], "皆で同じ印");
  assert.deepEqual(await ownNewTargets("home", new Set(), read, null, ME), []);
  assert.deepEqual(await ownNewTargets("gone", fresh, read, null, ME), []);
});
