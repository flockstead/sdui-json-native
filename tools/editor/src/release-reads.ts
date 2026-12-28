// 画面の式が読む state・data と、書く所・行き先を集めて、書かれていない state・無いデータソースを読む式と、書くだけで読まない state を見つける。
// 公開の前の検査（release-check.ts）の一部。React に触れない。

import { valueAt } from "./screen-links.ts";
import { isObject, type Json, type JsonObject, objectOf, visitValues } from "./json.ts";
import { isSingleNode, nodeDataMayBeVisible } from "./release-node-data.ts";
import { expressionsIn } from "./embedded-text.ts";
import { scopeReads } from "./expression.ts";

export interface Collected {
  /** 式が読む state・data のキーと場所。 */
  reads: Array<{ scope: "state" | "data"; key: string; path: string }>;
  /** setState・bind・scrollState が書く state の頭のキー。 */
  writes: Set<string>;
  /** 書く先の頭を式で組み立てる setState があるか。 */
  dynamicWrite: boolean;
  /** setState が書く state の頭のキーと、最初に書いた場所。 */
  sets: Map<string, string>;
  /** 入力の bind・scrollState が書く頭のキー（部品が値を読む）。 */
  bound: Set<string>;
  /** state を丸ごと・式の添字で読む式があるか（どのキーを読むか分からない）。 */
  wholeRead: boolean;
  /** ノードに書いたデータソースの名前。 */
  sources: Set<string>;
  /** 式でない route の navigate。 */
  navigations: Array<{ route: string; path: string; onResult: boolean }>;
  /** back で result を返すか。 */
  returnsResult: boolean;
}

/** `state.` を省いたパス（`a.b.0`・`fav.${id}`）の頭のキー。頭が式なら null。 */
function rootKey(path: string): string | null {
  const head = path.split(".")[0] ?? "";
  return head === "" || head.includes("${") ? null : head;
}

/** 文書の式が読むもの・書くもの・行き先を集める。 */
export function collect(document: Json): Collected {
  const out: Collected = { reads: [], writes: new Set(), dynamicWrite: false, sets: new Map(), bound: new Set(), wholeRead: false, sources: new Set(), navigations: [], returnsResult: false };
  visitValues(document, (value, path) => {
    if (typeof value === "string") {
      for (const source of expressionsIn(value)) {
        for (const read of scopeReads(source)) {
          if (read.key !== null) out.reads.push({ scope: read.scope, key: read.key, path });
          else if (read.scope === "state") out.wholeRead = true;
        }
      }
      return;
    }
    const type = value.type;
    if (type === "setState" && typeof value.path === "string") {
      const key = rootKey(value.path);
      if (key === null) out.dynamicWrite = true;
      else {
        out.writes.add(key);
        if (!out.sets.has(key)) out.sets.set(key, `${path}/path`);
      }
    }
    for (const name of ["bind", "scrollState"] as const) {
      const target = value[name];
      if (typeof target === "string") {
        const key = rootKey(target);
        if (key !== null) {
          out.writes.add(key);
          out.bound.add(key);
        }
      }
    }
    if (type === "navigate" && typeof value.route === "string" && !value.route.includes("${")) {
      out.navigations.push({ route: value.route, path: `${path}/route`, onResult: value.onResult !== undefined && value.onResult !== null });
    }
    if (type === "back" && value.result !== undefined && value.result !== null) out.returnsResult = true;
    // ノードに書いたデータソース（11.1 節）。画面の data は呼ぶ側で足す。
    if (typeof type === "string" && isObject(value.data)) for (const name of Object.keys(value.data)) out.sources.add(name);
  });
  return out;
}

const keysOf = (value: Json | undefined): string[] => (isObject(value) ? Object.keys(value) : []);

interface ReadIssue {
  path: string;
  kind: "state" | "data";
  message: string;
}

/** 画面のどこにも書かれていない state と、無い・ここからは見えないデータソースを読む式。 */
export function checkReads(document: Json, found: Collected): ReadIssue[] {
  const out: ReadIssue[] = [];
  const doc: JsonObject = objectOf(document);
  const stateKeys = new Set([...keysOf(doc.state), ...found.writes]);
  // ノード 1 つだけの画面のルートの data は、そのノードの data（子孫からだけ見える）。
  const screenData = new Set(isSingleNode(doc) ? [] : keysOf(doc.data));
  const dataKeys = new Set([...screenData, ...found.sources]);
  const reported = new Set<string>();
  for (const read of found.reads) {
    const once = `${read.scope}.${read.key}@${read.path}`;
    if (reported.has(once)) continue;
    if (read.scope === "state" && !found.dynamicWrite && !stateKeys.has(read.key)) {
      reported.add(once);
      out.push({ path: read.path, kind: "state", message: `state.${read.key} を読んでいるが、画面の state にも setState・bind・scrollState にも ${read.key} が無い（いつも null）` });
    } else if (read.scope === "data" && !dataKeys.has(read.key)) {
      reported.add(once);
      out.push({ path: read.path, kind: "data", message: `data.${read.key} を読んでいるが、その名前のデータソースが無い（いつも null）` });
    } else if (read.scope === "data" && !screenData.has(read.key) && !nodeDataMayBeVisible(document, read.path, read.key)) {
      reported.add(once);
      out.push({ path: read.path, kind: "data", message: `data.${read.key} を読んでいるが、ここからは見えない（ノードに書いた data は、そのノードの子孫からだけ読める。いつも null）` });
    }
  }
  return out;
}

/** 書くだけで読まない state（setState の綴り違い・使い忘れ）。入力の bind・scrollState は部品が読むので数えない。部品の束の読みも読みに数える。 */
export function checkUnreadWrites(document: Json, found: Collected, library: Collected | null): ReadIssue[] {
  if (found.wholeRead || library?.wholeRead === true) return [];
  const out: ReadIssue[] = [];
  const read = new Set([...found.reads, ...(library?.reads ?? [])].filter((r) => r.scope === "state").map((r) => r.key));
  for (const [key, path] of found.sets) {
    if (read.has(key) || found.bound.has(key)) continue;
    // `state.` を付けて書いたパス。checkLiterals が書き方を言う。
    const written = valueAt(document, path);
    if (key === "state" && typeof written === "string" && written.startsWith("state.")) continue;
    out.push({ path, kind: "state", message: `setState で state.${key} に書くが、画面の JSON のどこも ${key} を読まない（書いても何も変わらない）` });
  }
  return out;
}
