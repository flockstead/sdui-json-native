// 翻訳の画面の読み書き。配信から訳せるもの（画面・アプリ全体の設定・店の共通のコンポーネント）の下書きと、
// 言語の版・訳の表を読み、訳から言語の版を作り直して保存する。判定は translate.ts、ここは通信の手順だけ（React に触らない）。
//
// 言語の版は元の文書の写しなので、元の画面を組み替えたら訳を当て直さないと、その言語のお客さんには前の形が出る。
// 翻訳の画面を開いたときと公開の窓を開いたときに、全部の言語で当て直す（syncLanguage）。

import { documentHash, type HostingClient, type HostingLocale } from "./hosting-client.ts";
import { isTemporaryFailure, type SendResult } from "./draft-saver.ts";
import type { Json } from "./json.ts";
import { withLocaleDates } from "./locale-dates.ts";
import { localeLabel } from "./locale-texts.ts";
import { countRows, EMPTY_TABLE, localePlan, readTable, resourceLabel, rowsOf, withNewScreen, withSharedTranslations, seedTable, shouldSaveTable, type TranslateResource, type TranslationTable } from "./translate.ts";
import { resourceName } from "./translate-view.ts";
import { UnansweredDrafts } from "./unanswered-drafts.ts";

/** 訳の表を Json にする。TranslationTable は省ける欄（owner?）を持つ interface なので型は Json に入らないが、中身は JSON そのもの。 */
const tableJson = (table: TranslationTable): Json => table as unknown as Json;

/** 答えが届かなかった自分の保存（次に保存するときに、ほかの人の保存と取り違えない）。 */
const unanswered = new UnansweredDrafts();

/** 1 つの言語の、保存してある言語の版（元の札 → 下書き）と訳の表。`tableHash` は表の下書き（まだ無ければ null）。 */
export interface LanguageState {
  locale: string;
  versions: Map<string, { hash: string; draft: Json | null }>;
  table: TranslationTable;
  tableHash: string | null;
}

/** 訳の残っている数（未翻訳と、元の文が変わったもの）。 */
export interface TranslationsLeft {
  untranslated: number;
  stale: number;
}

export interface TranslateData {
  resources: TranslateResource[];
  /** 言語の版か訳の表のある言語（ASCII の順）。 */
  locales: string[];
  /** 言語の版の札の一覧。 */
  entries: HostingLocale[];
}

type Fail = { ok: false; message: string };

/** 訳せるものの下書きと、言語の一覧を読む。 */
export async function loadResources(client: HostingClient): Promise<{ ok: true; value: TranslateData } | Fail> {
  const [screens, apps, libraries, locales, tables] = await Promise.all([client.list(), client.listApps(), client.listComponentLibraries(), client.listLocales(), client.listTranslations()]);
  if (!screens.ok) return { ok: false, message: `画面の一覧を読めませんでした：${screens.message}` };
  if (!apps.ok) return { ok: false, message: `アプリ全体の設定の一覧を読めませんでした：${apps.message}` };
  if (!libraries.ok) return { ok: false, message: `店の共通のコンポーネントの一覧を読めませんでした：${libraries.message}` };
  if (!locales.ok) return { ok: false, message: `言語の版の一覧を読めませんでした：${locales.message}` };
  if (!tables.ok) return { ok: false, message: `訳の表の一覧を読めませんでした：${tables.message}` };
  type Want = { base: string; kind: TranslateResource["kind"]; get: () => ReturnType<HostingClient["get"]> };
  const wants: Want[] = [
    ...screens.value.screens.filter((s) => s.draftHash !== null).map((s): Want => ({ base: s.name, kind: "screen", get: () => client.get(s.name) })),
    ...libraries.value.components.filter((s) => s.draftHash !== null).map((s): Want => ({ base: `_components.${s.name}`, kind: "components", get: () => client.getComponentLibrary(s.name) })),
    ...apps.value.apps.filter((s) => s.draftHash !== null).map((s): Want => ({ base: `_app.${s.name}`, kind: "app", get: () => client.getApp(s.name) })),
  ];
  const got = await Promise.all(wants.map(async (want) => ({ want, result: await want.get() })));
  const resources: TranslateResource[] = [];
  for (const { want, result } of got) {
    if (!result.ok) return { ok: false, message: `${resourceLabel({ base: want.base, kind: want.kind, document: null })}を読めませんでした：${result.message}` };
    if (result.value.draft !== null) resources.push({ base: want.base, kind: want.kind, document: result.value.draft });
  }
  const tags = new Set([...locales.value.locales.map((entry) => entry.locale), ...tables.value.translations.map((entry) => entry.name)]);
  return { ok: true, value: { resources, locales: [...tags].sort(), entries: locales.value.locales } };
}

