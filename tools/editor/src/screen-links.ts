// 画面の JSON から、画面どうしの遷移を拾う（キャンバスの矢印のもと）。
// React・React Flow に触れない（Node のテストで確かめる）。
//
// 決まり:
// - 矢印は画面の JSON から毎回作る（JSON の外に遷移を持たない。JSON と図がずれない）。
// - 遷移は `{"type": "navigate", "route": "<画面名>"}` のアクション。JSON のどこに書かれていても拾う
//   （onTap・actions の定義・if の then/else など、置き場所は今後も増えるため）。
// - route が式（`${…}` を含む）・文字列でないものは、行き先が決まらないので矢印にしない（数えて知らせる）。
// - 行き先がキャンバスに無い画面名なら、矢印にせずに知らせる。
// - コンポーネント（仕様 1.6 節）の中の navigate が行き先を引数で受ける（route がちょうど `${args.名前}`）なら、使う所ごとに
//   その引数の値を行き先として拾う（入口のバナーなど。場所は使う所の `args/名前`）。定義の中の遷移そのものは知らせない。

import { componentName } from "./component-type.ts";
import { isObject, type Json, type JsonObject, objectOf, perDocumentIn } from "./json.ts";

export interface BoardScreen {
  name: string;
  /** 下書きの JSON。下書きが無い画面は null。 */
  document: Json | null;
  /** 下書きのハッシュ（キャンバスから書き直すときに、ほかの保存を上書きしないよう If-Match に使う）。無ければ null・省略。 */
  draftHash?: string | null;
  /** 取れなかった画面（中身は null だが、サーバには下書きがあるかもしれない）。 */
  failed?: boolean;
}

export type Presentation = "push" | "modal" | "sheet" | "root";

/** 出し方と呼び名（仕様の navigate の presentation。省略・null・読めない値は push として読む）。 */
export const PRESENTATIONS: ReadonlyArray<readonly [Presentation, string]> = [
  ["push", "プッシュ（横から重ねる）"],
  ["modal", "モーダル（下から出す）"],
  ["sheet", "シート（下から半分ほど出す）"],
  ["root", "入れ替え（履歴を消してこの画面だけにする）"],
];

/** JSON の presentation の値を出し方として読む。 */
export function presentationOf(value: unknown): Presentation {
  return value === "modal" || value === "sheet" || value === "root" ? value : "push";
}

/** 出し方の短い呼び名（矢印・選んだ遷移に出す）。プッシュは空文字。 */
export function presentationLabel(presentation: Presentation): string {
  return presentation === "modal" ? "モーダル" : presentation === "sheet" ? "シート" : presentation === "root" ? "入れ替え" : "";
}

/** 画面の JSON の中の遷移 1 つ。 */
export interface Navigation {
  route: string;
  presentation: Presentation;
  /** JSON の中の場所（JSON Pointer）。 */
  path: string;
  /** 使う所に書いた行き先。args: コンポーネントの引数（path は使う所の `args/名前`）、item: 一覧に直に書いた中身（path は `props/items/番号/名前`）。 */
  via?: "args" | "item";
}

export interface NavigationScan {
  navigations: Navigation[];
  /** 行き先が式などで決まらない遷移の場所。 */
  dynamic: string[];
  /** 両方を JSON の中の順に並べたもの（編集面の欄に出す）。 */
  all: Array<{ path: string; dynamic: boolean }>;
}

/** 入れ子の深さの上限。これより深い所は見ない（サーバの JSON の深さは保存の時点で制限されているが、念のため止める）。 */
export const MAX_SCAN_DEPTH = 256;

function pointer(parent: string, key: string | number): string {
  return `${parent}/${String(key).replaceAll("~", "~0").replaceAll("/", "~1")}`;
}

/** アクションの列を値に持つキー（イベント `on…`、if の then・else、列の do・finally）。 */
const EVENT_KEY = /^on[A-Z]/;

/**
 * 画面の JSON から遷移を拾う。拾う順は JSON の中の順（深さ優先）。
 * 拾うのはアクションの列の位置（イベント `on…` の値、ドキュメントの `actions` の定義、if の then・else、
 * `{ do, finally }` の do・finally、request の onSuccess など）にある navigate だけ。state・data・params などの中の
 * 「navigate に見える値」はデータなので拾わない（矢印にも、書き換えの対象にもしない）。
 */
