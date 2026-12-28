// 値の大きさ（入れ子の深さ・値の数・文字列の長さの合計）と上限。両実装の SduiStateLimits と同じ。React に触らない。

import { isObject, type Json } from "./json.ts";

/** setState が書いた後の state の上限（仕様 9 節。両実装の SduiStateLimits）。 */
export const MAX_STATE_DEPTH = 512;
export const MAX_STATE_VALUES = 100_000;
export const MAX_STATE_STRING_LENGTH = 1_000_000;

export type Size = { depth: number; values: number; length: number };

/** 値の大きさ。上限を超えていれば null。 */
export function measure(value: Json): Size | null {
  let depth = 0;
  let values = 0;
  let length = 0;
  const walk = (v: Json, enclosing: number): boolean => {
    values++;
    if (values > MAX_STATE_VALUES) return false;
    if (typeof v === "string") {
      length += v.length;
      return length <= MAX_STATE_STRING_LENGTH;
    }
    if (Array.isArray(v) || isObject(v)) {
      if (enclosing + 1 > MAX_STATE_DEPTH) return false;
      depth = Math.max(depth, enclosing + 1);
      for (const child of Array.isArray(v) ? v : Object.values(v)) if (!walk(child, enclosing + 1)) return false;
    }
    return true;
  };
  return walk(value, 0) ? { depth, values, length } : null;
}
