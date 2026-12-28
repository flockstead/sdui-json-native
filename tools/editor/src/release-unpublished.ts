// 公開する画面の遷移のうち、公開した後のアプリに無い画面へ移るもの（まだ一度も公開していない、かつ一緒に公開しない画面）を見つける。
// 入口のバナーだけ公開して、行き先の LP を公開し忘れると、押しても何も開かない（どの画面へ移るかは JSON にしか無いので、
// 公開する前に人が気づきにくい）。React・通信に触れない純粋な関数。

import { scanNavigations } from "./screen-links.ts";
import { isObject, type Json, type JsonObject } from "./json.ts";
import { navigationOrigins } from "./navigation.ts";
import { appEntrances } from "./screen-openers.ts";

/** 1 行に並べる行き先の名前の数。 */
const MAX_NAMES = 5;

export interface UnpublishedTarget {
  /** 遷移を持つ画面（公開するもの）。 */
  screen: string;
  /** 行き先の画面（公開した後も配信に無い）。 */
  route: string;
  /** 遷移を持つ部品（「◆ お知らせのバナー「冬のセール」」「ボタン「見る」」など）。 */
  origin: string;
  /** 遷移の場所（JSON Pointer）。直しに行くのに使う。 */
  at: string;
  /** unpublished: 配信にあるがまだ公開していない。missing: 配信に無い名前（コンポーネントの引数で渡した行き先だけ。ふつうの navigate は公開の前の検査が知らせる）。 */
  kind: "unpublished" | "missing";
}

/**
 * screens: 公開する画面の名前と下書き。live: 公開した後に配信にある画面（今公開中のものと、一緒に公開するもの）。
 * known（配信にある画面）にあって live に無い行き先を返す。配信に名前ごと無い行き先は、公開の前の検査（release-check.ts）が
 * ふつうの navigate しか見ないので、コンポーネントの引数で渡した行き先（入口のバナーなど）だけを missing として返す。同じ画面・行き先・部品は 1 つ。
 */
export function unpublishedTargets(
  screens: ReadonlyArray<{ name: string; draft: Json | null }>,
  live: ReadonlySet<string>,
  known: ReadonlySet<string>,
  library: JsonObject | null = null,
): UnpublishedTarget[] {
  const found: UnpublishedTarget[] = [];
  const seen = new Set<string>();
  for (const { name, draft } of screens) {
    if (draft === null) continue;
    const missing = scanNavigations(draft, library).navigations.filter((n) => n.route !== name && !live.has(n.route) && (known.has(n.route) || n.via !== undefined));
    if (missing.length === 0) continue;
    const origins = navigationOrigins(draft, missing.map((n) => n.path));
    missing.forEach((n, i) => {
      const origin = origins[i]?.label ?? n.path;
      // 呼び名が同じでも、別の部品なら別に数える（アイコンが 2 つ並ぶなど）。
      const key = `${name}\u0000${n.route}\u0000${JSON.stringify(origins[i]?.path ?? origin)}`;
      if (seen.has(key)) return;
      seen.add(key);
      found.push({ screen: name, route: n.route, origin, at: n.path, kind: known.has(n.route) ? "unpublished" : "missing" });
    });
  }
  return found;
}

/** アプリ全体の設定の下のタブ・URL のうち、公開した後も配信に無い画面を開くもの（タブを押しても開かない）。 */
export interface UnpublishedEntrance {
  /** 「下のタブ「特集」」など。 */
  label: string;
  route: string;
}

/** アプリ全体の設定 [apps] の、公開していない（[live] に無い）画面を開くタブ・URL。[known]（配信にある画面）を渡せば、その中の画面だけ。 */
export function unpublishedEntrances(apps: readonly (Json | null)[], live: ReadonlySet<string>, known: ReadonlySet<string> | null = null): UnpublishedEntrance[] {
  const found: UnpublishedEntrance[] = [];
  for (const app of apps) {
    if (!isObject(app)) continue;
    const routes = [...(Array.isArray(app.tabs) ? app.tabs : []), ...(Array.isArray(app.links) ? app.links : [])].flatMap((entry) => (isObject(entry) && typeof entry.route === "string" ? [entry.route] : []));
    for (const route of new Set(routes)) if (known?.has(route) !== false && !live.has(route)) for (const label of appEntrances(app, route)) found.push({ label, route });
  }
  return found;
}

