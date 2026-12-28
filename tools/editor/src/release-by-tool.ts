// 埋め込み先のアシスタントの道具から公開する・戻すときの判定。選び方・知らせ・断る条件は、公開の窓（ReleaseDialog.tsx）と同じ関数で決める。
// React に触れない。運営の人に見せて、よいと言われてから送るのは、呼ぶ側の役目（mark が同じものだけを送る）。

import { componentLabel, distinctScreenLabel } from "./component-labels.ts";
import type { HostingClient, HostingRelease, HostingResult, ReleaseEntryInput, ReleaseKind } from "./hosting-client.ts";
import type { Json } from "./json.ts";
import { isSharedKind, liveEffects, returnMoves, type LiveEffects } from "./live-effects.ts";
import { localeLabel } from "./locale-texts.ts";
import { archivedScreenNames } from "./organize.ts";
import { actorName, otherAuthors, othersText } from "./release-authors.ts";
import { chosenMoves, readCheckInput, readReleaseLists, readTestDrafts, startDraftReads, type ReleaseLists } from "./release-load.ts";
import { landed, outcomeMessage } from "./release-outcome.ts";
import { sentEntry } from "./release-part.ts";
import { hasFailures, outcomeText, runReleaseTests, testedScreens } from "./release-tests.ts";
import { deadTabText, unpublishedEntrances, unpublishedTargets, waitingRoutes } from "./release-unpublished.ts";
import {
  changedText, conflictText, DRAFT_REMAINS, draftsToReturn, entryKey, entryLabel, initialChoice, issuesForChosen, leftOutBases, leftOutLibraries, leftOutText,
  missingComponents, movedSince, OTHERS_BROKEN, OTHERS_UNKNOWN, originalsLeftText, releaseChanges, returnWay, rollbackText, translationsAt, TRYING_NOTE, usedComponents, withLocales, withoutArchived, type ChosenIssue, type ReleaseCandidate,
} from "./release.ts";
import { errorText, fail, ok, type Result } from "./result.ts";
import { syncAllLanguages } from "./translate-load.ts";
import { leftText } from "./translate-view.ts";

/** 公開するもの 1 つ。 */
export interface PlannedEntry {
  /** 選ぶときに渡す印（「screen:home」「components:store」「app:main」「theme」）。 */
  id: string;
  what: string;
  /** 公開の窓で、その行に出る注意。 */
  notes: string[];
}

/** 公開するものと、運営の人に見せること。 */
export interface ReleasePlan {
  entries: PlannedEntry[];
  /** 選んでいない、まだ出していない変更。 */
  rest: PlannedEntry[];
  /** 選んだものの全体への注意。 */
  notes: string[];
  /** 公開できない理由（公開の窓でも、公開のボタンを押せない）。 */
  blocked: string[];
  /** 見せたものと、送るものが同じかを比べる印。 */
  mark: string;
  sent: ReleaseEntryInput[];
  /** 選んだ札の種類と名前。 */
  chosen: ReadonlyArray<{ kind: ReleaseKind; name: string | null }>;
  /** 公開される下書き（検査にかける）。 */
  drafts: { screens: ReadonlyMap<string, Json | null>; app: Json | null; theme: Json | null };
  /** 公開の前の検査の知らせのうち、選んだものに関わるもの。 */
  concerned<T extends ChosenIssue>(issues: readonly T[]): T[];
  before: ReadonlySet<string>;
}

export interface PlanOptions {
  /** 出すもの（[PlannedEntry] の id か画面の名前）。null なら、アーカイブした画面のほかの全部。 */
  only: readonly string[] | null;
  now: Date;
  /** 店の時間帯。 */
  timeZone?: string;
}

/** 選んでいない画面に起きる困りごとの知らせ。 */
function effectNotes(effects: LiveEffects | null, verb: "公開する" | "戻す"): string[] {
  if (effects === null) return [OTHERS_UNKNOWN];
  return effects.lines.length === 0 ? [] : [`${verb}と、${OTHERS_BROKEN}${effects.lines.join("。")}`];
}

/** 選んだ札の鍵。画面なら、公開の窓をその画面から開いたときと同じ（言語の版・テストも）。無いものがあれば、その印を返す。 */
function choose(candidates: readonly ReleaseCandidate[], only: readonly string[] | null, archived: ReadonlySet<string>): Result<Set<string>> {
  if (only === null) return ok(new Set(withoutArchived(candidates, archived).map(entryKey)));
  const chosen = new Set<string>();
  const unknown = only.filter((id) => {
    const key = id === "theme" || id.includes(":") ? id : entryKey({ kind: "screen", name: id });
    const keys = key.startsWith("screen:") ? [...initialChoice(candidates, { kind: "screen", name: key.slice("screen:".length) })] : withLocales(candidates, key);
    for (const found of keys) chosen.add(found);
    return keys.length === 0;
  });
  return unknown.length === 0 ? ok(chosen) : fail(`出していない変更が無い：${unknown.join("、")}`);
}

