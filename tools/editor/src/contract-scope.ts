// 契約の見本で、式の名前（data・item・args・let・result・state）が取りうる値の候補を引く。決まりは release-data.ts の頭。

import type { StateSamples } from "./contract-state.ts";
import { type DataContract, errorsFor, sampleFor } from "./data-contract.ts";
import { segments } from "./embedded-text.ts";
import { arrayChains, type ChainStep } from "./expression-reads.ts";
import { isObject, type Json } from "./json.ts";
import { descend, stepText } from "./sample-values.ts";

/** 部品の args の名前 → 渡る値の見本の候補（どれかの使う所で形が分からなければ null）。 */
export type ArgSamples = Map<string, Json[] | null>;

/** その場所の式から見える名前と、見本の候補。部品の中は item が見えず args が見える。 */
export interface Scope {
  /** データの名前 → 見本（契約が無ければ undefined。ノードの data が外の同じ名前を隠す）。 */
  data: ReadonlyMap<string, Json | undefined>;
  /** データの名前 → 失敗の見本の data（契約の errors。無ければ undefined）。 */
  failures: ReadonlyMap<string, Json[] | undefined>;
  item: Json[] | null;
  args: ArgSamples | null;
  /** ノードの let で付けた名前 → 見本の候補（形の分からないものは null。1.1 節）。 */
  names: ReadonlyMap<string, Json[] | null>;
  /** request アクションの onFailure の中の result.error.data の候補（ほかの所では null）。 */
  result: Json[] | null;
  /** request アクションの onSuccess の中の result の候補（ほかの所では null）。 */
  success: Json[] | null;
}

export const EMPTY_SCOPE: Scope = { data: new Map(), failures: new Map(), item: null, args: null, names: new Map(), result: null, success: null };

/** 画面・ノードの data を足した範囲。 */
export function withData(scope: Scope, data: Json | undefined, contract: DataContract): Scope {
  if (!isObject(data)) return scope;
  const names = new Map(scope.data);
  const failures = new Map(scope.failures);
  for (const [name, source] of Object.entries(data)) {
    names.set(name, sampleFor(source as Json, contract));
    failures.set(name, isObject(source) ? errorsFor(source.request, contract) : undefined);
  }
  return { ...scope, data: names, failures };
}

/** 見本を引く根（state は setState で見本の値を入れたパスだけなので別）。 */
export const ROOTS: readonly string[] = ["data", "item", "args", "let", "result"];

/** 式の並び・値から、見本の候補を引く。 */
export class SampleReader {
  private readonly state: StateSamples;

  constructor(state: StateSamples) {
    this.state = state;
  }

  /** 並び 1 つが読む見本の候補。形を決めない・見ないなら null（message は読めない所）。 */
  resolve(root: string, steps: readonly ChainStep[], scope: Scope): { values: Json[] | null; message?: string } {
    if (root === "state") {
      const found = this.state.find(steps);
      if (found === null) return { values: null };
      const label = `state.${found.path.join(".")}`;
      const result = descend(found.values, steps.slice(found.path.length), label);
      return result.message ? { ...result, message: `${result.message.replace(/）$/, "")}。${label} は setState で入れる値の見本から）` } : result;
    }
    if (root === "item") return scope.item === null ? { values: null } : descend(scope.item, steps, "item");
    if (root === "args") {
      const [name, ...rest] = steps;
      if (scope.args === null || !name || !("key" in name)) return { values: null };
      const values = scope.args.get(name.key);
      return values === undefined || values === null ? { values: null } : descend(values, rest, `args${stepText(name)}`);
    }
    if (root === "let") {
      const [name, ...rest] = steps;
      const values = name && "key" in name ? scope.names.get(name.key) : undefined;
      return values === undefined || values === null || !name ? { values: null } : descend(values, rest, `let${stepText(name)}`);
    }
    if (root === "result") {
      if (scope.success !== null) return descend(scope.success, steps, "result");
      // request アクションの onFailure の result.error.data.…（契約の失敗の見本）だけを見る。
      const [error, data, ...tail] = steps;
      if (scope.result === null || !error || !("key" in error) || error.key !== "error" || !data || !("key" in data) || data.key !== "data") return { values: null };
      return descend(scope.result, tail, "result.error.data");
    }
    const [name, value, ...rest] = steps;
    if (!name || !("key" in name) || !scope.data.has(name.key)) return { values: null };
    if (value && "key" in value && value.key === "error") {
      // data.<名前>.error.data.…（契約の失敗の見本）。
      const failures = scope.failures.get(name.key);
      const [data, ...tail] = rest;
      if (failures === undefined || !data || !("key" in data) || data.key !== "data") return { values: null };
      return descend(failures, tail, `data.${name.key}.error.data`);
    }
    const sample = scope.data.get(name.key);
    if (sample === undefined || !value || !("key" in value) || value.key !== "value") return { values: null };
    return descend([sample], rest, `data.${name.key}.value`);
  }

  /** 値 1 つ（式 1 つの文字か定数）が取りうる見本の候補。式で形が分からなければ null。 */
  valueSamples(value: Json | undefined, scope: Scope): Json[] | null {
    if (value === undefined) return null;
    if (typeof value !== "string") return [value];
    if (!value.includes("${")) return [value];
    const parts = segments(value);
    const only = parts.length === 1 ? parts[0] : undefined;
    if (!only || only.kind !== "expression") return null;
    const chains = arrayChains(only.source, ROOTS);
    if (chains === null) return null;
    const out: Json[] = [];
    for (const chain of chains) {
      const { values } = this.resolve(chain.root, chain.steps, scope);
      if (values === null) return null;
      // 出し分け・つなぐ配列のうち、見本が空のものは項目の形が分からない。ほかの配列の形だけで決めない。
      if (chains.length > 1 && values.length > 0 && values.every((v) => Array.isArray(v) && v.length === 0)) return null;
      out.push(...values);
    }
    return out;
  }
}
