// ある画面へお客さんがどこから来て、そこからどこへ移れるか（画面ごとに 1 つ）。1 画面ずつ見せるときの左右の一覧に出す。React に触れない。
// 右の欄の「この画面を開く所」（部品ごとに 1 つ。付け替えに使う）は screen-openers.ts。

import { tabsOf } from "./app-skeleton.ts";
import { scanNavigations, type BoardGraph } from "./screen-links.ts";
import { viewedComponent } from "./component-edit.ts";
import { componentLabel } from "./component-labels.ts";
import { isObject, type Json, type JsonObject } from "./json.ts";
import { firstWords } from "./layer-words.ts";
import { navigationOrigins, type NavigationOrigin } from "./navigation.ts";
import { sharedNavigations } from "./shared-edges.ts";
import { nodeAt, rootOf } from "./tree.ts";

/** 移る相手の画面 1 つ。 */
export interface Neighbor {
  /** 相手の画面の名前。 */
  screen: string;
  /** どこをタップすると移るか（同じ呼び名は 1 つにまとめる。JSON の中の順）。 */
  by: string[];
}

/** 移るきっかけの部品の、運営の人に分かる呼び名。中の文字があればそれ、無ければ部品の種類（部品の id は出さない）。 */
function triggerLabel(document: Json, origin: NavigationOrigin): string {
  if (origin.path === null) return origin.pointer.startsWith("/actions/") ? "操作のあと" : origin.label.replace(/「.*$|（.*$/su, "");
  const root = rootOf(document)?.node ?? null;
  const node = root === null ? null : nodeAt(root, origin.path);
  const words = node === null ? null : firstWords(node);
  // 読み込む値だけの文字（‹ブランド› など）は何のことか分からないので、部品の種類で呼ぶ。
  const readable = words?.replace(/‹[^›]*›/gu, "").trim();
  if (readable) return `「${words}」`;
  // 並べる枠の呼び名（縦に並べるなど）は、押す所の手がかりにならない。
  return node === null || ["column", "row", "stack", "scroll", "wrap", "grid"].includes(node.type) ? "押せる所" : origin.label.replace(/「.*」$/su, "");
}

function add(found: Map<string, Neighbor>, screen: string, by: string): void {
  const known = found.get(screen) ?? { screen, by: [] };
  if (!known.by.includes(by)) known.by.push(by);
  found.set(screen, known);
}

/** 画面 [name] から移れる画面（JSON の中で初めて出てくる順。店の共通のコンポーネントから移るものは後ろ）。自分自身・無い画面へのものは除く。 */
export function screenExits(name: string, docs: ReadonlyMap<string, Json | null>, library: JsonObject | null): Neighbor[] {
  const document = docs.get(name) ?? null;
  // 中身を直している間の写しは、画面の中身ではない。
  if (document === null || viewedComponent(document) !== null) return [];
  const found = new Map<string, Neighbor>();
  const navigations = scanNavigations(document, library).navigations.filter(({ route }) => route !== name && docs.has(route));
  const origins = navigationOrigins(document, navigations.map(({ path }) => path));
  navigations.forEach(({ route }, i) => add(found, route, origins[i] === undefined ? "画面の設定" : triggerLabel(document, origins[i])));
  for (const { route, component } of sharedNavigations({ document }, library)) if (route !== name && docs.has(route)) add(found, route, `コンポーネント「${componentLabel(component)}」`);
  // 文字で分かるきっかけを先に見せる。
  const named = (by: string) => (by.startsWith("「") ? 0 : 1);
  return [...found.values()].map(({ screen, by }) => ({ screen, by: [...by].sort((a, b) => named(a) - named(b)) }));
}

/** 画面 [name] へ来る画面（[graph] の矢印の元の順）。 */
export function screenEntries(name: string, docs: ReadonlyMap<string, Json | null>, library: JsonObject | null, graph: BoardGraph): Neighbor[] {
  const sources = new Set(graph.edges.filter((edge) => edge.target === name && edge.source !== name).map((edge) => edge.source));
  return [...sources].map((screen) => ({ screen, by: screenExits(screen, docs, library).find((exit) => exit.screen === name)?.by ?? [] }));
}

/** 画面 [name] を開く下のタブの呼び名。 */
export function tabLabelsOf(name: string, app: Json | null): string[] {
  return tabsOf(app).filter(isObject).filter((tab) => tab.route === name).map((tab) => (typeof tab.label === "string" && tab.label !== "" ? tab.label : name));
}

/** きっかけを 1 行に（多ければ初めの 2 つと残りの数）。 */
export function byText(by: readonly string[]): string {
  const shown = by.slice(0, 2).join("・");
  return by.length > 2 ? `${shown} ほか ${by.length - 2} か所` : shown;
}
