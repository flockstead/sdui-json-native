// 右のパネル（デザイン）の幅・高さ・余白・比の値と欄の行き来（仕様 12・13 節）。React に触れない。

import { isExpression, isObject, type Json, type JsonObject, propsOf, put, unset } from "./json.ts";

/** 書かなければ横に広がり、`width: hug` で中身の幅になる部品（仕様 13.1 節）。 */
export const widensUnlessHugged = (type: string): boolean => type === "toggle" || type === "picker" || type === "datePicker";

const ALWAYS_WIDE: ReadonlySet<string> = new Set(["panel", "textField", "slider", "calendar", "markdown", "html", "table", "chart", "marquee"]);
/** 横に並べる枠（row）の中でなければ、幅を書かなくても横いっぱいに広がる部品。row の中では、中身の幅になることがある。 */
const SCROLLERS: ReadonlySet<string> = new Set(["scroll", "list", "grid"]);
/** 幅を書かなくても横いっぱいに広がり、「中身に合わせる」が無い部品（仕様 13.1 節）。区切り線は、横に並べる枠の中では縦の線になるので入れない。 */
export const alwaysWide = (type: string, props: JsonObject, parent: string | null = "row"): boolean => ALWAYS_WIDE.has(type) || (parent !== "row" && SCROLLERS.has(type)) || (type === "progress" && (unset(props.shape) || props.shape === "bar"));

/** いくつも選んだとき、幅の欄を合わせる部品の種類（全部が書かなければ横に広がるものなら、その仲間。ほかが混ざれば空＝中身の幅から選ぶ）。 */
export function sizeTypeOf(nodes: readonly JsonObject[]): string {
  const types = nodes.map((node) => ({ type: typeof node.type === "string" ? node.type : "", props: propsOf(node) }));
  if (types.length === 0) return "";
  if (types.every(({ type }) => widensUnlessHugged(type))) return "toggle";
  return types.every(({ type, props }) => widensUnlessHugged(type) || alwaysWide(type, props)) ? "textField" : "";
}

/** 幅・高さの決め方。hug は中身に合わせる（書かないか `"hug"`）、fill はいっぱい、fixed は数、other は式・トークンなど。 */
export type SizeMode = "hug" | "fill" | "fixed" | "other";

export function sizeModeOf(value: Json | undefined): SizeMode {
  if (unset(value) || value === "hug") return "hug";
  if (value === "fill") return "fill";
  if (typeof value === "number") return "fixed";
  return "other";
}

/** 決め方を変えたときの値。数にしたときは、前の数（無ければ fallback）を使う。 */
export function sizeValue(mode: SizeMode, current: Json | undefined, fallback: number): Json | undefined {
  if (mode === "hug") return undefined;
  if (mode === "fill") return "fill";
  if (mode === "fixed") return typeof current === "number" ? current : Math.round(fallback);
  return current;
}

/** 余白の欄の形。axes は左右・上下の 2 つ、sides は 4 辺、other は式・トークンなどで欄に分けられない。 */
export type PaddingParts =
  | { mode: "axes"; horizontal: Json | undefined; vertical: Json | undefined }
  | { mode: "sides"; top: Json | undefined; bottom: Json | undefined; start: Json | undefined; end: Json | undefined }
  | { mode: "other" };

const SIDE_KEYS = ["top", "bottom", "start", "end"] as const;
const PADDING_KEYS: ReadonlySet<string> = new Set(["top", "bottom", "start", "end", "horizontal", "vertical"]);

export function paddingParts(value: Json | undefined): PaddingParts {
  if (unset(value)) return { mode: "axes", horizontal: undefined, vertical: undefined };
  if (typeof value === "number" || (typeof value === "string" && value.startsWith("@"))) return { mode: "axes", horizontal: value, vertical: value };
  if (!isObject(value) || Object.keys(value).some((key) => !PADDING_KEYS.has(key))) return { mode: "other" };
  const get = (key: string): Json | undefined => (unset(value[key]) ? undefined : value[key]);
  if (SIDE_KEYS.some((key) => get(key) !== undefined)) {
    // 辺の指定が horizontal / vertical に勝つ（仕様の 12 節）。書いていない辺は、軸の指定から埋める。
    return { mode: "sides", top: get("top") ?? get("vertical"), bottom: get("bottom") ?? get("vertical"), start: get("start") ?? get("horizontal"), end: get("end") ?? get("horizontal") };
  }
  return { mode: "axes", horizontal: get("horizontal"), vertical: get("vertical") };
}

