// 公開する・戻すと、いっしょに変えない画面に起きる困りごと（置いた共通のコンポーネントが空になる・開く先が無くなる・店の色が無くなる）。
// 配信は札ごとに変えるので、共通のコンポーネント・色・画面を変えると、それを使うほかの画面が今のまま残って壊れることがある。React に触れない。

import { mergeLibraries } from "./component-library.ts";
import { componentLabel } from "./component-labels.ts";
import { componentsOf } from "./components.ts";
import type { HostingClient, HostingReleaseEntry, HostingResult, ReleaseKind } from "./hosting-client.ts";
import type { Json, JsonObject } from "./json.ts";
import { namesText, usedComponents } from "./release.ts";
import { usedLibrary } from "./release-entrances.ts";
import { checkThemeTokens, mergeThemes } from "./release-theme.ts";
import { scanNavigations } from "./screen-links.ts";
import { unpublishedEntrances } from "./release-unpublished.ts";

/** 試している版の印（画面の名前には使えない文字）。 */
export const TRIAL = "\n試";

/** お客さんに出ているもの。 */
export interface LiveApp {
  /** 出ている画面の中身。一部のお客さんに試している版は、名前の後ろに [TRIAL] を付けて並べる。 */
  screens: ReadonlyMap<string, Json>;
  /** 出ている画面の名前（中身を読んでいないものも）。 */
  names: ReadonlySet<string>;
  library: JsonObject;
  themes: readonly Json[];
  apps: readonly Json[];
}

/** 困りごと 1 つ。[where] は困る画面の名前か、アプリ全体の設定の中の呼び名（entrance）。 */
interface Trouble {
  kind: "empty" | "closed" | "color";
  /** 空になるコンポーネント・開けない画面・無くなる色など。 */
  what: string;
  where: string;
  entrance?: true;
}

function troublesOf({ screens, names, library, themes, apps }: LiveApp): Map<string, Trouble> {
  const found = new Map<string, Trouble>();
  const add = (trouble: Trouble) => found.set(JSON.stringify(trouble), trouble);
  const theme = mergeThemes(themes);
  for (const [where, document] of screens) {
    const own = componentsOf(document);
    for (const what of usedComponents([document], library)) if (!Object.hasOwn(own, what) && !Object.hasOwn(library, what)) add({ kind: "empty", what, where });
    const shared = usedLibrary([document], library);
    for (const { route } of [...scanNavigations(document, library).navigations, ...scanNavigations(shared).navigations]) if (!names.has(route)) add({ kind: "closed", what: route, where });
    for (const part of [document, shared]) for (const { message } of checkThemeTokens(part, theme)) add({ kind: "color", what: message, where });
  }
  for (const { label, route } of unpublishedEntrances(apps, names)) add({ kind: "closed", what: route, where: label, entrance: true });
  return found;
}

export interface LiveEffects {
  /** 新しく起きる困りごとの文。 */
  lines: string[];
  /** 困る画面の名前。 */
  screens: string[];
}

/** [before] から [after] に変わると、新しく起きる困りごと（前からあるもの・別に確かめる画面 [skip] のものは言わない）。 */
export function newTroubles(before: LiveApp, after: LiveApp, labelOf: (name: string) => string, skip: ReadonlySet<string> = new Set()): LiveEffects {
  const known = troublesOf(before);
  const fresh = [...troublesOf(after)].flatMap(([key, trouble]) => (known.has(key) || skip.has(trouble.where) ? [] : [trouble]));
  const groups = new Map<string, Trouble[]>();
  for (const trouble of fresh) {
    // 無くなる色は、名前を並べても分からないので、画面だけを言う。
    const key = trouble.kind === "color" ? "color" : `${trouble.kind} ${trouble.what}`;
    groups.set(key, [...(groups.get(key) ?? []), trouble]);
  }
  const placeOf = (where: string) => (where.endsWith(TRIAL) ? `「${labelOf(where.slice(0, -TRIAL.length))}」の試している版` : `「${labelOf(where)}」`);
  const lines = [...groups.values()].flatMap((group) => {
    const [first] = group;
    if (first === undefined) return [];
    const places = namesText([...new Set(group.map(({ kind, where, entrance }) => (entrance ? where : `${placeOf(where)}${kind === "closed" ? "の入口" : ""}`)))]);
    if (first.kind === "empty") return [`${places}に置いた共通のコンポーネント「${componentLabel(first.what)}」の所が、空になります`];
    if (first.kind === "closed") return [`${places}を押しても、「${labelOf(first.what)}」が開かなくなります`];
    return [`${places}で使っている店の色などが無くなり、その所の見た目が変わります`];
  });
  return { lines, screens: [...new Set(fresh.flatMap(({ where, entrance }) => (entrance ? [] : [where])))] };
}