/** まとめて公開の窓に出す、まだ公開していない行き先 1 つ。入口がいくつあっても 1 つにまとめる。 */
/** 下のタブなどが、まだ公開していない画面を開くときの知らせ。 */
export const deadTabText = ({ label, route }: UnpublishedEntrance, labelOf: (name: string) => string): string => `${label}は、まだ公開していない画面「${labelOf(route)}」を開きます（このまま公開すると、お客さんがタップしても開きません）`;

export interface WaitingRoute {
  route: string;
  text: string;
}

/** まだ公開していない行き先を、画面ごとに 1 つずつ（出てきた順）。labelOf は画面の呼び名。 */
export function waitingRoutes(targets: readonly UnpublishedTarget[], labelOf: (name: string) => string = (name) => name): WaitingRoute[] {
  const origins = new Map<string, string[]>();
  for (const { kind, route, screen, origin } of targets) if (kind === "unpublished") origins.set(route, [...(origins.get(route) ?? []), `画面「${labelOf(screen)}」の ${origin}`]);
  return [...origins].map(([route, from]) => ({
    route,
    text: `画面「${labelOf(route)}」は、まだ公開していません。一緒に公開しないと、ここをタップしても開きません：${from.slice(0, MAX_NAMES).join("、")}${from.length > MAX_NAMES ? ` など ${from.length} か所` : ""}`,
  }));
}

/** 無い画面へ移る入口の、知らせの文。 */
export function missingText(target: UnpublishedTarget, labelOf: (name: string) => string = (name) => name): string {
  return `${target.origin} は、無い画面「${labelOf(target.route)}」へ移る（タップしても開かない）。行き先を直す`;
}

/** 1 画面の公開の欄の、知らせの文。まだ公開していない行き先は、入口がいくつあっても 1 行にまとめる（公開の窓で一緒に選べる）。 */
export function unpublishedLines(targets: readonly UnpublishedTarget[], labelOf: (name: string) => string): string[] {
  const waiting = [...new Set(targets.filter(({ kind }) => kind === "unpublished").map(({ route }) => route))];
  const names = waiting.slice(0, MAX_NAMES).map((route) => `「${labelOf(route)}」`).join("") + (waiting.length > MAX_NAMES ? ` など ${waiting.length} 画面` : "");
  return [
    ...(waiting.length === 0 ? [] : [`この画面から開く${names}は、まだ公開していません。「この画面を公開…」の窓で、一緒に公開するものに選べます。`]),
    ...targets.filter(({ kind }) => kind === "missing").map((target) => missingText(target, labelOf)),
  ];
}

/** 公開した画面を知らせる（ほかの欄が「まだ公開していない」の知らせを取り直す）。 */
export const PUBLISHED_EVENT = "jsonui-published";

/** ほかの人が先に変えていて公開を断られたことの知らせ（開いている画面を読み直す）。 */
export const STALE_EVENT = "jsonui-stale";

/** 公開中のものが変わったと知らせる。[returned] は、公開したのでなく前のものに戻したか（⌘Z の知らせが「公開したものが出たまま」と言わないように）。 */
export function announcePublished(returned = false): void {
  window.dispatchEvent(new CustomEvent(PUBLISHED_EVENT, { detail: { returned } }));
}

/** 受けた知らせが、前のものに戻したときのものか。 */
export function wasReturned(event: Event): boolean {
  const detail: unknown = event instanceof CustomEvent ? event.detail : null;
  return typeof detail === "object" && detail !== null && "returned" in detail && detail.returned === true;
}
