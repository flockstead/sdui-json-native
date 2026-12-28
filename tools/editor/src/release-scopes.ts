// 公開の前の検査のうち、見えない所で読む一時スコープの名前（`item`・`index`・`result`・`link`・`page`・`value`）を見つける純粋な関数。
//
// 一時スコープは決まった所でだけ見える（仕様 4 節）。外で読むと、両 OS で報告なしに null になり、空の文字・効かない押す操作になる。
// - `item`・`index`: `template`・`sectionHeader`・`leftOverlay`・`rightOverlay` の中と、`onPinTap`・`onRowTap`・`onSwipeLeft`・`onSwipeRight`・`onReorder` の列。
// - `result`: `request`・`custom` の `onSuccess`・`onFailure`、`navigate` の `onResult` の列。
// - `link`: `onLink` の列。`page`: `paging` を書いたデータソースの `request`。
// - `value`: `value` で値を映す入力（`toggle`・`picker`・`slider`・`datePicker`）の `onChange` の列。
// - 一時スコープでも `state`・`data`・`env`・`args` でもない名前（綴り違い・`state.` の書き忘れ）は、どこで読んでもいつも null。
// 部品（components）と名前付きのアクション（actions）の中は `args` だけ、`navigate` の `onResult` の中は `result` だけになり、使う所の `item` は見えない。
// - `let.名前`: 付けたノードの props・イベントと、その子孫（let-names.ts）。
// `args` は release-args.ts が見る。React に触れない。

import { isObject, type Json, type JsonObject } from "./json.ts";
import { rootNames } from "./expression-reads.ts";
import { forEachExpressionString } from "./release-expressions.ts";
import { OUTER_KEYS, letNames, letReads } from "./let-names.ts";
import { letKeys, letPlan } from "./let-order.ts";
import { shownInputValue } from "./explore-inputs.ts";
import { suggestion } from "./release-names.ts";
import { expressionsIn } from "./embedded-text.ts";

export interface ScopeIssue {
  path: string;
  message: string;
}

const LOCALS = ["item", "index", "result", "link", "page", "value"] as const;
type Local = (typeof LOCALS)[number];

const ITEM_KEYS: ReadonlySet<string> = new Set(["template", "sectionHeader", "leftOverlay", "rightOverlay", "onPinTap", "onRowTap", "onSwipeLeft", "onSwipeRight", "onReorder"]);

const WHERE: Readonly<Record<Local, string>> = {
  item: "template などの項目の中",
  index: "template などの項目の中",
  result: "onSuccess・onFailure・onResult の中",
  link: "onLink の中",
  page: "paging のあるデータソースの request の中",
  value: "props.value で値を映す toggle・picker・slider・datePicker の onChange の中",
};

/** 式の名前のうち、どこかで読めるもの（仕様 5.3 節）。アプリの部品もこれより増やせない。 */
const READABLE: ReadonlySet<string> = new Set(["state", "data", "env", "args", "let", ...LOCALS]);

/** 知らない名前の代わりに書くもの。部品の中なら自分の `args`、次に画面の `state`・`data` に同じ名前があればそれを勧める。 */
function unknownName(document: Json, path: string, name: string): string {
  const [root, component] = path.split("/").slice(1).map((key) => key.replace(/~1/g, "/").replace(/~0/g, "~"));
  const components = isObject(document) ? document.components : undefined;
  const own = root === "components" && isObject(components) && component !== undefined ? components[component] : undefined;
  if (isObject(own) && isObject(own.args) && Object.hasOwn(own.args, name)) return `${name} という名前は無いので、いつも null（args.${name} と書く）`;
  const under = ["state", "data"].filter((root) => {
    const fields = isObject(document) ? document[root] : undefined;
    return isObject(fields) && Object.hasOwn(fields, name);
  });
  const instead = under.length > 0 ? `${under.map((root) => `${root}.${name}`).join("・")} と書く` : "名前は state・data・env・args・let か、項目の item・index などから始める。文字なら '…' で囲む";
  return `${name} という名前は無いので、いつも null（${instead}）`;
}