/**
 * 1 つの言語の言語の版と訳の表を読む。表がまだ無ければ、今ある言語の版から作る（右の欄で訳した版を引き継ぐ。保存は syncLanguage）。
 */
export async function loadLanguage(client: HostingClient, data: TranslateData, locale: string): Promise<{ ok: true; value: LanguageState } | Fail> {
  const mine = data.entries.filter((entry) => entry.locale === locale && entry.draftHash !== null);
  const [table, ...drafts] = await Promise.all([client.getTranslations(locale), ...mine.map((entry) => client.getLocale(entry.screen, locale))]);
  if (!table.ok && table.status !== 404) return { ok: false, message: `訳の表を読めませんでした：${table.message}` };
  const versions = new Map<string, { hash: string; draft: Json | null }>();
  for (const [index, entry] of mine.entries()) {
    const got = drafts[index];
    if (got === undefined || !got.ok) return { ok: false, message: `${entry.screen} の言語の版を読めませんでした：${got?.message ?? ""}` };
    versions.set(entry.screen, { hash: got.value.draftHash ?? "", draft: got.value.draft });
  }
  let read = table.ok ? readTable(table.value.draft) : EMPTY_TABLE;
  for (const resource of data.resources) read = seedTable(read, resource, versions.get(resource.base)?.draft ?? null);
  return { ok: true, value: { locale, versions, table: read, tableHash: table.ok ? table.value.draftHash : null } };
}

/**
 * 訳の表を保存し、訳から作り直した言語の版のうち、保存してあるものと違うものを保存する。
 * 訳が 1 つも無いものの言語の版は作らない（もうあるものは、元の文書と同じにする）。返すのは保存後の様子と、保存できなかったもの。
 * 412（ほかで保存された）は conflict にして、読み込み直すよう促す。つながらない・ログインが切れたなら、残りは送らずに止める（stopped）。
 */
export async function syncLanguage(
  client: HostingClient,
  resources: ReadonlyArray<TranslateResource>,
  state: LanguageState,
): Promise<{ state: LanguageState; errors: string[]; conflict: boolean; saved: number; stopped: boolean }> {
  const errors: string[] = [];
  let conflict = false;
  let saved = 0;
  let stopped = false;
  const versions = new Map(state.versions);
  const nameOf = (base: string): string => {
    const resource = resources.find((entry) => entry.base === base);
    return resource === undefined ? base : resource.kind === "screen" ? `画面「${resourceName(resource)}」` : resourceLabel(resource);
  };
  /** 保存の答えを数える。保存できたら、そのハッシュ。 */
  const settle = (result: SendResult, what: string): string | null => {
    if (result.ok) return result.draftHash;
    if (result.status === 412) conflict = true;
    else errors.push(`${what}：${result.message}`);
    stopped = isTemporaryFailure(result.status) || result.status === 401;
    return null;
  };
  for (const { base, document: translated } of localePlan(resources, state.table, (name) => versions.has(name))) {
    if (stopped) break;
    const document = withLocaleDates(translated, state.locale);
    const before = versions.get(base);
    if (before !== undefined && before.hash === (await documentHash(document))) continue;
    const result = await unanswered.send(`${base}@${state.locale}`, document, before?.hash ?? null, {
      put: (baseHash) => client.saveLocale(base, state.locale, document, baseHash),
      read: () => client.getLocale(base, state.locale),
    });
    const hash = settle(result, nameOf(base));
    if (hash === null) continue;
    versions.set(base, { hash, draft: document });
    saved += 1;
  }
  let tableHash = state.tableHash;
  const table = tableJson(state.table);
  if (!stopped && shouldSaveTable(state.table, tableHash, await documentHash(table))) {
    const result = await unanswered.send(state.locale, table, tableHash, {
      put: (baseHash) => client.saveTranslations(state.locale, table, baseHash),
      read: () => client.getTranslations(state.locale),
    });
    tableHash = settle(result, "訳の表") ?? tableHash;
  }
  return { state: { ...state, versions, tableHash }, errors, conflict, saved, stopped };
}

