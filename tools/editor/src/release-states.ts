// 公開の前の検査（#881 の 3）：データソースを読む画面・一覧の、読み込み中・失敗・空のときの表示の書き忘れを見つける純粋な関数。
// React・D1 に触れない。release-check.ts の checkRelease が画面ごとに呼ぶ。
//
// 今見るもの（どちらも知らせるだけ。既定の表示で足りることもある）:
// - 読み込み中・失敗の表示が無い: 画面がデータソース `x` を読むのに、`source: "x"` の `async` も、`data.x.status`・`data.x.error`
//   を読む式も無い。取得の間は `initial`（無ければ null）のまま描かれ、失敗しても画面は何も変わらない（11 節・`async` の節）。
// - 空のときの表示が無い: 自分でスクロールする縦の `list`・`grid`（縦の `scroll`・`list`・`grid` の中に無いもの＝画面の主な並び）の
//   `items` がデータソースを読むのに、`empty` が無い（0 件で画面が空になる）。横の並び・ページの中の区切りの並びは見ない
//   （色・サイズの選択肢、おすすめの帯など、0 件になりにくく、隠すなら visible で書くもの）。
//
// 式の中の `data.x.status` は文字の並びで探す（`data['x'].status` のような書き方は見ない＝書いていないとみなして知らせる）。

import { readPaths } from "./expression-reads.ts";
import { escapeToken, isObject, type Json, type JsonObject } from "./json.ts";
import { letNames, OUTER_KEYS, throughLets } from "./let-names.ts";
import { expressionsIn } from "./embedded-text.ts";
import { scopeReads } from "./expression.ts";
import { componentName } from "./component-type.ts";

/** その場所から見える、式に付けた名前（外側から順）。 */
type Lets = ReadonlyArray<{ readonly names: JsonObject }>;

export interface StateIssue {
  /** 場所（JSON Pointer）。 */
  path: string;
  kind: "loading" | "empty";
  message: string;
}

/** 木をたどる深さの上限（壊れた入力でも止まる）。 */
const MAX_DEPTH = 256;

/** 文字の値の `${}` の中の式が読むデータソースの名前。 */
function dataReads(value: string): string[] {
  if (!value.includes("${")) return [];
  const out: string[] = [];
  for (const source of expressionsIn(value)) {
    for (const read of scopeReads(source)) if (read.scope === "data" && read.key !== null) out.push(read.key);
  }
  return out;
}

