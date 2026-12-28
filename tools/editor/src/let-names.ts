// ノードの `let`（式に付けた名前。仕様 1.1 節「式に名前を付ける」）を、公開の前の検査とコンポーネントの書き換えが読む純粋な関数。React に触らない。
//
// `let.名前` は、付けたノードの props・イベント・`data` の request と、その子孫から読める。付けたノード自身の OUTER_KEYS からは
// 読めない（外側の範囲で評価する）。同じ名前は内側が優先する。部品（components）と名前付きのアクション（actions）の中からは、
// 使う所の名前は見えない。

import { isObject, type Json, type JsonObject } from "./json.ts";
import { keyReads, memberChains, readPaths } from "./expression-reads.ts";
import { letKeys } from "./let-order.ts";
import { LET_NAME } from "./screen-doc.ts";
import { expressionsIn } from "./embedded-text.ts";

/** 付けたノード自身のうち、外側の範囲で評価するキー（自分の `let` の名前は見えない。`let` の中の並べた名前どうしは別。let-order.ts）。 */
export const OUTER_KEYS: ReadonlySet<string> = new Set(["visible", "sticky", "swipeActions", "let"]);

/** [value]（ノード）が付けた名前。 */
export function letNames(value: Json | undefined): string[] {
  return isObject(value) && typeof value.type === "string" && isObject(value.let) ? Object.keys(value.let).filter((name) => LET_NAME.test(name)) : [];
}

/** 文字の中の式が読む `let.<名前>`（名前で引かない読み方は null）。同じものは 1 つ。 */
export function letReads(text: string): Array<string | null> {
  const out = new Set<string | null>();
  for (const source of expressionsIn(text)) {
    // `let` 丸ごと（後ろに `.名前` の無い読み方）は、並びとして返らない。
    if (keyReads(source, "let") === null) out.add(null);
    for (const { steps } of memberChains(source, ["let"])) {
      const first = steps[0];
      out.add(first && "key" in first ? first.key : null);
    }
  }
  return [...out];
}

/** [value]（ノードの木）の中の式が、木の外で付けた名前を読むか。名前で引かない読み方は、読むとみなす。 */
export function readsOuterLet(value: Json, known: ReadonlySet<string> = new Set(), depth = 0): boolean {
  if (depth > 256) return false;
  if (typeof value === "string") return value.includes("${") && letReads(value).some((name) => name === null || !known.has(name));
  if (Array.isArray(value)) return value.some((item) => readsOuterLet(item, known, depth + 1));
  if (!isObject(value)) return false;
  const own = letNames(value);
  const inner = own.length === 0 ? known : new Set([...known, ...own]);
  return Object.entries(value).some(([key, child]) => {
    if (key !== "let" || own.length === 0 || !isObject(child)) return readsOuterLet(child ?? null, OUTER_KEYS.has(key) ? known : inner, depth + 1);
    // 並べた名前は、ほかの値からなら読める（自分と同じ名前は外側を読む）。
    return Object.entries(child).some(([name, given]) => {
      const beside = letKeys(given ?? null) === null ? known : new Set([...known, ...own.filter((other) => other !== name)]);
      return readsOuterLet(given ?? null, beside, depth + 1);
    });
  });
}

/** [value]（ノードの木）のどこかで名前を付けているか。 */
export function definesLet(value: Json, depth = 0): boolean {
  if (depth > 256) return false;
  if (Array.isArray(value)) return value.some((item) => definesLet(item, depth + 1));
  return isObject(value) && (letNames(value).length > 0 || Object.values(value).some((child) => definesLet(child ?? null, depth + 1)));
}

/**
 * 読むパスのうち `let.<名前>` を、[nodes]（ノードと先祖）の `let` のその名前の式が読むパスに開いて足す（外側の `let` を読む式も開く）。
 * 同じ名前が何度もあればどれも開く（多めに「たどらない値を読む」とみなし、間違った指摘を出さない）。両実装の throughLets と同じ。
 */
export function throughLets(paths: readonly string[], nodes: ReadonlyArray<{ readonly names: JsonObject | null }>): string[] {
  const out = new Set(paths);
  // Set は、回している間に足したものも順に回る。
  for (const path of out) {
    const found = /^let(?:$|\[|\.([^.[]*))/.exec(path);
    if (found === null) continue;
    // 名前で引かない読み方（`let`・`let[式]`）は、どの名前も読むとみなす。
    const name = found[1];
    for (const node of nodes) {
      for (const [key, value] of Object.entries(node.names ?? {})) if (name === undefined || key === name) for (const read of readPaths(value ?? null)) out.add(read);
    }
  }
  return [...out];
}
