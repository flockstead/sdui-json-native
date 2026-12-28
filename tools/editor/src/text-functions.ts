// 式の組み込みの文字の関数のうち、長いもの（substring・replace・encodeURL・halfwidth）。expression-functions.ts が呼ぶ。React に触れない。

import { sliced } from "./array-functions.ts";
import type { Json } from "./json.ts";

/** 文字や複数の `${}` をつないで作る文字列の長さの上限（UTF-16 の単位。両実装の SduiTemplate.MAX_LENGTH。5.5 節）。 */
export const MAX_TEXT_LENGTH = 1_000_000;

/** substring(s, from, to?)：コードポイントで数えた部分（slice の文字版）。負の添字は末尾から、範囲の外は端に収める。 */
export function substring(args: Json[]): Json {
  if (args.length !== 2 && args.length !== 3) return null;
  const s = args[0];
  return typeof s === "string" ? (sliced([...s], args)?.join("") ?? null) : null;
}

/**
 * `replace(s, a, b)`（5.4 節）：s の中の a を、前から重ならずに全部 b に置き換える（UTF-16 のコード単位で比べ、正規化しない）。
 * 引数が 3 つの文字列でなければ null、a が空なら s のまま。結果が MAX_TEXT_LENGTH（UTF-16）を超えるなら undefined（呼ぶ側が報告する）。
 */
export function replaceText(args: Json[]): Json | undefined {
  const [s, a, b] = args;
  if (args.length !== 3 || typeof s !== "string" || typeof a !== "string" || typeof b !== "string") return null;
  if (a === "") return s;
  let out = "";
  let i = 0;
  for (;;) {
    const j = s.indexOf(a, i);
    if (j < 0) break;
    if (out.length + (j - i) + b.length > MAX_TEXT_LENGTH) return undefined;
    out += s.slice(i, j) + b;
    i = j + a.length;
  }
  if (out.length + (s.length - i) > MAX_TEXT_LENGTH) return undefined;
  return out + s.slice(i);
}

/** `halfwidth(s)`: 全角の英数字・記号（U+FF01〜U+FF5E）と全角スペース（U+3000）を、対応する ASCII の文字にする。 */
export function halfwidth(args: Json[]): Json {
  const [s] = args;
  if (args.length !== 1 || typeof s !== "string") return null;
  return s.replace(/[\uFF01-\uFF5E]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).replaceAll("\u3000", " ");
}

/**
 * `encodeURL(x)`（5.4 節）：URL の一部に入れられる形（encodeURIComponent と同じ。組になっていないサロゲートは U+FFFD）。数・bool は [embed] で
 * 文字にしてから、ほかは null。結果が MAX_TEXT_LENGTH を超えるなら undefined（呼ぶ側が報告する）。
 */
export function encodeURL(args: Json[], embed: (value: Json) => string): Json | undefined {
  const value = args[0] ?? null;
  if (args.length !== 1 || value === null || typeof value === "object") return null;
  const out = encodeURIComponent(embed(value).replace(/\p{Surrogate}/gu, "\ufffd"));
  return out.length > MAX_TEXT_LENGTH ? undefined : out;
}
