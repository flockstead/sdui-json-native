// 文字の見た目（大きさ・太さ・書体・行の高さ・飾り・装飾付きの文字）を CSS にする（仕様 13 節。キャンバスの枠の中で使う）。

import { CJK } from "./html-tables.ts";
import type { HtmlSpan } from "./html-text.ts";
import type { InlineSpan } from "./inline-markdown.ts";
import { isObject, type Json, type JsonObject } from "./json.ts";
import { minimumScaleOf } from "./preview-fit.ts";
import { CANVAS_FOREGROUND, type Platform } from "./preview-look.ts";
import { color, inkOf } from "./preview-paint.ts";
import { defined } from "./preview-style.ts";
import type { CSSProperties } from "react";

const WEIGHTS: Readonly<Record<string, number>> = {
  ultraLight: 100,
  thin: 200,
  light: 300,
  regular: 400,
  medium: 500,
  semibold: 600,
  bold: 700,
  heavy: 800,
  black: 900,
};

/** `fontWeight`（12 節）。名前（大文字小文字を区別する）か、100〜900 の 100 刻みの数。 */
export function fontWeightOf(value: Json | undefined): number | undefined {
  if (typeof value === "string") return Object.hasOwn(WEIGHTS, value) ? WEIGHTS[value] : undefined;
  return typeof value === "number" && Number.isInteger(value) && value >= 100 && value <= 900 && value % 100 === 0 ? value : undefined;
}

/** 文字の大きさ（0 より大きく 1000 以下）。 */
function fontSizeOf(value: Json | undefined): number | undefined {
  return typeof value === "number" && value > 0 && value <= 1000 ? value : undefined;
}

/** 文字の大きさの既定（13 節。iOS の本文と同じ）。 */
export const DEFAULT_FONT_SIZE = 17;

/**
 * `fontFamily`（12 節）の汎用の書体を CSS にする。`@font/名前` はアプリが登録する書体なので、同じ名前の書体を先頭に置き、
 * 標準の書体を代わりにする（エディタの画面がその書体を読み込んでいれば同じ書体で、無ければ標準の書体で描く）。
 */
const FAMILIES: Readonly<Record<string, string>> = {
  serif: 'ui-serif, "New York", "Noto Serif", Georgia, serif',
  monospace: 'ui-monospace, "SF Mono", "Droid Sans Mono", Menlo, monospace',
  rounded: 'ui-rounded, "SF Pro Rounded", system-ui, sans-serif',
};