/** 式の中で `data.<名前>.status`・`data.<名前>.error` を読むデータソースの名前。 */
function statusReads(value: string): string[] {
  if (!value.includes("${")) return [];
  const out: string[] = [];
  for (const match of value.matchAll(/\bdata\.([^\s.()[\]{}+\-*/%!=<>&|?:,'"`]+)\.(?:status|error)\b/gu)) out.push(match[1] ?? "");
  return out;
}

/** 式に付けた名前（`let`）を通して読むデータソース。`items` に `let.v.items`、`let` に `"v": "${data.list.value}"` と書いた形。 */
function letSources(value: string, lets: Lets): string[] {
  if (lets.length === 0 || !value.includes("${")) return [];
  return throughLets(readPaths(value), lets).flatMap((path) => /^data\.([^.[]+)/.exec(path)?.[1] ?? []);
}

/** `let.<名前>.status`・`.error` を読むとき、その名前がデータソースそのもの（`"feed": "${data.feed}"`）なら、そのデータソースの名前。 */
function letStatuses(value: string, lets: Lets): string[] {
  if (lets.length === 0 || !value.includes("${")) return [];
  return readPaths(value).flatMap((path) => {
    const name = /^let\.([^.[]+)\.(?:status|error)(?:$|[.[])/.exec(path)?.[1];
    return name === undefined ? [] : throughLets([`let.${name}`], lets).flatMap((read) => /^data\.([^.[]+)$/.exec(read)?.[1] ?? []);
  });
}

const isVertical = (node: JsonObject): boolean => (isObject(node.props) ? node.props.axis : undefined) !== "horizontal";
const SCROLLERS: ReadonlySet<string> = new Set(["scroll", "list", "grid"]);

/** 使う所がどれも縦のスクロールの中にある、画面のコンポーネントの名前。使っていないものは入れない。 */
function scrolledComponents(document: Json): ReadonlySet<string> {
  if (!isObject(document) || !isObject(document.components)) return new Set();
  const table = document.components;
  const inside = new Set<string>();
  const outside = new Set<string>();
  const visit = (value: Json, depth: number, inScroll: boolean): void => {
    if (depth > MAX_DEPTH || typeof value !== "object" || value === null) return;
    if (Array.isArray(value)) return value.forEach((item) => visit(item, depth + 1, inScroll));
    const { type } = value;
    const name = componentName(type);
    if (name !== null) {
      const seen = inScroll ? inside : outside;
      if (!seen.has(name)) {
        seen.add(name);
        if (Object.hasOwn(table, name)) visit(table[name] as Json, 0, inScroll);
      }
    }
    const scrolls = inScroll || (typeof type === "string" && SCROLLERS.has(type) && isVertical(value));
    for (const child of Object.values(value)) visit(child as Json, depth + 1, scrolls);
  };
  for (const [key, value] of Object.entries(document)) if (key !== "components") visit(value as Json, 0, false);
  return new Set([...inside].filter((name) => !outside.has(name)));
}

/** 画面ドキュメントの、読み込み中・失敗・空の表示の書き忘れ。 */
export function checkStates(document: Json): StateIssue[] {
  /** 書いたデータソースの名前と、最初に書いた場所。 */
  const declared = new Map<string, string>();
  const read = new Set<string>();
  const shown = new Set<string>();
  const issues: StateIssue[] = [];
  const declare = (sources: Json | undefined, path: string): void => {
    if (!isObject(sources)) return;
    for (const name of Object.keys(sources)) if (!declared.has(name)) declared.set(name, `${path}/data/${escapeToken(name)}`);
  };
  if (isObject(document)) declare(document.data, "");
  const scrolled = scrolledComponents(document);
  const visit = (value: Json, path: string, depth: number, inScroll: boolean, lets: Lets): void => {
    if (depth > MAX_DEPTH) return;
    if (typeof value === "string") {
      // 出し分け（visible）だけで読むものは、読み込み中・失敗の間その部品が出ないだけで、見せる中身を待たせていない。
      if (!path.endsWith("/visible")) for (const name of dataReads(value)) read.add(name);
      for (const name of [...statusReads(value), ...letStatuses(value, lets)]) shown.add(name);
      return;
    }
    if (Array.isArray(value)) {
      value.forEach((item, i) => visit(item, `${path}/${i}`, depth + 1, inScroll, lets));
      return;
    }
    if (!isObject(value)) return;
    const type = value.type;
    const inner = letNames(value).length > 0 ? [...lets, { names: value.let as JsonObject }] : lets;
    if (typeof type === "string" && path !== "") declare(value.data, path);
    if (type === "async" && typeof value.source === "string") shown.add(value.source);
    const vertical = isVertical(value);
    if ((type === "list" || type === "grid") && vertical && !inScroll) {
      const items = isObject(value.props) ? value.props.items : undefined;
      const sources = typeof items === "string" ? [...new Set([...dataReads(items), ...letSources(items, inner)])] : [];
      if (sources.length > 0 && (value.empty === undefined || value.empty === null)) {
        issues.push({
          path,
          kind: "empty",
          message: `${type} の items が data.${sources.join("・data.")} を読むが、empty が無い（0 件のとき画面が空になる）`,
        });
      }
    }
    const scrolls = inScroll || (vertical && typeof type === "string" && SCROLLERS.has(type));
    // コンポーネントの中身は、使う所がどれもスクロールの中なら、その中にあるものとして見る（まとめただけで知らせが増えないように）。
    for (const [key, child] of Object.entries(value)) visit(child as Json, `${path}/${escapeToken(key)}`, depth + 1, scrolls || (path === "/components" && scrolled.has(key)), typeof type === "string" && OUTER_KEYS.has(key) ? lets : inner);
  };
  visit(document, "", 0, false, []);
  for (const [name, path] of declared) {
    if (!read.has(name) || shown.has(name)) continue;
    issues.push({
      path,
      kind: "loading",
      message: `data.${name} を読むが、source が ${name} の async も、data.${name}.status・error を読む表示も無い（読み込み中・失敗が画面に出ない）`,
    });
  }
  return issues;
}