export function scanNavigations(document: Json | null, library: JsonObject | null = null): NavigationScan {
  return scanned(document, library);
}

/** 画面が多いと、画面の数 × 棚の特集ページの数だけ同じ画面を拾い直すので、画面ごとに覚える。 */
const scanned = perDocumentIn(scanDocument);

function scanDocument(document: Json, library: JsonObject | null): NavigationScan {
  const navigations: Navigation[] = [];
  const dynamic: string[] = [];
  const all: Array<{ path: string; dynamic: boolean }> = [];
  const local = isObject(document) && isObject(document.components) ? document.components : null;
  const routeArgs = new Map<string, ArgRoute[]>();
  const argRoutesOf = (name: string): ArgRoute[] => {
    const known = routeArgs.get(name);
    if (known !== undefined) return known;
    // 自分を使う定義などで回らないよう、先に空を入れておく。
    routeArgs.set(name, []);
    const definition = (local !== null && Object.hasOwn(local, name) ? local[name] : undefined) ?? (library !== null && Object.hasOwn(library, name) ? library[name] : undefined);
    const defaults = objectOf(objectOf(definition).args);
    // 宣言していない引数は使う所が書いても渡らない（仕様 1.6 節）ので、宣言した引数だけを行き先として拾う。
    const found =
      isObject(definition) && definition.body !== undefined
        ? argRoutes(definition.body)
            .filter((r) => Object.hasOwn(defaults, r.arg))
            .map((r) => ({ ...r, fallback: defaults[r.arg] }))
        : [];
    routeArgs.set(name, found);
    return found;
  };
  /** 画面の components の定義の中（`/components/名前/…`）で、route がその定義の宣言した引数そのものか。 */
  const passesDeclaredArg = (path: string, route: unknown): boolean => {
    const arg = argRouteName(route);
    if (arg === null || local === null || !path.startsWith("/components/")) return false;
    const name = (path.split("/")[2] ?? "").replaceAll("~1", "/").replaceAll("~0", "~");
    const definition = Object.hasOwn(local, name) ? local[name] : undefined;
    return isObject(definition) && isObject(definition.args) && Object.hasOwn(definition.args, arg);
  };
  /** 行き先が `${item.名前}` で、一覧の中身が画面に直に書いてあれば、1 件ごとの行き先として拾う。 */
  const passesItem = (route: unknown, presentation: Presentation, rows: ItemRows | null): boolean => {
    const key = rows === null ? null : itemRouteName(route);
    if (rows === null || key === null) return false;
    rows.items.forEach((row, i) => {
      const at = pointer(pointer(rows.path, i), key);
      const given = isObject(row) && Object.hasOwn(row, key) ? row[key] : undefined;
      const known = typeof given === "string" && given.length > 0 && !given.includes("${");
      if (known) navigations.push({ route: given, presentation, path: at, via: "item" });
      else dynamic.push(at);
      all.push({ path: at, dynamic: !known });
    });
    return true;
  };
  /** list: アクションの列の位置。data: それ以外（中のイベントのキーだけ列として見る）。rows は、今いる template が並べる中身。 */
  const visit = (value: Json, path: string, depth: number, mode: "list" | "data", rows: ItemRows | null = null): void => {
    if (depth > MAX_SCAN_DEPTH) return;
    if (Array.isArray(value)) {
      value.forEach((item, i) => visit(item, pointer(path, i), depth + 1, mode, rows));
      return;
    }
    if (!isObject(value)) return;
    const isAction = mode === "list" && typeof value.type === "string";
    if (isAction && value.type === "navigate") {
      const route = value.route;
      if (typeof route === "string" && route.length > 0 && !route.includes("${")) {
        navigations.push({ route, presentation: presentationOf(value.presentation), path });
        all.push({ path, dynamic: false });
      } else if (!passesItem(route, presentationOf(value.presentation), rows)) {
        // コンポーネントの定義の中で行き先を引数で受ける遷移は、使う所で拾うので知らせない。
        if (!passesDeclaredArg(path, route)) dynamic.push(path);
        all.push({ path, dynamic: true });
      }
    }
    const component = mode === "data" ? componentName(value.type) : null;
    if (component !== null) {
      const args = objectOf(value.args);
      for (const { arg, presentation, fallback } of argRoutesOf(component)) {
        const at = pointer(pointer(path, "args"), arg);
        const written = Object.hasOwn(args, arg);
        const given = written ? args[arg] : fallback;
        // 既定値の `${}` は評価しない（仕様 1.6 節）ので、既定値はそのまま画面名として読む。
        if (typeof given === "string" && given.length > 0 && (!written || !given.includes("${"))) {
          navigations.push({ route: given, presentation, path: at, via: "args" });
          all.push({ path: at, dynamic: false });
        } else if (!passesItem(given, presentation, rows)) {
          // 定義の中で外の引数をそのまま渡す中継（`${args.名前}`）は、定義の中の遷移と同じく知らせない（中継の先は矢印にしない）。
          if (!(written && passesDeclaredArg(path, given))) dynamic.push(at);
          all.push({ path: at, dynamic: true });
        }
      }
    }
    for (const key of Object.keys(value)) {
      const child = value[key];
      if (child === undefined) continue;
      const list =
        EVENT_KEY.test(key) ||
        (isAction && value.type === "if" && (key === "then" || key === "else")) ||
        (mode === "list" && !isAction && (key === "do" || key === "finally")) ||
        (depth === 0 && key === "actions");
      if (depth === 0 && key === "actions" && isObject(child)) {
        // ドキュメントの名前付きアクション: 値ごとに列。
        for (const name of Object.keys(child)) {
          const entry = child[name];
          if (entry !== undefined) visit(entry, pointer(pointer(path, key), name), depth + 2, "list");
        }
        continue;
      }
      const inner = key === "template" && mode === "data" ? (isObject(value.props) && Array.isArray(value.props.items) ? { items: value.props.items, path: pointer(pointer(path, "props"), "items") } : null) : rows;
      visit(child, pointer(path, key), depth + 1, list ? "list" : "data", inner);
    }
  };
  if (document !== null) visit(document, "", 0, "data");
  return { navigations, dynamic, all };
}

