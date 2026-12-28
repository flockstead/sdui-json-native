// 式の値の型（あり得る型の組）と、組み込みの関数の結果・引数の型の表。release-values.ts（型の食い違いの検査）が使う。

import type { Json } from "./json.ts";

/** 型の組（ビットの和）。 */
export type ValueTypes = number;
export const T_NULL = 1;
export const T_BOOL = 2;
export const T_NUMBER = 4;
export const T_STRING = 8;
export const T_ARRAY = 16;
export const T_OBJECT = 32;
export const T_ANY = 63;

const NAMES: ReadonlyArray<[number, string]> = [
  [T_NULL, "null"],
  [T_BOOL, "真偽"],
  [T_NUMBER, "数"],
  [T_STRING, "文字"],
  [T_ARRAY, "配列"],
  [T_OBJECT, "オブジェクト"],
];

/** 型の組を「数か null」のように書く。 */
export function describeTypes(types: ValueTypes): string {
  if (types === T_ANY) return "何でも";
  return NAMES.filter(([bit]) => types & bit).map(([, name]) => name).join("か") || "（無し）";
}

/** JSON の値の型。 */
export function typeOfValue(value: Json | undefined): ValueTypes {
  if (value === null || value === undefined) return T_NULL;
  if (typeof value === "boolean") return T_BOOL;
  if (typeof value === "number") return T_NUMBER;
  if (typeof value === "string") return T_STRING;
  if (Array.isArray(value)) return T_ARRAY;
  return T_OBJECT;
}

/** 組み込みの関数の結果の型（引数が合わなければ null も返す）。能力表の関数と同じ名前を全部持つ（テストが突き合わせる）。 */
export const VALUE_RESULTS: Readonly<Record<string, ValueTypes>> = {
  length: T_NUMBER | T_NULL,
  isEmpty: T_BOOL,
  lowercase: T_STRING | T_NULL,
  uppercase: T_STRING | T_NULL,
  trim: T_STRING | T_NULL,
  substring: T_STRING | T_NULL,
  replace: T_STRING | T_NULL,
  halfwidth: T_STRING | T_NULL,
  encodeURL: T_STRING | T_NULL,
  contains: T_BOOL | T_NULL,
  toNumber: T_NUMBER | T_NULL,
  t: T_STRING | T_NULL,
  matches: T_BOOL | T_NULL,
  append: T_ARRAY | T_NULL,
  remove: T_ARRAY | T_NULL,
  toggle: T_ARRAY | T_NULL,
  concat: T_ARRAY | T_NULL,
  slice: T_ARRAY | T_NULL,
  move: T_ARRAY | T_NULL,
  filter: T_ARRAY | T_NULL,
  sortBy: T_ARRAY | T_NULL,
  every: T_BOOL | T_NULL,
  some: T_BOOL | T_NULL,
  sum: T_NUMBER | T_NULL,
  join: T_STRING | T_NULL,
  split: T_ARRAY | T_NULL,
  pick: T_ARRAY | T_NULL,
  pluck: T_ARRAY | T_NULL,
  indexOf: T_NUMBER | T_NULL,
  range: T_ARRAY | T_NULL,
  keys: T_ARRAY | T_NULL,
  values: T_ARRAY | T_NULL,
  min: T_NUMBER | T_NULL,
  max: T_NUMBER | T_NULL,
  round: T_NUMBER | T_NULL,
  floor: T_NUMBER | T_NULL,
  ceil: T_NUMBER | T_NULL,
  formatNumber: T_STRING | T_NULL,
  formatCurrency: T_STRING | T_NULL,
  formatDate: T_STRING | T_NULL,
  timestamp: T_NUMBER | T_NULL,
  durationParts: T_OBJECT | T_NULL,
  formatDuration: T_STRING | T_NULL,
  relativeTime: T_STRING | T_NULL,
};

/** 引数が取れる型だけなら null を返さない関数（5.4 節。null を返すのは引数の型の誤りのときだけ）。 */
export const NON_NULL_WHEN_FITS: ReadonlySet<string> = new Set(["length", "lowercase", "uppercase", "trim", "halfwidth"]);

/** 真偽として読むと、いつも真になる型の組か（null も false も含まない。何でもの組は決めない）。 */
export function alwaysTruthy(types: ValueTypes): boolean {
  return types !== T_ANY && types !== 0 && (types & (T_NULL | T_BOOL)) === 0;
}

export function truthyHint(types: ValueTypes): string {
  if (types & T_NUMBER) return "0 も真なので、数は > 0 などで比べる";
  if (types & T_STRING) return "'' も真なので、文字は != '' か isEmpty で見る";
  return "空の配列・オブジェクトも真なので、isEmpty か length で見る";
}

const ARRAY_OR_NULL = T_ARRAY | T_NULL;
const TIME = T_NUMBER | T_STRING;
const LANGUAGE = T_STRING | T_NULL;

/**
 * 組み込みの関数の引数が取れる型（5.4 節）。書いていない引数は何でも取る。この外の型しか来ない引数があれば、呼び出しは null。
 * 配列の関数の 1 つ目（concat は両方）の null は空の配列として読む。
 */
export const VALUE_PARAMS: Readonly<Record<string, readonly ValueTypes[]>> = {
  length: [T_STRING | T_ARRAY | T_OBJECT],
  lowercase: [T_STRING],
  uppercase: [T_STRING],
  trim: [T_STRING],
  halfwidth: [T_STRING],
  substring: [T_STRING, T_NUMBER, T_NUMBER],
  replace: [T_STRING, T_STRING, T_STRING],
  encodeURL: [T_STRING | T_NUMBER | T_BOOL],
  contains: [T_ARRAY | T_STRING],
  toNumber: [T_NUMBER | T_STRING],
  t: [T_STRING],
  matches: [T_STRING, T_STRING],
  append: [ARRAY_OR_NULL],
  remove: [ARRAY_OR_NULL],
  toggle: [ARRAY_OR_NULL],
  concat: [ARRAY_OR_NULL, ARRAY_OR_NULL],
  slice: [ARRAY_OR_NULL, T_NUMBER, T_NUMBER],
  move: [ARRAY_OR_NULL, T_NUMBER, T_NUMBER],
  filter: [ARRAY_OR_NULL, T_STRING],
  sortBy: [ARRAY_OR_NULL, T_STRING, T_STRING],
  every: [ARRAY_OR_NULL, T_STRING],
  some: [ARRAY_OR_NULL, T_STRING],
  sum: [ARRAY_OR_NULL, T_STRING],
  join: [ARRAY_OR_NULL, T_STRING, T_STRING],
  split: [T_STRING, T_STRING],
  pick: [T_OBJECT | T_NULL, ARRAY_OR_NULL],
  pluck: [ARRAY_OR_NULL, T_STRING],
  indexOf: [ARRAY_OR_NULL],
  range: [T_NUMBER, T_NUMBER],
  keys: [T_OBJECT | T_NULL],
  values: [T_OBJECT | T_NULL],
  min: [T_NUMBER, T_NUMBER],
  max: [T_NUMBER, T_NUMBER],
  round: [T_NUMBER, T_NUMBER],
  floor: [T_NUMBER, T_NUMBER],
  ceil: [T_NUMBER, T_NUMBER],
  formatNumber: [T_NUMBER, T_NUMBER],
  formatCurrency: [T_NUMBER, T_STRING],
  formatDate: [TIME, T_STRING, LANGUAGE, LANGUAGE],
  timestamp: [TIME],
  durationParts: [T_NUMBER],
  formatDuration: [T_NUMBER, T_STRING],
  relativeTime: [TIME, TIME, LANGUAGE],
};