/** JSON Pointer の場所で見える一時スコープの名前と、`item` を隠した囲み（部品・actions・onResult）。 */
function visibleAt(document: Json, path: string): { names: ReadonlySet<Local>; hiddenBy: string | null } {
  const keys = path.split("/").slice(1).map((key) => key.replace(/~1/g, "/").replace(/~0/g, "~"));
  const names = new Set<Local>();
  let hiddenBy: string | null = keys[0] === "components" ? "部品" : keys[0] === "actions" ? "actions" : null;
  let value: Json | undefined = document;
  for (const key of keys) {
    if (ITEM_KEYS.has(key)) names.add("item").add("index");
    // 結果が入るのは組み込みのアクションだけ。登録部品・アプリのアクションの同じ名前のキーは、囲む所のスコープのまま読む。
    const type = isObject(value) ? value.type : undefined;
    if (key === "onResult" && type === "navigate") {
      names.clear();
      names.add("result");
      hiddenBy = "onResult";
    }
    if ((key === "onSuccess" || key === "onFailure") && (type === "request" || type === "custom")) names.add("result");
    if (key === "onLink") names.add("link");
    if (key === "onChange" && isObject(value) && typeof type === "string" && isObject(value.props) && shownInputValue(type, value.props) !== undefined) names.add("value");
    if (key === "request" && isObject(value) && value.paging !== undefined && value.paging !== null) names.add("page");
    if (Array.isArray(value)) value = value[Number(key)];
    else value = isObject(value) ? value[key] : undefined;
  }
  return { names, hiddenBy };
}

/**
 * JSON Pointer の場所で読める `let` の名前と、その場所を持つノード自身が付けたのに外側の範囲で評価する所なので読めない名前。
 * `let` の値の中なら、[beside] はその `let` のノードの場所（並べた名前は own に入る）。
 */
function letAt(document: Json, path: string): { names: ReadonlySet<string>; own: ReadonlySet<string>; beside: { node: JsonObject; at: string; name: string } | null } {
  let names = new Set<string>();
  const own = new Set<string>();
  let beside: { node: JsonObject; at: string; name: string } | null = null;
  let value: Json | undefined = document;
  const keys = path.split("/").slice(1);
  for (const [i, written] of keys.entries()) {
    const key = written.replace(/~1/g, "/").replace(/~0/g, "~");
    if (key === "onResult" && isObject(value) && value.type === "navigate") names = new Set();
    if (key === "let" && isObject(value) && letNames(value).length > 0) beside = { node: value, at: ["", ...keys.slice(0, i + 1)].join("/"), name: keys[i + 1] ?? "" };
    for (const name of letNames(value)) (OUTER_KEYS.has(key) ? own : names).add(name);
    if (Array.isArray(value)) value = value[Number(key)];
    else value = isObject(value) ? value[key] : undefined;
  }
  return { names, own, beside };
}

/** [node] の `let`（場所 [at]）に並べた名前が互いに読み合って、値が決まらないもの。 */
function stuckLets(node: JsonObject, at: string): ScopeIssue[] {
  const { siblings, stuck } = letPlan(Object.fromEntries(letNames(node).map((name) => [name, isObject(node.let) ? (node.let[name] ?? null) : null])) as JsonObject);
  return stuck.map((name) => {
    const by = (siblings.get(name) ?? []).filter((other) => stuck.includes(other));
    return { path: `${at}/${name}`, message: `let.${name} の値が決まらない（let.${by.join("・let.")} と互いに読み合っているか、読み合う名前を読んでいる）。決まらない名前は null として計算する` };
  });
}

/** 画面ドキュメント（か部品の束）の中で、見えない一時スコープと、どこにも無い名前を読む式を返す（1 つの文字につき名前ごとに 1 つ）。 */
export function checkScopes(document: Json): ScopeIssue[] {
  const issues: ScopeIssue[] = [];
  const settledLets = new Set<string>();
  forEachExpressionString(document, (value, path) => {
    const read = new Set<string>();
    for (const source of expressionsIn(value)) for (const name of rootNames(source, null)) read.add(name);
    for (const name of read) if (!READABLE.has(name)) issues.push({ path, message: unknownName(document, path, name) });
    if (read.has("let")) {
      const { names, own, beside } = letAt(document, path);
      if (beside !== null && !settledLets.has(beside.at)) {
        settledLets.add(beside.at);
        issues.push(...stuckLets(beside.node, beside.at));
      }
      // 並べた名前は、`let` を丸ごと読む・式で引く値からは見えない（1.1 節）。
      const written = isObject(beside?.node.let) ? (beside.node.let[beside.name] ?? null) : null;
      const seesBeside = beside !== null && letKeys(written) !== null;
      for (const name of letReads(value)) {
        // 自分と同じ名前は、外側の値を読む。
        if (seesBeside && name !== null && name !== beside.name && own.has(name)) continue;
        if (name === null ? names.size > 0 : names.has(name)) continue;
        const label = name === null ? "let" : `let.${name}`;
        const why = name !== null && name === beside?.name ? "自分と同じ名前は、囲む部品の let の値を読む。囲む部品の let にこの名前が無い" : name !== null && own.has(name) && beside !== null ? "let を丸ごと読む値・式で引く値からは、並べた名前を読めない" : name !== null && own.has(name) ? "この部品の visible・sticky・swipeActions からは、この部品で付けた名前を読めない。囲む部品の let に書く" : `囲む部品の let にこの名前が無い${name === null ? "" : suggestion(name, seesBeside ? new Set([...names, ...own]) : names)}`;
        issues.push({ path, message: `${label} をここで読んでも、いつも null（${why}）` });
      }
    }
    if (!LOCALS.some((name) => read.has(name))) return;
    const { names, hiddenBy } = visibleAt(document, path);
    for (const name of LOCALS) {
      if (!read.has(name) || names.has(name)) continue;
      const why = hiddenBy === null || name === "page" || name === "value" ? "" : hiddenBy === "部品" ? "。使う所の値は args で渡す" : hiddenBy === "actions" ? "。呼ぶ所の値は call の args で渡す" : "。onResult の中では開いた所の値は見えない（result で返すか state に置く）";
      issues.push({ path, message: `${name} をここで読んでも、いつも null（見えるのは${WHERE[name]}だけ${why}）` });
    }
  });
  return issues;
}