/** 一覧の template が並べる、画面に直に書いた中身。 */
interface ItemRows {
  items: readonly Json[];
  /** `props/items` の場所（JSON Pointer）。 */
  path: string;
}

/** route がちょうど `${item.名前}` なら、その名前。 */
export function itemRouteName(route: unknown): string | null {
  return typeof route === "string" ? (/^\$\{\s*item\.(\w+)\s*\}$/.exec(route)?.[1] ?? null) : null;
}

/** コンポーネントの定義の中で、行き先を引数で受ける遷移 1 つ。 */
interface ArgRoute {
  arg: string;
  presentation: Presentation;
  /** 使う所が引数を書かなかったときの値（定義の args の既定値）。 */
  fallback: Json | undefined;
}

/** route がちょうど `${args.名前}` なら、その名前。 */
export function argRouteName(route: unknown): string | null {
  if (typeof route !== "string") return null;
  const match = /^\$\{\s*args\.([A-Za-z_$][A-Za-z0-9_$]*)\s*\}$/.exec(route);
  return match === null ? null : (match[1] ?? null);
}

/** コンポーネントの定義が行き先として受ける引数の名前（右の欄で、その引数に画面の候補を出す）。 */
export function routeArgsOf(definition: Json | undefined): string[] {
  const declared = objectOf(objectOf(definition).args);
  return isObject(definition) && definition.body !== undefined ? [...new Set(argRoutes(definition.body).map((r) => r.arg))].filter((arg) => Object.hasOwn(declared, arg)) : [];
}

/** コンポーネントの定義の中に遷移が 1 つだけあり、行き先が決まっているなら、その画面の名前（「すべて見る」のボタンなど）。 */
export function fixedRoute(definition: Json): string | null {
  const scan = scanNavigations(isObject(definition) ? { body: definition.body ?? null } : null);
  return scan.dynamic.length === 0 && scan.navigations.length === 1 ? (scan.navigations[0]?.route ?? null) : null;
}