/** お客さんに出るもの（画面のテストは出ない。言語の版は元の版に付いて動く）の種類。 */
type LiveKind = Exclude<ReleaseKind, "tests" | "locale">;
export const isLiveKind = (kind: ReleaseKind): kind is LiveKind => kind !== "tests" && kind !== "locale";

/** ほかの画面からも使うもの（共通のコンポーネント・色）の種類か。 */
export const isSharedKind = (kind: ReleaseKind): boolean => kind === "components" || kind === "theme" || kind === "namedTheme";

/** 変える札 1 つと、変えた後の中身（公開をやめるなら null）。 */
export interface LiveMove {
  kind: LiveKind;
  name: string | null;
  document: Json | null;
}

type Reader = Pick<HostingClient, "list" | "listApps" | "listComponentLibraries" | "listNamedThemes" | "getPublished" | "get">;

/** 答えの中身。読めなければ落ちる（呼ぶ側が null にする）。 */
async function valueOf<T>(asked: Promise<HostingResult<T>>): Promise<T> {
  const got = await asked;
  if (!got.ok) throw new Error(got.message);
  return got.value;
}

/** 札 [moves] を変えると、お客さんに出ているもので新しく起きる困りごと。読めなければ null（困らないとは言わない）。 */
export async function liveEffects(client: Reader, moves: readonly LiveMove[], labelOf: (name: string) => string, skip?: ReadonlySet<string>): Promise<LiveEffects | null> {
  try {
    const [{ screens }, { apps }, { components }, { themes }, theme] = await Promise.all([valueOf(client.list()), valueOf(client.listApps()), valueOf(client.listComponentLibraries()), valueOf(client.listNamedThemes()), client.getPublished("theme", null)]);
    if (!theme.ok && theme.status !== 404) return null;
    const read = async (kind: LiveKind, list: ReadonlyArray<{ name: string; publishedHash: string | null }>) => {
      const found = await Promise.all(list.filter(({ publishedHash }) => publishedHash !== null).map(async ({ name }) => [name, (await valueOf(client.getPublished(kind, name))).published ?? null] as const));
      return new Map(found.flatMap(([name, document]) => (document === null ? [] : [[name, document] as const])));
    };
    // 画面だけを替えるなら、ほかの画面の見え方は変わらないので、替える画面だけを読む。
    const wide = moves.some(({ kind, document }) => isSharedKind(kind) || (kind === "screen" && document === null));
    const colors = theme.ok ? (theme.value.published ?? null) : null;
    const docs: Record<LiveKind, Map<string, Json>> = {
      screen: await read("screen", screens.filter(({ name }) => wide || moves.some((move) => move.kind === "screen" && move.name === name))),
      components: await read("components", components),
      app: await read("app", apps),
      namedTheme: await read("namedTheme", themes),
      theme: new Map(colors === null ? [] : [["", colors]]),
    };
    // 試している版は、今の下書きと同じときだけ中身を読める。
    if (wide) for (const detail of await Promise.all(screens.filter(({ rollout }) => rollout === true).map(({ name }) => valueOf(client.get(name))))) if (detail.draft !== null && detail.rollout?.hash === detail.draftHash) docs.screen.set(detail.name + TRIAL, detail.draft);
    const names = new Set(screens.flatMap(({ name, publishedHash }) => (publishedHash === null ? [] : [name])));
    /** 今の [docs] と [names] の写し。 */
    const appNow = (): LiveApp => ({
      screens: new Map(docs.screen),
      names: new Set(names),
      library: mergeLibraries([...docs.components].map(([name, document]) => ({ name, document }))).table,
      themes: [...docs.theme.values(), ...docs.namedTheme.values()],
      apps: [...docs.app.values()],
    });
    const before = appNow();
    for (const { kind, name, document } of moves) {
      if (document === null) docs[kind].delete(name ?? "");
      else docs[kind].set(name ?? "", document);
      if (kind !== "screen" || name === null) continue;
      docs.screen.delete(name + TRIAL);
      if (document === null) names.delete(name);
      else names.add(name);
    }
    return newTroubles(before, appNow(), labelOf, skip);
  } catch {
    return null;
  }
}

/** 公開 [entries] を戻すと変わる札と、戻した後の中身。読めなければ null。 */
export async function returnMoves(client: Pick<HostingClient, "getPublished">, entries: ReadonlyArray<Pick<HostingReleaseEntry, "kind" | "name" | "hash" | "previousHash">>): Promise<LiveMove[] | null> {
  try {
    return await Promise.all(
      entries.flatMap(({ kind, name, hash, previousHash }) => (isLiveKind(kind) && hash !== previousHash ? [{ kind, name, previousHash }] : [])).map(async ({ kind, name, previousHash }): Promise<LiveMove> => {
        if (previousHash === null) return { kind, name, document: null };
        const { published = null } = await valueOf(client.getPublished(kind, name, previousHash));
        if (published === null) throw new Error("前の公開の中身が空");
        return { kind, name, document: published };
      }),
    );
  } catch {
    return null;
  }
}
