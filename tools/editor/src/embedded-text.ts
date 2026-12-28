// 文字列の中の `${式}` の切り出しと、値を文字に埋め込む形（仕様の 3 節）。React に触れない。

import { isObject, type Json } from "./json.ts";

/** 文字列を、文字と `${式}` の並びに分けたもの（3 節）。 */
export type Segment = { kind: "text"; text: string } | { kind: "expression"; source: string };

/**
 * 左から読む。`$${` は `${` という文字。`${` の後、文字列リテラル（'…'。\' を含む）の外にある最初の `}` までを式とする。
 * 閉じていなければ、`${` から後ろをそのまま文字として残す。
 */
export function segments(value: string): Segment[] {
  return scanSegments(value).parts;
}

/** 文字列の中の式（`${}` の中身）を、書いた順に。 */
export function expressionsIn(value: string): string[] {
  if (!value.includes("${")) return [];
  return segments(value).flatMap((part) => (part.kind === "expression" ? [part.source] : []));
}

/** 閉じていない `${` があるか（3 節。両実装は文字のまま残して `expressionSyntax` を報告する）。 */
export function hasUnclosedExpression(value: string): boolean {
  return scanSegments(value).unclosed;
}

export function scanSegments(value: string): { parts: Segment[]; unclosed: boolean } {
  const out: Segment[] = [];
  let unclosed = false;
  let text = "";
  let i = 0;
  while (i < value.length) {
    if (value.startsWith("$${", i)) {
      text += "${";
      i += 3;
      continue;
    }
    if (value.startsWith("${", i)) {
      let j = i + 2;
      let quoted = false;
      while (j < value.length) {
        const c = value[j];
        if (quoted && c === "\\") j++;
        else if (c === "'") quoted = !quoted;
        else if (!quoted && c === "}") break;
        j++;
      }
      if (j >= value.length) {
        text += value.slice(i);
        unclosed = true;
        break;
      }
      if (text !== "") out.push({ kind: "text", text });
      text = "";
      out.push({ kind: "expression", source: value.slice(i + 2, j) });
      i = j + 1;
      continue;
    }
    text += value[i];
    i++;
  }
  if (text !== "") out.push({ kind: "text", text });
  return { parts: out, unclosed };
}

/** 正規化した JSON（キーを UTF-16 の順に並べ、空白なし）。JS は整数に見えるキーを先に並べるので、自前で組む。 */
export function canonical(value: Json): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (isObject(value)) {
    const keys = Object.keys(value).sort((x, y) => (x < y ? -1 : x > y ? 1 : 0));
    return `{${keys.map((k) => `${JSON.stringify(k)}:${canonical(value[k] as Json)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

/** 3 節の埋め込みの形（null は空、配列・オブジェクトは正規化した JSON）。 */
export function embedText(value: Json): string {
  if (value === null) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return canonical(value);
}
