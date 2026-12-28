// まとめて公開する窓が、開いたとき・読み直すときに配信から読むもの。React に触れない（いつ画面に出すかは ReleaseDialog.tsx が決める）。

import { mergeLibraries } from "./component-library.ts";
import type { HostingClient, HostingEvent, HostingListedScreen, HostingLocale, HostingRelease, HostingScreen, ReleaseKind } from "./hosting-client.ts";
import type { Json } from "./json.ts";
import { isLiveKind, type LiveMove } from "./live-effects.ts";
import { ownNewTargets } from "./release-authors.ts";
import type { draftCheckSteps } from "./release-check.ts";
import { readEarlierWork, type EarlierWork, type OpenedScreen } from "./release-part.ts";
import { releasedComponents } from "./release-shared.ts";
import { entryKey, releaseCandidates, type LiveHashes, type ReleaseCandidate } from "./release.ts";
import { ok, type Result } from "./result.ts";

/** 一緒に選ぶ新しい画面・書きかけの有無を決めるのを待つ上限。過ぎたら、それらを知らないまま窓を出す。 */
const WAIT_MS = 3000;

/** [reading] を上限まで待つ。過ぎたら [late]。 */
const inTime = <T>(reading: Promise<T>, late: T): Promise<T> => Promise.race([reading, new Promise<T>((resolve) => setTimeout(resolve, WAIT_MS, late))]);

/** 配信にあるものの一覧と、公開の候補。 */
export interface ReleaseLists {
  screens: HostingListedScreen[];
  /** 既定のテーマ。無ければ null。 */
  theme: (HostingScreen & { draft: Json | null }) | null;
  apps: HostingScreen[];
  libraries: HostingScreen[];
  namedThemes: HostingScreen[];
  tests: HostingScreen[];
  locales: HostingLocale[];
  releases: HostingRelease[];
  candidates: ReleaseCandidate[];
  live: LiveHashes;
}

/** 配信にあるものの一覧を読む。1 つでも読めなければ、その理由を返す。 */
export async function readReleaseLists(client: HostingClient): Promise<{ ok: true; value: ReleaseLists } | { ok: false; message: string }> {
  const [screens, theme, apps, libraries, namedThemes, releases, tests, locales] = await Promise.all([client.list(), client.getTheme(), client.listApps(), client.listComponentLibraries(), client.listNamedThemes(), client.releases(), client.listScreenTests(), client.listLocales()]);
  if (!screens.ok) return { ok: false, message: `画面の一覧を読めませんでした：${screens.message}` };
  if (!apps.ok) return { ok: false, message: `アプリ全体の設定の一覧を読めませんでした：${apps.message}` };
  if (!libraries.ok) return { ok: false, message: `店の共通のコンポーネントの一覧を読めませんでした：${libraries.message}` };
  if (!namedThemes.ok) return { ok: false, message: `テーマの一覧を読めませんでした：${namedThemes.message}` };
  if (!releases.ok) return { ok: false, message: `これまでの公開の一覧を読めませんでした：${releases.message}` };
  if (!tests.ok) return { ok: false, message: `画面のテストの一覧を読めませんでした：${tests.message}` };
  if (!locales.ok) return { ok: false, message: `画面の言語の版の一覧を読めませんでした：${locales.message}` };
  if (!theme.ok && theme.status !== 404) return { ok: false, message: `テーマを読めませんでした：${theme.message}` };
  const lists = {
    screens: screens.value.screens,
    theme: theme.ok ? theme.value : null,
    apps: apps.value.apps,
    libraries: libraries.value.components,
    namedThemes: namedThemes.value.themes,
    tests: tests.value.tests,
    locales: locales.value.locales,
    releases: releases.value.releases,
  };
  const hashes = (kind: ReleaseKind, list: readonly HostingScreen[]) => list.map((s) => [entryKey({ kind, name: kind === "theme" ? null : s.name }), s.publishedHash] as const);
  const live = new Map([...hashes("screen", lists.screens), ...hashes("theme", lists.theme === null ? [] : [lists.theme]), ...hashes("app", lists.apps), ...hashes("components", lists.libraries), ...hashes("namedTheme", lists.namedThemes), ...hashes("tests", lists.tests), ...hashes("locale", lists.locales)]);
  return { ok: true, value: { ...lists, live, candidates: releaseCandidates(lists.screens, lists.theme, lists.apps, lists.libraries, lists.namedThemes, lists.tests, lists.locales, lists.releases) } };
}

export interface ReadDraft {
  name: string;
  draft: Json | null;
  history: HostingEvent[];
}

/** 既定のテーマの、検査での呼び名（名前付きのテーマの名前は英数字なので重ならない）。 */
export const DEFAULT_THEME = "既定";

type Got = { ok: true; value: { draft: Json | null; history?: HostingEvent[] } } | { ok: false; message: string };

/** 下書きを 1 つ読む。読めなければ、理由を持つ Error で落ちる。 */
async function readDraft({ name, draftHash }: HostingScreen, get: (name: string) => Promise<Got>): Promise<ReadDraft> {
  if (draftHash === null) return { name, draft: null, history: [] };
  const got = await get(name);
  if (!got.ok) throw new Error(got.message);
  return { name, draft: got.value.draft, history: got.value.history ?? [] };
}