/** 定義の body の中の、行き先を引数で受ける遷移（同じ引数・同じ出し方は 1 つ）。`${args["名前"]}` などほかの書き方は拾わない。 */
function argRoutes(body: Json): ArgRoute[] {
  const scan = scanNavigations({ body });
  const found = new Map<string, ArgRoute>();
  for (const path of scan.dynamic) {
    const action = valueAt({ body }, path);
    if (!isObject(action)) continue;
    const arg = argRouteName(action.route);
    const presentation = presentationOf(action.presentation);
    const key = `${arg} ${presentation}`;
    if (arg !== null && !found.has(key)) found.set(key, { arg, presentation, fallback: undefined });
  }
  return [...found.values()];
}

/** JSON Pointer の所の値（読めなければ undefined）。 */
export function valueAt(document: Json | null, path: string): Json | undefined {
  let current: Json | undefined = document ?? undefined;
  for (const raw of path === "" ? [] : path.slice(1).split("/")) {
    const token = raw.replaceAll("~1", "/").replaceAll("~0", "~");
    if (Array.isArray(current)) current = /^\d+$/.test(token) ? current[Number(token)] : undefined;
    else if (isObject(current) && Object.hasOwn(current, token)) current = current[token];
    else return undefined;
  }
  return current;
}

/** キャンバスの矢印 1 本（同じ画面の組・同じ出し方の遷移は 1 本にまとめる）。 */
export interface BoardEdge {
  id: string;
  source: string;
  target: string;
  presentation: Presentation;
  /** まとめた遷移の数。 */
  count: number;
  /** 画面でなく店の共通のコンポーネントの中に書いた遷移なら、そのコンポーネントの名前（shared-edges.ts）。画面からは付け替えられない。 */
  shared?: readonly string[];
}

export interface BoardIssue {
  screen: string;
  /** 場所（JSON Pointer）。知らせでは部品の呼び名にして出す（place-label.ts）。 */
  path: string;
  message: string;
  /** 部品を選んだあと、カーソルを運ぶ欄（fix-field.ts）。 */
  fix?: "route";
}

export interface BoardGraph {
  edges: BoardEdge[];
  issues: BoardIssue[];
}

/** 画面の一覧から、矢印と、矢印にできなかった遷移の知らせを作る。 */
export function buildGraph(screens: readonly BoardScreen[], library: JsonObject | null = null): BoardGraph {
  const names = new Set(screens.map((screen) => screen.name));
  const edges = new Map<string, BoardEdge>();
  const issues: BoardIssue[] = [];
  for (const screen of screens) {
    const scan = scanNavigations(screen.document, library);
    for (const navigation of scan.navigations) {
      if (!names.has(navigation.route)) {
        issues.push({ screen: screen.name, path: navigation.path, message: `タップすると移る画面「${navigation.route}」がキャンバスにありません` });
        continue;
      }
      // 画面名は SCREEN_NAME の形（英数字・_・-）なので、空白で区切れば重ならない。
      const id = `${screen.name} ${navigation.route} ${navigation.presentation}`;
      const found = edges.get(id);
      if (found) found.count += 1;
      else edges.set(id, { id, source: screen.name, target: navigation.route, presentation: navigation.presentation, count: 1 });
    }
    for (const path of scan.dynamic) {
      const found = valueAt(screen.document ?? null, path);
      const route = isObject(found) ? found.route : found;
      // 式でなければ、空・書いていない（置いたばかりのバナーなど）。
      const chosen = typeof route === "string" && route.includes("${");
      issues.push({ screen: screen.name, path, message: chosen ? "行き先がその時の様子で変わるので、矢印にしていません（決まった画面へ移すなら行き先を選び直す）" : "タップすると移る画面を、まだ選んでいません（タップしても移らない。右の欄で選ぶ）", ...(chosen ? {} : { fix: "route" as const }) });
    }
  }
  return { edges: [...edges.values()], issues };
}

/** 画面 `name` へ遷移するほかの画面（名前の順。同じ画面は 1 つ）。画面を消す前に、行き先が無くなる遷移を知らせるのに使う。 */
export function screensLinkingTo(graph: BoardGraph, name: string): string[] {
  const sources = new Set<string>();
  for (const edge of graph.edges) if (edge.target === name && edge.source !== name) sources.add(edge.source);
  return Array.from(sources).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}
