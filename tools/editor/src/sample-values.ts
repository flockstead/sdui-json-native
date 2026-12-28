// 見本の応答の値の候補（どれかの形になりうるもの）を、式の読む並びに沿って下る。

import type { ChainStep } from "./expression-reads.ts";
import { isObject, type Json } from "./json.ts";

/** 候補の数の上限（list の項目の上限と同じ）。超えたら形を決めない。 */
export const MAX_CANDIDATES = 10000;

export const typeName = (value: Json): string =>
  value === null ? "null" : Array.isArray(value) ? "配列" : isObject(value) ? "オブジェクト" : typeof value === "string" ? "文字列" : typeof value === "number" ? "数値" : "真偽値";

export const stepText = (step: NonNullable<ChainStep>): string =>
  "index" in step ? `[${step.index}]` : step.dotted ? `.${step.key}` : `['${step.key}']`;

/**
 * 見本の値の候補（配列の項目を重ねたもの）を並びに沿って下る。読めない所があれば message、
 * 形を決めない所（null・空の配列・空のオブジェクトを式のキーで引く所）に来たら values は null、最後まで下れたら最後の候補を返す。
 */
export function descend(start: Json[], steps: readonly ChainStep[], label: string): { values: Json[] | null; message?: string } {
  let values = start;
  let text = label;
  for (const step of steps) {
    if (values.some((v) => v === null)) return { values: null };
    if (step === null) {
      // 式のキー（`days[state.date]`）：どのキーで引くか分からないので、見本のそのオブジェクトの全部の値（配列なら全部の項目）を
      // 候補にして先を確かめる。キーが無いことは見本からは言えないので知らせない。配列・オブジェクトでない値・空なら形を決めない。
      const next: Json[] = [];
      for (const value of values) {
        if (Array.isArray(value)) next.push(...value);
        else if (isObject(value)) next.push(...Object.values(value).map((v) => v ?? null));
        else return { values: null };
      }
      if (next.length === 0 || next.length > MAX_CANDIDATES) return { values: null };
      values = next;
      text += "[…]";
      continue;
    }
    const next: Json[] = [];
    let open = false;
    const wrong = new Set<string>();
    for (const value of values) {
      if (Array.isArray(value)) {
        const index = "index" in step ? step.index : step.dotted && /^(0|[1-9][0-9]*)$/.test(step.key) ? Number(step.key) : -1;
        if (index >= 0 && Number.isInteger(index)) {
          if (value.length === 0) open = true;
          for (const element of value) next.push(element);
        } else wrong.add("配列");
      } else if (isObject(value) && !("index" in step)) {
        if (Object.hasOwn(value, step.key)) next.push(value[step.key] ?? null);
      } else wrong.add(typeName(value));
    }
    // 候補が多すぎるなら形を決めない（大きな見本で止まらないため。list の項目の上限と同じ）。
    if (next.length > MAX_CANDIDATES) return { values: null };
    if (next.length === 0) {
      if (open) return { values: null };
      const where = `${text}${stepText(step)}`;
      if (wrong.size > 0) return { values: null, message: `${text} は見本の応答では${[...wrong].join("・")}で、${where} は読めない（null になる）` };
      return { values: null, message: `${where} が見本の応答に無い（null になる）` };
    }
    values = next;
    text += stepText(step);
  }
  return { values };
}

/** `list` の `key`・`section`、`paging` の `items`・`cursor`・`hasMore` のような、点で区切ったパス（`sku.code`）の並び。 */
export const dottedSteps = (path: string): ChainStep[] => path.split(".").map((key) => ({ key, dotted: true }));

/** 見本の候補を足す。形が分からない（null）か、多すぎれば、その名前は見ない（null）。 */
export function addSamples(into: Map<string, Json[] | null>, key: string, values: readonly Json[] | null): void {
  const before = into.get(key);
  if (before === null || values === null || (before?.length ?? 0) + values.length > MAX_CANDIDATES) into.set(key, null);
  else into.set(key, [...(before ?? []), ...values]);
}
