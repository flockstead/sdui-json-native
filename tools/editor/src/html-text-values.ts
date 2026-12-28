// `html` の見本（html-text.ts）が読む属性の値（URL・整数・大きさ・揃え）。コアの `SduiHtmlValues` を写したもの。React に触れない。

import { isWhite, lower } from "./html-text-scanner.ts";

export type HtmlAlign = "start" | "center" | "end";

/** URL の前後の空白と、中のタブ・改行を外す（ブラウザと同じ）。`//` で始まれば `https:` を足す。 */
export function address(text: string): string {
  // 長い空白でも後戻りしないように、手で外す。
  let from = 0;
  let to = text.length;
  while (from < to && text.charCodeAt(from) <= 0x20) from++;
  while (to > from && text.charCodeAt(to - 1) <= 0x20) to--;
  const url = text.slice(from, to).replace(/[\t\n\r]/g, "");
  return url.startsWith("//") ? `https:${url}` : url;
}

/** `href`。空・スクリプトを動かす URL はリンクにしない。 */
export function linkOf(href: string | undefined): string | undefined {
  if (href === undefined) return undefined;
  const url = address(href);
  const scheme = url.includes(":") ? lower(url.slice(0, url.indexOf(":"))) : "";
  return url === "" || scheme === "javascript" || scheme === "vbscript" || scheme === "data" ? undefined : url;
}

/** `start`・`value` の整数（後ろの文字は捨てる）。読めない・10 桁以上は null。 */
export function integer(text: string | undefined): number | null {
  const digits = /^[ \t\n\r\f]*([-+]?)(\d+)/.exec(text ?? "");
  if (digits === null || (digits[2] ?? "").length > 9) return null;
  const n = Number(digits[2]);
  return digits[1] === "-" && n !== 0 ? -n : n;
}

/** `style` の `width: 100px` のように、px で書いた大きさ（小数は切り捨て）。無い・px でなければ null。 */
export function stylePixels(style: string | undefined, name: string): number | null {
  for (const declaration of (style ?? "").split(";")) {
    const at = declaration.indexOf(":");
    if (at < 0 || lower(trimmed(declaration.slice(0, at))) !== name) continue;
    const value = trimmed(declaration.slice(at + 1));
    const n = lower(value.slice(-2)) === "px" ? pixels(value) : null;
    if (n !== null) return n;
  }
  return null;
}

/** マス・`tr` の横の揃え（`style` の `text-align`、無ければ `align`）。読めなければ null。 */
export function alignOf(attributes: ReadonlyMap<string, string>): HtmlAlign | null {
  // CSS と同じく、後に書いたものが勝つ。
  for (const declaration of (attributes.get("style") ?? "").split(";").reverse()) {
    const at = declaration.indexOf(":");
    const align = at >= 0 && lower(trimmed(declaration.slice(0, at))) === "text-align" ? alignNamed(declaration.slice(at + 1)) : null;
    if (align !== null) return align;
  }
  return alignNamed(attributes.get("align") ?? "");
}

function alignNamed(text: string): HtmlAlign | null {
  // 後ろの `!important` は捨てる。
  switch (/^[a-z]*/.exec(lower(trimmed(text)))?.[0]) {
    case "left":
    case "start":
    case "justify":
      return "start";
    case "center":
      return "center";
    case "right":
    case "end":
      return "end";
    default:
      return null;
  }
}

/** 前後の空白（HTML の空白だけ）を外す。 */
export function trimmed(text: string): string {
  let from = 0;
  let to = text.length;
  while (from < to && isWhite(text[from])) from++;
  while (to > from && isWhite(text[to - 1])) to--;
  return text.slice(from, to);
}

/** `width`・`height` の px。`50%` は読まない。読めない・6 桁以上は null。 */
export function pixels(text: string | undefined): number | null {
  const s = trimmed(text ?? "");
  const digits = /^\d+/.exec(s)?.[0] ?? "";
  if (digits === "" || digits.length > 5 || s.endsWith("%")) return null;
  return Number(digits);
}