const readDrafts = (list: readonly HostingScreen[], get: (name: string) => Promise<Got>) => Promise.all(list.map((entry) => readDraft(entry, get)));

export type DraftReads = ReturnType<typeof startDraftReads>;

/** 下書きを読み始める。窓を出す前に要るもの（コンポーネントの束と、[first] の画面）を先に頼む。 */
export function startDraftReads(client: HostingClient, { screens, apps, libraries }: ReleaseLists, first: (name: string) => boolean) {
  const libraryReads = libraries.map((entry) => readDraft(entry, client.getComponentLibrary));
  const inOrder = [...screens.filter(({ name }) => first(name)), ...screens.filter(({ name }) => !first(name))];
  const screenReads = new Map(inOrder.map((entry) => [entry.name, readDraft(entry, client.get)]));
  const appReads = apps.map((entry) => readDraft(entry, client.getApp));
  // 検査の知らせの順が変わらないように、一覧の順に並べる。
  const screenDrafts = Promise.all(screens.map((entry) => screenReads.get(entry.name) ?? readDraft(entry, client.get)));
  // 部品の束の下書きも渡す（束の部品の args・中身の読み・トークンなどを見る）。
  const libraryDrafts = Promise.all(libraryReads);
  const appDrafts = Promise.all(appReads);
  const library = libraryDrafts.then((list) => mergeLibraries(list.flatMap(({ name, draft }) => (draft === null ? [] : [{ name, document: draft }]))));
  // 読めなかったことは、それぞれの使い道（検査・テスト）が知らせる。
  for (const reading of [screenDrafts, library, appDrafts]) reading.catch(() => undefined);
  return { screenReads, appReads, libraryReads, screenDrafts, appDrafts, libraryDrafts, library };
}

/** 画面 [opened] に入口を足した新しい画面（[fresh]）のうち、自分だけが作っているもの。読めない・遅いときは無し（知らせのボタンで選べる）。 */
export async function newTargetsOf(opened: string, fresh: ReadonlySet<string>, { screenReads, library }: DraftReads, me: string | null): Promise<string[]> {
  const read = async (name: string) => (await screenReads.get(name)?.catch(() => null)) ?? null;
  return inTime(library.catch(() => null).then((merged) => ownNewTargets(opened, fresh, read, merged?.table ?? null, me)), []);
}

/** 開く前からの書きかけもある画面。読めない・遅い画面は入れない（いつもどおり全部を出す）。 */
export async function readEarlierWorks(client: HostingClient, { candidates, locales }: ReleaseLists, openedAs: (name: string) => OpenedScreen | null): Promise<Map<string, EarlierWork>> {
  const works = await Promise.all(
    candidates.map(async (entry): Promise<[string, EarlierWork]> => [entry.name ?? "", await inTime(readEarlierWork(client, entry, entry.name === null ? null : openedAs(entry.name), locales).catch(() => null), null)]),
  );
  return new Map(works.filter(([, work]) => work !== null));
}

/** 公開の前の検査にかけるものを読む。テーマは既定のテーマ（あれば）と名前付きのテーマの下書き（テーマに無い名前を指すトークンを見る）。 */
export async function readCheckInput(client: HostingClient, { theme, namedThemes }: ReleaseLists, reads: DraftReads): Promise<CheckInput> {
  const [screens, apps, themes, libraries] = await Promise.all([reads.screenDrafts, reads.appDrafts, readDrafts(namedThemes, client.getNamedTheme), reads.libraryDrafts]);
  return [screens, apps, [...(theme === null ? [] : [{ name: DEFAULT_THEME, draft: theme.draft }]), ...themes], libraries];
}

/** 公開の前の検査にかけるもの。 */
export type CheckInput = Parameters<typeof draftCheckSteps>;

/** テストを回すための下書き（画面・テスト・部品の束をまとめた表）。取れなければ failed。 */
export type Drafts = Result<{ screens: Map<string, Json | null>; tests: Map<string, Json | null>; library: Record<string, Json>; owners: ReadonlyMap<string, string>; /** 今公開中の共通のコンポーネントの表。取れなければ null。 */ released: Readonly<Record<string, Json>> | null }> | null;

/** 選んだ札を公開すると変わるもの（選んでいない画面が困らないかを見るのに使う）。 */
export function chosenMoves(selected: readonly ReleaseCandidate[], [screen, , theme = [], components = []]: CheckInput): LiveMove[] {
  const drafted = { screen, components, theme, namedTheme: theme };
  return selected.flatMap(({ kind, name }): LiveMove[] => {
    if (kind === "app" || !isLiveKind(kind)) return [];
    return [{ kind, name, document: drafted[kind].find((entry) => entry.name === (kind === "theme" ? DEFAULT_THEME : name))?.draft ?? null }];
  });
}

/** テストを回すための下書きを読む。検査とは別に組む（骨格・テーマを取れなくても、テストは回す）。 */
export async function readTestDrafts(client: HostingClient, { libraries, tests }: ReleaseLists, reads: DraftReads): Promise<Drafts> {
  const [released, screens, testDrafts, { table: library, owners }] = await Promise.all([releasedComponents(client, libraries), reads.screenDrafts, readDrafts(tests, client.getScreenTests), reads.library]);
  const table = (list: readonly ReadDraft[]) => new Map(list.map(({ name, draft }) => [name, draft]));
  return ok({ screens: table(screens), tests: table(testDrafts), library, owners, released });
}