/** 全部の言語で、言語の版を今の元の文書に当て直す（公開の窓を開いたとき）。返すのは当て直した版の数と、保存できなかったものと、
 * 訳の残っている数（言語の版の札の名前から引く。残っていなければ入れない）。 */
export async function syncAllLanguages(client: HostingClient): Promise<{ saved: number; errors: string[]; left: Map<string, TranslationsLeft> }> {
  const data = await loadResources(client);
  if (!data.ok) return { saved: 0, errors: [data.message], left: new Map() };
  const left = new Map<string, TranslationsLeft>();
  let saved = 0;
  const errors: string[] = [];
  for (const locale of data.value.locales) {
    const state = await loadLanguage(client, data.value, locale);
    if (!state.ok) {
      errors.push(state.message);
      continue;
    }
    for (const resource of data.value.resources) {
      const { untranslated, stale } = countRows(rowsOf(resource, state.value.table));
      if (untranslated + stale > 0) left.set(`${resource.base}@${locale}`, { untranslated, stale });
    }
    const result = await syncLanguage(client, data.value.resources, state.value);
    saved += result.saved;
    errors.push(...result.errors.map((error) => `${localeLabel(locale)}の${error}`));
    if (result.conflict) errors.push(`${localeLabel(locale)}は、ほかの人が同時に訳していました（この窓を開き直してください）`);
    if (result.stopped) break;
  }
  return { saved, errors, left };
}

/**
 * 全部の言語で、画面 [from]（[document]。まだ定義を外していないもの）のコンポーネントに付いた訳を束へ写す（withSharedTranslations）。
 * 訳の表がまだ無い画面は、言語の版から読み取って写す。写せなかった理由（全部できれば null）。
 */
export async function carrySharedTranslations(
  client: Pick<HostingClient, "listTranslations" | "getTranslations" | "saveTranslations" | "listLocales" | "getLocale">,
  { from, document }: { from: string; document: Json },
  to: string,
  names: readonly string[],
): Promise<string | null> {
  const [tables, versions] = await Promise.all([client.listTranslations(), client.listLocales()]);
  if (!tables.ok) return tables.message;
  if (!versions.ok) return versions.message;
  const tabled = new Set(tables.value.translations.map((entry) => entry.name));
  const localized = new Set(versions.value.locales.filter((entry) => entry.screen === from && entry.draftHash !== null).map((entry) => entry.locale));
  for (const locale of [...new Set([...tabled, ...localized])].sort()) {
    const got = tabled.has(locale) ? await client.getTranslations(locale) : null;
    if (got !== null && !got.ok) return `${locale}: ${got.message}`;
    const before = got === null ? EMPTY_TABLE : readTable(got.value.draft);
    const version = before.entries[from] === undefined && localized.has(locale) ? await client.getLocale(from, locale) : null;
    if (version !== null && !version.ok) return `${locale}: ${version.message}`;
    const seeded = seedTable(before, { base: from, kind: "screen", document }, version?.value.draft ?? null);
    const after = withSharedTranslations(seeded, from, to, names);
    if (after === seeded) continue;
    const saved = await client.saveTranslations(locale, tableJson(after), got?.value.draftHash ?? undefined);
    if (!saved.ok) return `${locale}: ${saved.message}`;
  }
  return null;
}

/**
 * 画面 [name] を作り始める前に、全部の言語の訳の表を整える（withNewScreen）。前に消した同じ名前の画面の訳を残すと、新しい画面の
 * 「古い訳」として、その言語のお客さんに出る。複製なら、元の画面 [from] の訳を写す。消した画面を元に戻すときに要るので、画面を消すときには消さない。
 */
export async function startTranslations(client: Pick<HostingClient, "listTranslations" | "getTranslations" | "saveTranslations">, name: string, from: string | null): Promise<void> {
  const tables = await client.listTranslations();
  for (const { name: locale } of tables.ok ? tables.value.translations : []) {
    const got = await client.getTranslations(locale);
    if (!got.ok) continue;
    const table = readTable(got.value.draft);
    const next = withNewScreen(table, name, from);
    if (next !== table) await client.saveTranslations(locale, tableJson(next), got.value.draftHash ?? undefined);
  }
}