/** 公開するものを決めて、公開の窓と同じことを確かめる。何も公開しない。 */
export async function planRelease(client: HostingClient, { only, now, timeZone }: PlanOptions): Promise<Result<ReleasePlan>> {
  // 元の画面だけを出すと、訳した言語のお客さんに前の画面が出続ける。
  const synced = await syncAllLanguages(client);
  const [read, meta, mine] = await Promise.all([readReleaseLists(client), client.meta(), client.me()]);
  if (!read.ok) return fail(read.message);
  if (!meta.ok) return fail(`アーカイブした画面を読めませんでした：${meta.message}`);
  const lists = read.value;
  const { candidates, screens: listed } = lists;
  const archived = archivedScreenNames(meta.value.meta);
  const picked = choose(candidates, only, archived);
  if (!picked.ok) return picked;
  const chosen = picked.value;
  const selected = candidates.filter((c) => chosen.has(entryKey(c)));
  const others = candidates.filter((c) => !chosen.has(entryKey(c)));

  const reads = startDraftReads(client, lists, () => false);
  let checkInput: Awaited<ReturnType<typeof readCheckInput>>;
  let drafts: Awaited<ReturnType<typeof readTestDrafts>>;
  try {
    [checkInput, drafts] = await Promise.all([readCheckInput(client, lists, reads), readTestDrafts(client, lists, reads)]);
  } catch (error) {
    return fail(`下書きを読めませんでした：${errorText(error)}`);
  }
  if (drafts?.ok !== true) return fail("下書きを読めませんでした");
  const { screens, tests, library, owners, released } = drafts.value;
  const labelOf = (name: string) => distinctScreenLabel(name, screens);
  const nameOf = (entry: Parameters<typeof entryLabel>[0]) => entryLabel(entry, labelOf);

  const names = selected.flatMap(({ kind, name }) => (kind === "screen" && name !== null ? [name] : []));
  const documents = names.map((name) => screens.get(name) ?? null);
  const published = new Set(listed.flatMap(({ name, publishedHash }) => (publishedHash === null ? [] : [name])));
  const known = new Set(listed.map(({ name }) => name));
  const after = new Set([...published, ...names]);
  const leftOut = leftOutLibraries(candidates, chosen, usedComponents(documents, library), owners);
  const missing = released === null ? [] : missingComponents(documents, leftOut, { library, owners, released });
  const appDrafts = await reads.appDrafts;
  const chosenApps = appDrafts.filter(({ name }) => chosen.has(entryKey({ kind: "app", name })));
  const wide = selected.some(({ kind }) => isSharedKind(kind));
  const effects = wide ? await liveEffects(client, chosenMoves(selected, checkInput), labelOf, new Set(names)) : { lines: [], screens: [] };
  const outcomes = await runReleaseTests(testedScreens(selected), screens, tests, library);

  // 誰が直したか。読めた分だけ言う。
  const histories = new Map<string, Awaited<typeof reads.screenDrafts>[number]["history"]>();
  for (const [kind, list] of [["screen", await reads.screenDrafts], ["app", appDrafts], ["components", await reads.libraryDrafts]] as const) for (const { name, history } of list) histories.set(entryKey({ kind, name }), history);
  const me = mine.ok ? mine.value.email : null;
  const planned = (entry: ReleaseCandidate): PlannedEntry => {
    const authors = otherAuthors(histories.get(entryKey(entry)) ?? [], entry.publishedHash, me);
    return {
      id: entryKey(entry),
      what: nameOf(entry),
      notes: [
        ...(entry.publishedHash === null && entry.kind === "screen" ? ["初めて公開する画面です。"] : []),
        ...(entry.kind === "screen" && entry.name !== null && archived.has(entry.name) ? ["アーカイブした画面です。"] : []),
        ...(entry.trying === true ? [TRYING_NOTE] : []),
        ...(authors.length === 0 ? [] : [othersText(authors, me, entry.publishedHash === null, (at) => changedText(at, now, timeZone))]),
        ...translationsAt(entry, candidates, synced.left).flatMap((name) => {
          const left = synced.left.get(name);
          return left === undefined ? [] : [`${localeLabel(name.slice(name.lastIndexOf("@") + 1))}：${leftText(left)}`];
        }),
      ],
    };
  };
  const sent = selected.map((entry) => sentEntry(entry, undefined));
  const draftOf = (list: ReadonlyArray<{ name: string; draft: Json | null }>, name?: string) => list.find((entry) => name === undefined || entry.name === name)?.draft ?? null;
  return ok({
    entries: selected.map(planned),
    rest: others.map(planned),
    notes: [
      ...(synced.errors.length === 0 ? [] : [`訳した言語の画面を、今の形に合わせられなかった所があります：${synced.errors.join("、")}`]),
      ...leftOut.filter((entry) => !missing.some(({ library: owner }) => owner === entry.name)).map(() => leftOutText([], released === null)),
      ...leftOutBases(candidates, chosen).map((entry) => originalsLeftText(nameOf(entry))),
      ...effectNotes(effects, "公開する"),
      ...waitingRoutes(unpublishedTargets(names.map((name) => ({ name, draft: screens.get(name) ?? null })), after, known, library), labelOf).map(({ text }) => text),
      ...unpublishedEntrances(chosenApps.map(({ draft }) => draft), after, known).map((tab) => deadTabText(tab, labelOf)),
    ],
    blocked: [
      ...(missing.length === 0 ? [] : [leftOutText(missing.map(({ name }) => componentLabel(name)), false)]),
      ...(hasFailures(outcomes) ? outcomes.filter((outcome) => hasFailures([outcome])).map((outcome) => `${labelOf(outcome.screen)}：${outcomeText(outcome)}`) : []),
    ],
    mark: JSON.stringify(sent),
    sent,
    chosen: selected.map(({ kind, name }) => ({ kind, name })),
    drafts: { screens, app: draftOf(appDrafts), theme: lists.theme?.draft ?? null },
    concerned: (issues) => issuesForChosen(issues, selected, published),
    before: new Set(lists.releases.map(({ id }) => id)),
  });
}