export function fontFamilyOf(value: Json | undefined): string | undefined {
  if (typeof value !== "string") return undefined;
  const named = /^@font\/(.+)$/.exec(value)?.[1];
  // 名前は CSS の文字列に入れるので、引用符・バックスラッシュ・改行を含む名前は使わない（標準の書体で描く）。
  if (named !== undefined) return /^[^"\\\n\r]{1,256}$/.test(named) ? `"${named}", system-ui, sans-serif` : undefined;
  return Object.hasOwn(FAMILIES, value) ? FAMILIES[value] : undefined;
}

/** 見本で描く文字の本来の行の高さ（字の大きさの倍）。 */
const NATURAL_LINE_HEIGHT = 1.25;

/**
 * Android で、かな・漢字・全角の記号を含む文字の本来の行の高さ（字の大きさの倍）。Compose は代わりの書体（Noto Sans CJK）の高さまで
 * 行を広げるので、iOS（約 1.2 倍）より高い。同じに描くと、質問や手順の並ぶ画面が端末でキャンバスより長くなる。
 */
const ANDROID_CJK_LINE_HEIGHT = 1.448;

/**
 * 見本で描く文字 `line`（text・button の文字）の本来の行の高さ。`lineHeight` を書いた文字の 1 行目の上と最後の行の下は、
 * ブラウザの書体の高さまで詰める（textDetailsOf）ので、Android でも低いまま。
 */
function naturalLineHeight(line: string | undefined, platform: Platform): number {
  return platform === "android" && line !== undefined && CJK.test(line) ? ANDROID_CJK_LINE_HEIGHT : NATURAL_LINE_HEIGHT;
}

/** `lineHeight`（0 より大きく 1000 以下）・`letterSpacing`（-100 以上 100 以下）・`textDecoration` を CSS にする。 */
export function textDetailsOf(props: JsonObject, natural = NATURAL_LINE_HEIGHT): CSSProperties {
  const lineHeight = typeof props.lineHeight === "number" && props.lineHeight > 0 && props.lineHeight <= 1000 ? props.lineHeight : undefined;
  const spacing = typeof props.letterSpacing === "number" && Math.abs(props.letterSpacing) <= 100 ? props.letterSpacing : undefined;
  const decoration = props.textDecoration === "underline" ? "underline" : props.textDecoration === "strikethrough" ? "line-through" : undefined;
  return defined({
    fontFamily: fontFamilyOf(props.fontFamily),
    fontStyle: props.italic === true ? "italic" : undefined,
    // 書体の本来の行の高さ `natural` より小さい値は、本来の高さで止める（仕様 12 節。行が重ならない）。
    lineHeight: lineHeight !== undefined ? `max(${lineHeight}px, ${natural}em)` : undefined,
    // box でなければ、1 行目の上と最後の行の下には足さない（仕様 12 節の lineHeightMode。CSS の line-height はどの行にも効く）。
    ...(lineHeight !== undefined && props.lineHeightMode !== "box" ? { textBoxTrim: "trim-both", textBoxEdge: "text" } : {}),
    letterSpacing: spacing !== undefined ? `${spacing}px` : undefined,
    textDecoration: decoration,
  });
}

/**
 * 1 行に限る文字（`maxLines: 1`）を、折り返さずに 1 行で右の端を「…」にして出せるか。端末（SwiftUI の `lineLimit(1)`・Compose の
 * `maxLines = 1` と Ellipsis）は字の途中で切って「…」にするが、`-webkit-line-clamp` は語の切れ目で折り返してから 2 行目を隠すので、
 * 「ACME DEV ブログ」が「ACME DEV…」になる（端末は「ACME DEV ブ…」）。`line` は値を埋めた後に描く文字（text は部分をつないだもの、button は title）。
 * 行の区切りを含む文字は、折り返さない書き方だと区切りの後ろまで 1 行に並ぶので line-clamp のまま。
 */
function singleLine(line: string | undefined): boolean {
  return line !== undefined && !/[\n\r\v\f\u0085\u2028\u2029]/.test(line);
}

/**
 * 幅を数・テーマの名前で決めた部品か。折り返さない文字は中身の幅まで広がるので、決めていなければ親の幅（`maxWidth: 100%`）で抑えて
 * 「…」を出す。決めた幅は端末でもその幅のまま（親からはみ出す）なので抑えない。
 */
function fixedWidth(width: Json | undefined): boolean {
  return typeof width === "number" || (typeof width === "string" && width.startsWith("@"));
}

/** 文字を出す部品の文字のスタイル（13 節の既定: 17・明るい表示の黒・先頭揃え）。 */
export function textStyleOf(props: JsonObject, line?: string, platform: Platform = "ios"): CSSProperties {
  const natural = naturalLineHeight(line, platform);
  const maxLines = typeof props.maxLines === "number" && Number.isInteger(props.maxLines) && props.maxLines >= 1 && props.maxLines <= 1000 ? props.maxLines : undefined;
  return {
    color: inkOf(props.color) ?? CANVAS_FOREGROUND,
    fontSize: fontSizeOf(props.fontSize) ?? DEFAULT_FONT_SIZE,
    fontWeight: fontWeightOf(props.fontWeight) ?? 400,
    textAlign: props.textAlign === "center" ? "center" : props.textAlign === "end" ? "end" : "start",
    lineHeight: natural,
    whiteSpace: "pre-wrap",
    overflowWrap: "anywhere",
    // … なしで切る文字は、折り返しをそのままにして内側の枠（clipHeightOf）で行の数を切る。
    ...(clipHeightOf(props) !== undefined ? { ...(fixedWidth(props.width) ? {} : { maxWidth: "100%", minWidth: 0 }) } : maxLines === 1 && singleLine(line) ? { whiteSpace: "pre", overflow: "hidden", textOverflow: "ellipsis", ...(fixedWidth(props.width) ? {} : { maxWidth: "100%", minWidth: 0 }) } : maxLines !== undefined ? { display: "-webkit-box", WebkitBoxOrient: "vertical", WebkitLineClamp: maxLines, overflow: "hidden" } : {}),
    ...textDetailsOf(props, natural),
  };
}

/**
 * `textOverflow: "clip"`（12 節）で見せる高さ（内側の枠の maxHeight）。`maxLines` 行ぶんと、数で決めた `height` に丸ごと入る行の
 * 小さいほう（1 行は出す）。… で切る・行の数も高さも決めていない・縮める指定が効くなら `undefined`。
 */
export function clipHeightOf(props: JsonObject): string | undefined {
  const lines = props.maxLines;
  if (props.textOverflow !== "clip" || minimumScaleOf(props) !== undefined) return undefined;
  const limit = typeof lines === "number" && Number.isInteger(lines) && lines >= 1 && lines <= 1000 ? `${lines}lh` : undefined;
  if (typeof props.height !== "number") return limit;
  const whole = "max(1lh, round(down, 100%, 1lh))";
  return limit === undefined ? whole : `min(${limit}, ${whole})`;
}

/** 部分（`text` の `spans`）の数の上限（13.6 節）。超えた分は描かない。 */
export const MAX_SPANS = 1000;

/**
 * `text` の `spans`（13.6 節）を、描く部分の並びにする。配列でなければ `null`（`text` を描く）。オブジェクトでない要素は飛ばし、
 * 1000 個を超えた分は捨てる。リンクの部分の色は、最初のリンクの部分の `color`（無ければノードの文字の色）にそろえる。
 */
export function spansOf(props: JsonObject): { text: Json | undefined; style: CSSProperties }[] | null {
  if (!Array.isArray(props.spans)) return null;
  const spans = props.spans.slice(0, MAX_SPANS).filter(isObject);
  const isLink = (span: JsonObject) => span.link !== undefined && span.link !== null;
  const firstLink = spans.find(isLink);
  const linkColor = firstLink === undefined ? undefined : color(firstLink.color);
  return spans.map((span) => ({
    text: span.text,
    style: defined({
      fontSize: fontSizeOf(span.fontSize),
      fontWeight: fontWeightOf(span.fontWeight),
      color: isLink(span) ? linkColor : color(span.color),
      backgroundColor: color(span.backgroundColor),
      fontStyle: span.italic === true ? "italic" : span.italic === false ? "normal" : undefined,
      fontFamily: fontFamilyOf(span.fontFamily),
      // CSS の線は子で消せないので、spans のときは外の枠に線を付けず（ScreenPreview）、部分ごとに「部分の指定、無ければノードの指定」で付ける。
      textDecoration: decorationOf(isDecoration(span.textDecoration) ? span.textDecoration : props.textDecoration),
    }),
  }));
}

/**
 * `text` の `format: markdown`（13.6 節）で読んだ部分 1 つの見た目。リンクは `linkColor`（既定 #007AFF）、文の中のコードは等幅で
 * `codeBackground`（既定は薄い灰色）の塗り。線はノードの指定に部分の取り消し線を重ねる。
 */
export function inlineSpanStyle(span: InlineSpan | HtmlSpan, props: JsonObject): CSSProperties {
  const base = isDecoration(props.textDecoration) ? props.textDecoration : undefined;
  return defined({
    fontWeight: span.bold ? 700 : undefined,
    fontStyle: span.italic ? "italic" : undefined,
    color: span.link !== undefined ? (color(props.linkColor) ?? "#007AFF") : undefined,
    fontFamily: span.code ? fontFamilyOf("monospace") : undefined,
    backgroundColor: span.code ? (color(props.codeBackground) ?? "rgba(118, 118, 128, 0.12)") : undefined,
    textDecoration: decorationOf(span.strike ? "strikethrough" : "underline" in span && span.underline ? "underline" : base),
  });
}

/** 読める `textDecoration` か（読めない値は指定なしで、ノードの線のまま）。 */
function isDecoration(value: Json | undefined): boolean {
  return value === "none" || value === "underline" || value === "strikethrough";
}

/** `textDecoration` を CSS の線にする（`none`・指定なしは線なし）。 */
function decorationOf(value: Json | undefined): "underline" | "line-through" | "none" {
  return value === "underline" ? "underline" : value === "strikethrough" ? "line-through" : "none";
}