/** 骨格の中で、両実装が式として読む文字（タブの `label`・`badge`）だけを、同じ場所に残したもの。式の検査に渡す。 */
export function appExpressions(app: Json): Json {
  if (!isObject(app) || !Array.isArray(app.tabs)) return {};
  return {
    tabs: app.tabs.map((tab) => (isObject(tab) ? Object.fromEntries(["label", "badge"].flatMap((key) => (typeof tab[key] === "string" ? [[key, tab[key]]] : []))) : null)),
  } as Json;
}

/**
 * アプリの骨格で、いつも null になる式と、式として読まれない所に書いた `${}` を返す（仕様 18 節）。
 * - タブの `label`・`badge` の式が読めるのは `env` だけ。画面の `state` や `item`、`env.` を付け忘れた名前は、空の文字・バッジ無しになる。
 * - `route`・`params`・`initialTab`・`theme` は式を評価しない（`links` の値は `{名前}` で入れる）。`$${` も戻さない。
 */
export function checkAppScopes(app: Json): ScopeIssue[] {
  const issues: ScopeIssue[] = [];
  if (!isObject(app)) return issues;
  const literal = (value: Json | undefined, path: string, hint: string): void => {
    if (value === undefined) return;
    forEachText(value, path, (text, at) => {
      if (text.includes("${")) issues.push({ path: at, message: `ここの \${} は式として読まない（${hint}）` });
    });
  };
  literal(app.initialTab, "/initialTab", "タブの id を書く");
  literal(app.theme, "/theme", "テーマの名前を書く");
  (Array.isArray(app.tabs) ? app.tabs : []).forEach((tab, i) => {
    if (!isObject(tab)) return;
    for (const key of ["label", "badge"]) {
      const value = tab[key];
      if (typeof value !== "string") continue;
      const read = new Set<string>();
      for (const source of expressionsIn(value)) for (const name of rootNames(source, null)) read.add(name);
      read.delete("env");
      for (const name of read) issues.push({ path: `/tabs/${i}/${key}`, message: `${name} を骨格で読んでも、いつも null（タブの label・badge で読めるのはアプリが渡す env だけ）` });
    }
    literal(tab.route, `/tabs/${i}/route`, "行き先は 1 つずつ書く");
    literal(tab.params, `/tabs/${i}/params`, "env の値は画面の側で読む");
  });
  (Array.isArray(app.links) ? app.links : []).forEach((link, i) => {
    if (!isObject(link)) return;
    literal(link.route, `/links/${i}/route`, "行き先は 1 つずつ書く");
    literal(link.params, `/links/${i}/params`, "URL の値は {名前} で入れる");
  });
  return issues;
}

function forEachText(value: Json, path: string, visitor: (text: string, path: string) => void): void {
  if (typeof value === "string") visitor(value, path);
  else if (Array.isArray(value)) value.forEach((item, i) => forEachText(item, `${path}/${i}`, visitor));
  else if (isObject(value)) {
    for (const [key, child] of Object.entries(value)) forEachText(child as Json, `${path}/${key.replace(/~/g, "~0").replace(/\//g, "~1")}`, visitor);
  }
}
