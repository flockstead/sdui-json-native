// 公開の前の検査のうち、開いた画面が返さない結果のキーを読む onResult を見つける（release-check.ts から呼ぶ）。React・D1 に触れない純粋な関数。
//
// `navigate` の `onResult` は、開いた画面が `back` の `result` で返した値を一時スコープの `result` で読む（仕様 1.5 節）。開いた画面の
// どの `back` の `result` にも無いキーを `result.<キー>` で読むと、その値はいつも null（綴り違い・返し忘れ・消した値）。
// - 行き先が式の navigate と、開いた画面の `result` のどれかがオブジェクトでない（式 1 つで返す。中のキーが分からない）ものは見ない。
// - `onResult` の中の request・custom の `onSuccess`・`onFailure`、入れ子の navigate の `onResult` は、別の `result` を読むので見ない。
// - 部品の束の部品が result 付きの back を持つときは、どの画面の部品か決めきれないので全部見ない。
// - result 付きの back が無い画面は、別の検査（捨てられる結果・走らない onResult）が知らせる。

import { isObject, type Json, visitObjects, visitValues } from "./json.ts";
import { expressionsIn } from "./embedded-text.ts";
import { memberChains } from "./expression-reads.ts";

export interface ResultIssue {
  /** onResult を書いた画面。 */
  screen: string;
  path: string;
  message: string;
}

/** 別の `result` を一時スコープに置くキー。 */
const OTHER_RESULT = new Set(["onSuccess", "onFailure", "onResult"]);

/** 画面が back で返す result のキー。オブジェクトでない result が 1 つでもあれば null。result 付きの back が無ければ空の組。 */
function resultKeys(document: Json): Set<string> | null {
  const keys = new Set<string>();
  let unknown = false;
  visitObjects(document, (value) => {
    if (value.type !== "back" || value.result === undefined || value.result === null) return;
    if (isObject(value.result)) for (const key of Object.keys(value.result)) keys.add(key);
    else unknown = true;
  });
  return unknown ? null : keys;
}

/** onResult の中で result.<キー> を読む所（キー → 最初の場所）。丸ごと・式の添字で読むなら whole。 */
function resultReads(within: Json, at: string): { keys: Map<string, string>; whole: boolean } {
  const out = { keys: new Map<string, string>(), whole: false };
  visitValues(within, (value, path) => {
    if (typeof value !== "string") return;
    for (const source of expressionsIn(value)) {
      for (const chain of memberChains(source, ["result"])) {
        const [first] = chain.steps;
        if (first === undefined || first === null || !("key" in first)) out.whole = true;
        else if (!out.keys.has(first.key)) out.keys.set(first.key, path);
      }
    }
  }, (key) => !OTHER_RESULT.has(key), at);
  return out;
}

/** 組の画面の navigate の onResult が、開いた画面の返さない result のキーを読む所。 */
export function checkResultKeys(screens: ReadonlyArray<{ name: string; document: Json }>, library: Json | null = null): ResultIssue[] {
  if (library !== null && (resultKeys(library)?.size ?? 1) > 0) return [];
  const returns = new Map(screens.map((s) => [s.name, resultKeys(s.document)]));
  const issues: ResultIssue[] = [];
  for (const screen of screens) {
    visitObjects(screen.document, (value, path) => {
      if (value.type === "navigate" && typeof value.route === "string" && value.onResult !== undefined && value.onResult !== null) {
        const keys = returns.get(value.route);
        if (keys !== undefined && keys !== null && keys.size > 0) {
          const reads = resultReads(value.onResult as Json, `${path}/onResult`);
          if (!reads.whole) {
            for (const [key, at] of reads.keys) {
              if (keys.has(key)) continue;
              issues.push({ screen: screen.name, path: at, message: `onResult が result.${key} を読むが、${value.route} の back はどれも result に ${key} を返さない（いつも null）` });
            }
          }
        }
      }
    });
  }
  return issues;
}