/** 送った結果。unsure は、答えが届かず、済んだか分からないもの（すぐに頼み直すと 2 回になる）。 */
export type SentResult = { ok: true; notes: string[] } | { ok: false; unsure: boolean; message: string };

/** 頼んだ後に読み直して、済んだかを決める（公開の窓の settle と同じ）。 */
async function settle(client: HostingClient, sent: Parameters<typeof landed>[0], label: string, asked: HostingResult<{ release: HostingRelease }>): Promise<{ result: SentResult; lists: ReleaseLists | null }> {
  const read = await readReleaseLists(client);
  const lists = read.ok ? read.value : null;
  if (asked.ok) return { result: { ok: true, notes: [] }, lists };
  const answer = { ok: false as const, status: asked.status, message: conflictText("reverts" in sent.sent ? "revert" : "publish", asked.conflicts) ?? asked.message };
  const message = outcomeMessage({ label, done: "", answer }, lists === null ? { ok: false, message: "" } : { ok: true, landed: landed(sent, lists.releases) }, "");
  if (message.done === true) return { result: { ok: true, notes: [] }, lists };
  return { result: { ok: false, unsure: asked.status === 0 || asked.status >= 500, message: answer.message }, lists };
}

/** [plan] のとおりに公開する。見せた後に下書きが変わっていれば、サーバが断る。 */
export async function sendRelease(client: HostingClient, plan: Pick<ReleasePlan, "sent" | "before">, note: string): Promise<SentResult> {
  const asked = await client.createRelease(note, plan.sent);
  return (await settle(client, { sent: { publish: plan.sent }, before: plan.before }, "公開", asked)).result;
}

/** 戻す公開と、運営の人に見せること。 */
export interface RollbackPlan {
  release: HostingRelease;
  at: string;
  /** 公開した人の呼び名。 */
  by: string;
  changes: string[];
  notes: string[];
  /** 戻せない理由。 */
  blocked: string | null;
  before: ReadonlySet<string>;
}

/** 戻していない一番新しい公開。無ければ null。 */
export async function planRollback(client: HostingClient): Promise<Result<RollbackPlan | null>> {
  const [read, mine] = await Promise.all([readReleaseLists(client), client.me()]);
  if (!read.ok) return fail(read.message);
  const { releases, live, screens: listed } = read.value;
  const release = releases.find(({ kind, revertedBy }) => kind === "publish" && revertedBy === null);
  if (release === undefined) return ok(null);
  const drafts = await client.listWithDrafts();
  const documents = new Map(drafts.ok ? drafts.value.screens.map(({ name, draft }) => [name, draft ?? null] as const) : []);
  const labelOf = (name: string) => distinctScreenLabel(name, documents);
  const nameOf = (entry: Parameters<typeof entryLabel>[0]) => entryLabel(entry, labelOf);
  const moved = movedSince(release, live);
  const moves = moved.length > 0 ? [] : await returnMoves(client, release.entries);
  const trying = new Set(listed.flatMap(({ name, rollout }) => (rollout === true ? [name] : [])));
  return ok({
    release,
    at: release.at,
    by: actorName(release.actor, mine.ok ? mine.value.email : null),
    changes: releaseChanges(release.entries, nameOf).map(({ text, rest }) => [text, ...rest].join("、")),
    notes: [rollbackText(release, nameOf, trying), ...effectNotes(moves === null ? null : await liveEffects(client, moves, labelOf), "戻す")],
    blocked: moved.length === 0 ? null : (conflictText("revert", moved, labelOf) ?? returnWay(moved)),
    before: new Set(releases.map(({ id }) => id)),
  });
}

/** [plan] の公開を戻す。 */
export async function sendRollback(client: HostingClient, { release, before }: Pick<RollbackPlan, "release" | "before">, note: string): Promise<SentResult> {
  const asked = await client.rollbackRelease(release.id, note);
  const { result, lists } = await settle(client, { sent: { reverts: release.id }, before }, "戻すことが", asked);
  return result.ok && lists !== null && draftsToReturn(release, lists.candidates).remains ? { ok: true, notes: [DRAFT_REMAINS.replace(/^。/, "")] } : result;
}