/** 欄から余白の値に戻す。なるべく短い形（4 辺同じなら数 1 つ）にする。何も無ければ undefined（書かない）。 */
export function paddingFrom(parts: PaddingParts, original: Json | undefined): Json | undefined {
  if (parts.mode === "other") return original;
  const same = (a: Json | undefined, b: Json | undefined) => JSON.stringify(a) === JSON.stringify(b);
  if (parts.mode === "axes") {
    const { horizontal, vertical } = parts;
    if (horizontal === undefined && vertical === undefined) return undefined;
    if (same(horizontal, vertical)) return horizontal;
    const out: JsonObject = {};
    if (horizontal !== undefined) put(out, "horizontal", horizontal);
    if (vertical !== undefined) put(out, "vertical", vertical);
    return out;
  }
  const { top, bottom, start, end } = parts;
  if (top === undefined && bottom === undefined && start === undefined && end === undefined) return undefined;
  if (same(top, bottom) && same(start, end)) return paddingFrom({ mode: "axes", horizontal: start, vertical: top }, original);
  const out: JsonObject = {};
  for (const [key, value] of [["top", top], ["bottom", bottom], ["start", start], ["end", end]] as const) if (value !== undefined) put(out, key, value);
  return out;
}

/**
 * 長さの欄に書ける値か（0〜10000 の数・テーマの @space/名前・@radius/名前・式。スキーマの lengthValue）。
 * 打ちかけの「@」「@space/」や、打ち間違いの「@color/…」は手元に持ったまま書かない。
 */
export function isLength(value: Json | undefined): boolean {
  if (typeof value === "number") return Number.isFinite(value) && value >= 0 && value <= 10000;
  return typeof value === "string" && (/^@(?:space|radius)\/[\s\S]+/.test(value) || isExpression(value));
}

/** 1 列の最小の幅（minColumnWidth）の欄に書ける値か（1 以上の長さ）。 */
export function isColumnWidth(value: Json | undefined): boolean {
  return isLength(value) && (typeof value !== "number" || value >= 1);
}

/** 残りを分ける比（weight）の欄に書ける値か（0.001〜1000）。 */
export function isWeight(value: Json | undefined): boolean {
  return typeof value === "number" ? value >= 0.001 && value <= 1000 : isExpression(value);
}

/** 余白の 4 辺を左右・上下にまとめられるか（まとめても値が変わらない）。 */
export function canMergeSides(parts: PaddingParts): boolean {
  if (parts.mode !== "sides") return true;
  return JSON.stringify(parts.top) === JSON.stringify(parts.bottom) && JSON.stringify(parts.start) === JSON.stringify(parts.end);
}

/**
 * 縦横比を選んだとき・外したときに、部品に書く値（[drawn] はキャンバスに描いた今の高さ）。
 *
 * 幅と高さの両方があると比が効かないので、比を選んだら高さは外す。画像・動画は高さが無くなると見えないので、比を外したら高さを決める。
 * 名前付きのスタイルを使っていれば、大きさはそちらで決まることがあるので触らない。
 */
export function withRatio(type: string, props: JsonObject, ratio: Json | undefined, drawn: number): Record<string, Json | undefined> {
  if (!unset(ratio)) return { aspectRatio: ratio, height: unset(props.width) ? props.height : undefined };
  const visible = (type === "image" || type === "video") && unset(props.style);
  return { aspectRatio: undefined, ...(visible && unset(props.width) ? { width: "fill" } : {}), height: visible && unset(props.height) ? drawn : props.height };
}
