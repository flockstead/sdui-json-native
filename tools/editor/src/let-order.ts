// ノードの `let` に並べた名前どうしの読み方（仕様 1.1 節「式に名前を付ける」）。両実装の SduiLet と同じ判定で、
// 画面のテスト・状態をたどる検査・見本の描画・公開の前の検査が使う。React に触らない純粋な関数。

import { isObject, type Json, type JsonObject } from "./json.ts";
import { MAX_STATE_STRING_LENGTH, MAX_STATE_VALUES, measure } from "./state-size.ts";
import { keyReads } from "./expression-reads.ts";
import { expressionsIn } from "./embedded-text.ts";

/** 値の中の式が読む `let` の名前。`let` を丸ごと読む・式で引く（`let[state.k]`）所があれば null（並べた名前を見ない）。 */
export function letKeys(value: Json): Set<string> | null {
  const out = new Set<string>();
  const visit = (at: Json): boolean => {
    if (typeof at === "string") {
      if (!at.includes("${")) return true;
      for (const source of expressionsIn(at)) {
        const keys = keyReads(source, "let");
        if (keys === null) return false;
        for (const key of keys) out.add(key);
      }
      return true;
    }
    if (Array.isArray(at)) return at.every(visit);
    return !isObject(at) || Object.values(at).every((child) => visit(child ?? null));
  };
  return visit(value) ? out : null;
}

/** 並べた名前の読み方：名前ごとの読む並べた名前（読まない名前は入れない）・評価する順・互いに読み合っていて順が決まらない名前。 */
export interface LetPlan {
  readonly siblings: ReadonlyMap<string, readonly string[]>;
  readonly order: readonly string[];
  readonly stuck: readonly string[];
  /** `let` を何か 1 つでも読む値の名前（大きさの上限を付ける）。 */
  readonly bounded: ReadonlySet<string>;
}

/** [names] の評価の順。読まれる名前から先にする。自分と同じ名前は外側の値なので待たない（両実装の SduiLetNames と同じ）。 */
export function letPlan(names: JsonObject): LetPlan {
  const siblings = new Map<string, string[]>();
  const left = new Map<string, number>();
  const readers = new Map<string, string[]>();
  const bounded = new Set<string>();
  const all = Object.keys(names).sort();
  for (const name of all) {
    const keys = letKeys(names[name] ?? null);
    if (keys === null || keys.size > 0) bounded.add(name);
    const beside = [...(keys ?? [])].filter((key) => key !== name && Object.hasOwn(names, key)).sort();
    if (beside.length === 0) continue;
    siblings.set(name, beside);
    left.set(name, beside.length);
    for (const key of beside) {
      const found = readers.get(key);
      if (found === undefined) readers.set(key, [name]);
      else found.push(name);
    }
  }
  const order = all.filter((name) => !siblings.has(name));
  // 配列は、回している間に足したものも順に回る。
  for (const name of order) {
    for (const reader of readers.get(name) ?? []) {
      const rest = (left.get(reader) ?? 0) - 1;
      left.set(reader, rest);
      if (rest === 0) order.push(reader);
    }
  }
  const settled = new Set(order);
  return { siblings, order, stuck: all.filter((name) => !settled.has(name)), bounded };
}

/**
 * 並べた名前 [names] を、読まれる方から先に [evaluate] する。`seen` は、その値が読む並べた名前の値（読まない値なら null）、`bounded` は
 * `let` を何か 1 つでも読む値か（大きさの上限を付ける）。
 * 互いに読み合う名前と、それを読む名前は、最後に、互いの値を [unknown] として評価する。
 */
export function settleLet<T>(names: JsonObject, unknown: T, evaluate: (name: string, value: Json, seen: ReadonlyMap<string, T> | null, bounded: boolean) => T): Map<string, T> {
  const { siblings, order, stuck, bounded } = letPlan(names);
  const settled = new Map<string, T>();
  const run = (name: string): T => {
    const beside = siblings.get(name);
    const seen = beside === undefined ? null : new Map(beside.map((key) => [key, settled.has(key) ? (settled.get(key) as T) : unknown] as const));
    return evaluate(name, names[name] ?? null, seen, bounded.has(name));
  };
  for (const name of order) settled.set(name, run(name));
  const last = stuck.map((name) => [name, run(name)] as const);
  for (const [name, value] of last) settled.set(name, value);
  return settled;
}

/**
 * `let` を読む値の大きさの上限（仕様 1.1 節）。つなぐ・重ねると深さも大きさも際限なく増えるので、1 つずつと合計を止める。返す関数は、
 * 値が収まれば足して true、超えれば足さずに false（両実装の SduiStateLimits.Total と同じ）。
 */
export function letBudget(): (value: Json) => boolean {
  let values = 0;
  let length = 0;
  return (value) => {
    const size = measure(value);
    if (size === null || values + size.values > MAX_STATE_VALUES || length + size.length > MAX_STATE_STRING_LENGTH) return false;
    values += size.values;
    length += size.length;
    return true;
  };
}
