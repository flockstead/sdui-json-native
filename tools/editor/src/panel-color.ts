// 右のパネル（デザイン）の色の値と欄の行き来。React に触れない。

import { isExpression, type Json } from "./json.ts";

/** 色の欄に書ける値か（#RGB・#RGBA・#RRGGBB・#RRGGBBAA・@color/名前・式。スキーマの colorValue）。打ちかけの「#2E」などは手元に持ったまま書かない。 */
export function isColor(value: Json | undefined): boolean {
  if (typeof value !== "string") return false;
  return /^#(?:[0-9A-Fa-f]{3}|[0-9A-Fa-f]{4}|[0-9A-Fa-f]{6}|[0-9A-Fa-f]{8})$/.test(value) || /^@color\/[\s\S]+/.test(value) || isExpression(value);
}

/**
 * 色の欄に打った・貼った文字を、書ける色にする。前後の空白・全角・`#` の無い 6 桁か 8 桁（デザインツールから写すと付かない）・`rgb(211, 47, 47)` を読む。
 * 読めなければ打ったまま返す（`#` の無い 3・4 桁は、6 桁を打っている途中と見分けられないので読まない）。
 */
export function typedColor(text: string): string {
  if (isColor(text)) return text;
  const plain = text.normalize("NFKC").trim();
  if (/^(?:[0-9A-Fa-f]{6}|[0-9A-Fa-f]{8})$/.test(plain)) return `#${plain}`;
  if (isColor(plain)) return plain;
  const parts = /^rgba?\(\s*(\d{1,3})[\s,]+(\d{1,3})[\s,]+(\d{1,3})(?:\s*[,/]\s*(\d*\.?\d+)(%?))?\s*\)$/i.exec(plain);
  if (parts === null) return text;
  const alpha = parts[4] === undefined ? 255 : Math.round((Number(parts[4]) / (parts[5] === "%" ? 100 : 1)) * 255);
  const bytes = [...parts.slice(1, 4).map(Number), ...(alpha === 255 ? [] : [alpha])];
  return bytes.every((byte) => byte <= 255) ? `#${bytes.map((byte) => byte.toString(16).padStart(2, "0").toUpperCase()).join("")}` : text;
}

/** 色の番号・テーマの色の名前を打っている途中か（「#D3」「D3」「@col」）。この間は、使えないと知らせない。 */
export const isHalfColor = (text: string): boolean => /^#?[0-9A-Fa-f]{0,7}$/.test(text) || "@color/".startsWith(text);

/** 色の欄に打った、読めない文字の知らせ。読める文字と、打っている途中（[writing]）の書きかけの番号は null。 */
export const colorProblem = (text: string, writing = true): string | null =>
  text === "" || isColor(typedColor(text)) || (writing && isHalfColor(text)) ? null : "この書き方の色は使えません（まだ変わっていません）。左の四角を押して選ぶか、#D32F2F のように書いてください。";

/** 色の選び器で選んだ #RRGGBB に、元の値の透明度（#RRGGBBAA・#RGBA の AA）を付け直す。 */
export function keepAlpha(picked: string, original: Json | undefined): string {
  const color = picked.toUpperCase();
  if (typeof original !== "string" || !/^#[0-9A-Fa-f]+$/.test(original)) return color;
  const hex = original.slice(1);
  if (hex.length === 8) return color + hex.slice(6).toUpperCase();
  if (hex.length === 4) return color + (hex.slice(3) + hex.slice(3)).toUpperCase();
  return color;
}

/** 色の欄の見本に使える 16 進（#RRGGBB）。読めなければ null（見本は斜線にする）。 */
export function swatchOf(value: Json | undefined): string | null {
  if (typeof value !== "string" || !/^#(?:[0-9A-Fa-f]{3}|[0-9A-Fa-f]{4}|[0-9A-Fa-f]{6}|[0-9A-Fa-f]{8})$/.test(value)) return null;
  const hex = value.slice(1);
  if (hex.length <= 4) return `#${[...hex.slice(0, 3)].map((c) => c + c).join("")}`.toUpperCase();
  return `#${hex.slice(0, 6)}`.toUpperCase();
}
