// 配列を作り替える組み込み関数（仕様 5.4 節）。両実装の SduiArrayFunctions と同じ決まり。どれも新しい配列を返し、元の値は変えない。
// 1 つ目の引数の null は空の配列として読む。配列でも null でもない値・整数でない添字は null。React に触れない。

import { canonicalJson } from "./canonical-json.ts";
import { isObject, jsonEqual, type Json } from "./json.ts";

/** 結果の配列の要素数の上限（list の項目の上限と同じ）。 */
export const MAX_ARRAY_COUNT = 10_000;

/** 結果が上限を超え、しかも引数のどの配列よりも長い（足したことで超えた）か。増えない結果には上限をかけない。 */
export function exceedsArrayLimit(count: number, args: readonly Json[]): boolean {
  if (count <= MAX_ARRAY_COUNT) return false;
  const longest = Math.max(0, ...args.map((a) => (Array.isArray(a) ? a.length : 0)));
  return count > longest;
}

/** ドット区切りのパス。空・空の区切りがあれば null。 */
export function parsePath(text: string): string[] | null {
  const parts = text.split(".");
  return parts.some((p) => p === "") ? null : parts;
}

/** 配列の添字として読める区切り（0 か、先頭が 0 でない数字だけの 9 桁まで）。 */
export function pathIndex(segment: string): number | null {
  return /^(0|[1-9][0-9]{0,8})$/.test(segment) ? Number(segment) : null;
}

/** パスの値。途中で見つからなければ undefined。 */
export function valueAt(value: Json, path: readonly string[]): Json | undefined {
  let current: Json = value;
  for (const segment of path) {
    if (isObject(current)) {
      if (!Object.hasOwn(current, segment)) return undefined;
      current = current[segment] as Json;
    } else if (Array.isArray(current)) {
      const i = pathIndex(segment);
      if (i === null || i >= current.length) return undefined;
      current = current[i] as Json;
    } else return undefined;
  }
  return current;
}

/** 前後の Unicode White_Space（全角スペースを含む）。 */
const SPACE = "[\\t\\n\\v\\f\\r \\u0085\\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000]";

/** `trim` と同じ前後の空白。 */
export const TRIM = new RegExp(`^${SPACE}+|${SPACE}+$`, "gu");

/** `toNumber(x)`：数はそのまま、文字列は前後の空白を除いて `-?[0-9]+(\.[0-9]+)?` なら数（有限でなければ null）。ほかは null。 */
export function toNumber(a: Json): Json {
  if (typeof a === "number") return a;
  if (typeof a !== "string") return null;
  const s = a.replace(TRIM, "");
  if (!/^-?[0-9]+(\.[0-9]+)?$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

const items = (v: Json | undefined): Json[] | null => (v === null ? [] : Array.isArray(v) ? v : null);

const MAX_SAFE = 9_007_199_254_740_992;

/** 整数の数値（±2^53 に収める）。 */
export function integer(v: Json | undefined): number | null {
  if (typeof v !== "number" || !Number.isFinite(v) || !Number.isInteger(v)) return null;
  return Math.min(Math.max(v, -MAX_SAFE), MAX_SAFE);
}

function append(args: Json[]): Json {
  if (args.length !== 2) return null;
  const a = items(args[0]);
  return a === null ? null : [...a, args[1] as Json];
}

function remove(args: Json[]): Json {
  if (args.length !== 2) return null;
  const a = items(args[0]);
  return a === null ? null : a.filter((v) => !jsonEqual(v, args[1] as Json));
}

function toggle(args: Json[]): Json {
  if (args.length !== 2) return null;
  const a = items(args[0]);
  if (a === null) return null;
  const x = args[1] as Json;
  return a.some((v) => jsonEqual(v, x)) ? a.filter((v) => !jsonEqual(v, x)) : [...a, x];
}

function concat(args: Json[]): Json {
  if (args.length !== 2) return null;
  const a = items(args[0]);
  const b = items(args[1]);
  return a === null || b === null ? null : [...a, ...b];
}

/**
 * [list] のうち、`slice(…, from, to?)`・`substring(…, from, to?)` の引数 [args] が指す所。負の添字は末尾から。範囲の外は端に収め、
 * to が from 以下なら空。添字が整数でなければ null。
 */
export function sliced<T>(list: readonly T[], args: readonly Json[]): T[] | null {
  const from = integer(args[1]);
  const to = args.length === 3 ? integer(args[2]) : list.length;
  if (from === null || to === null) return null;
  // Array の slice も同じ決まり（負は末尾から、範囲の外は端、逆なら空）。
  return list.slice(from, to);
}

function slice(args: Json[]): Json {
  if (args.length !== 2 && args.length !== 3) return null;
  const a = items(args[0]);
  return a === null ? null : sliced(a, args);
}

/** from 番目を抜いて to 番目に入れる。どちらかが範囲の外なら元のまま。 */
function move(args: Json[]): Json {
  if (args.length !== 3) return null;
  const a = items(args[0]);
  const from = integer(args[1]);
  const to = integer(args[2]);
  if (a === null || from === null || to === null) return null;
  if (from < 0 || from >= a.length || to < 0 || to >= a.length) return [...a];
  const out = [...a];
  const [item] = out.splice(from, 1);
  out.splice(to, 0, item as Json);
  return out;
}

const keyOf = (element: Json, path: readonly string[]): Json => valueAt(element, path) ?? null;

function filter(args: Json[]): Json {
  if (args.length !== 3 && args.length !== 4) return null;
  const a = items(args[0]);
  const path = typeof args[1] === "string" ? parsePath(args[1]) : null;
  if (a === null || path === null) return null;
  if (args.length === 3) return a.filter((v) => jsonEqual(keyOf(v, path), args[2] as Json));
  const selects = selection(args[2] as Json, args[3] as Json);
  return selects === null ? null : a.filter((v) => selects(keyOf(v, path)));
}

/** `<`・`<=`・`>`・`>=`。数どうし・文字列どうし（UTF-16 のコード単位の順）だけを比べ、ほかは false。 */
export function ordered(op: string, l: Json, r: Json): boolean {
  if (!((typeof l === "number" && typeof r === "number") || (typeof l === "string" && typeof r === "string"))) return false;
  return op === "<" ? l < r : op === "<=" ? l <= r : op === ">" ? l > r : l >= r;
}

/** `contains(a, x)`: 配列なら要素に含まれるか（`==` と同じ比べ方）、文字列なら部分文字列か。ほかは null。 */
export function contains(args: Json[]): Json {
  const [a, b] = args;
  if (args.length !== 2 || b === undefined) return null;
  if (Array.isArray(a)) return a.some((v) => jsonEqual(v, b));
  return typeof a === "string" && typeof b === "string" ? a.includes(b) : null;
}

/** `filter` の 4 つの引数の形で書ける比べ方。 */
export const FILTER_OPERATORS: readonly string[] = ["==", "!=", "<", "<=", ">", ">=", "in", "notIn", "contains"];

/**
 * `filter` の比べ方 op で、値を x と比べる関数。`==`〜`>=` は式の演算子と同じ、`in`・`notIn` は配列 x に含まれるか（`contains` と同じ
 * 比べ方）、`contains` は値が x を含むか（`contains(値, x)` が true）。知らない比べ方・`in` の相手が配列でなければ null。
 */
function selection(op: Json, x: Json): ((v: Json) => boolean) | null {
  if (typeof op !== "string" || !FILTER_OPERATORS.includes(op)) return null;
  if (op === "==") return (v) => jsonEqual(v, x);
  if (op === "!=") return (v) => !jsonEqual(v, x);
  if (op === "contains") return (v) => contains([v, x]) === true;
  if (op !== "in" && op !== "notIn") return (v) => ordered(op, v, x);
  if (!Array.isArray(x)) return null;
  // 集合で引く（並びの長さどうしの積の時間がかからないように）。NaN はどの値とも等しくない。オブジェクト・配列は、正規化した JSON が同じものとだけ比べる。
  const simple = new Set(x.filter((v) => typeof v !== "object" && !Number.isNaN(v)));
  const others = new Map<string, Json[]>();
  for (const v of x) {
    if (typeof v !== "object") continue;
    const key = canonicalJson(v);
    const same = others.get(key);
    if (same === undefined) others.set(key, [v]);
    else same.push(v);
  }
  const included = (v: Json): boolean => (typeof v === "object" ? others.size > 0 && (others.get(canonicalJson(v)) ?? []).some((o) => jsonEqual(o, v)) : simple.has(v));
  return op === "in" ? included : (v) => !included(v);
}

/** `every`・`some` の、要素ごとの「中のパスの値が `==` で x と等しいか」。引数を読めなければ null。 */
function matchesOf(args: Json[]): boolean[] | null {
  if (args.length !== 3) return null;
  const a = items(args[0]);
  const path = typeof args[1] === "string" ? parsePath(args[1]) : null;
  return a === null || path === null ? null : a.map((v) => jsonEqual(keyOf(v, path), args[2] as Json));
}

/** どの要素の中のパスの値も `==` で x と等しいか（空・null は true）。読み方は filter と同じ。 */
function every(args: Json[]): Json {
  const matches = matchesOf(args);
  return matches === null ? null : matches.every(Boolean);
}

/** 要素の中のパスの値が `==` で x と等しいものがあるか（空・null は false）。 */
function some(args: Json[]): Json {
  const matches = matchesOf(args);
  return matches === null ? null : matches.some(Boolean);
}

/**
 * `sum(a)`・`sum(a, パス)`: 要素（パスがあれば、その中の値）の数を前から順に足す（空の配列・null は 0）。null は飛ばし、文字列は toNumber と同じ決まりで
 * 数にする（金額を文字列で返す API のため。0.4.0）。数にできない値があれば null。
 * 結果が有限でなければ null。
 */
function sum(args: Json[]): Json {
  if (args.length !== 1 && args.length !== 2) return null;
  const a = items(args[0]);
  const path = args.length === 1 ? [] : typeof args[1] === "string" ? parsePath(args[1]) : null;
  if (a === null || path === null) return null;
  let total = 0;
  for (const element of a) {
    const value = args.length === 1 ? element : keyOf(element, path);
    if (value === null) continue;
    const n = typeof value === "string" ? toNumber(value) : value;
    if (typeof n !== "number") return null;
    total += n;
  }
  return Number.isFinite(total) ? total : null;
}

/**
 * `join(a, 区切り)`・`join(a, 区切り, パス)`: 要素（パスがあれば、その中の値）を embed で文字にして、間に区切りを入れてつなぐ。null は飛ばす。
 * 結果が maxLength（UTF-16）を超えるなら undefined（呼ぶ側が報告する）。
 */
export function joinItems(args: Json[], embed: (value: Json) => string, maxLength: number): Json | undefined {
  if (args.length !== 2 && args.length !== 3) return null;
  const a = items(args[0]);
  const separator = args[1];
  const path = args.length === 2 ? [] : typeof args[2] === "string" ? parsePath(args[2]) : null;
  if (a === null || typeof separator !== "string" || path === null) return null;
  const parts: string[] = [];
  let length = 0;
  for (const element of a) {
    const value = args.length === 2 ? element : keyOf(element, path);
    if (value === null) continue;
    const text = embed(value);
    length += text.length + (parts.length === 0 ? 0 : separator.length);
    if (length > maxLength) return undefined;
    parts.push(text);
  }
  return parts.join(separator);
}

/**
 * `split(s, 区切り)`: s を区切りの所で前から分けた文字列の配列（join の逆）。区切りが無ければ s 1 つ、端や続いた区切りの間は空文字。
 * 文字列でない・区切りが空文字なら null。上限を超えたら、呼ぶ側が捨てるので 1 つ超えた所で分けるのをやめる。
 */
function split(args: Json[]): Json {
  const [s, separator] = args;
  if (args.length !== 2 || typeof s !== "string" || typeof separator !== "string" || separator === "") return null;
  return s.split(separator, MAX_ARRAY_COUNT + 1);
}

/**
 * `pick(o, キーの配列)`: オブジェクトから、キーの並びの順に値を引いた配列（無いキーは null。同じ長さになる）。数のキーは埋め込みと同じ形の
 * 文字で引き、ほかの型のキーは null。o の null は空のオブジェクト。
 */
function pick(args: Json[]): Json {
  const [o] = args;
  const keys = items(args[1]);
  if (args.length !== 2 || keys === null || o === undefined || !(o === null || isObject(o))) return null;
  return keys.map((key) => {
    const name = typeof key === "string" ? key : typeof key === "number" ? String(key) : null;
    return name !== null && o !== null && Object.hasOwn(o, name) ? (o[name] as Json) : null;
  });
}

/** `keys(o)`・`values(o)` の並び：キーの UTF-16 のコード単位の順（JSON のオブジェクトは順番を持たない）。null は空、オブジェクトでなければ null。 */
function sortedEntries(args: Json[]): Array<[string, Json]> | null {
  const [o] = args;
  if (args.length !== 1 || o === undefined || !(o === null || isObject(o))) return null;
  return Object.entries((o ?? {}) as Record<string, Json>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
}

/** `pluck(a, パス)`: 要素の中のパスの値だけの配列（同じ長さ。パスが無い要素は null）。読み方は filter と同じ。 */
function pluck(args: Json[]): Json {
  const a = items(args[0]);
  const path = typeof args[1] === "string" ? parsePath(args[1]) : null;
  return args.length !== 2 || a === null || path === null ? null : a.map((v) => keyOf(v, path));
}

/** `indexOf(a, x)`: a の中で == で x と等しい最初の要素の番号（0 から）。無ければ -1。a の null は空の配列、配列でも null でもなければ null。比べ方は contains と同じ。 */
function indexOf(args: Json[]): Json {
  const a = items(args[0]);
  const x = args[1];
  return args.length !== 2 || a === null || x === undefined ? null : a.findIndex((v) => jsonEqual(v, x));
}

/** `range(from, to)`: from から to までの整数の配列（両端を含む。from が大きければ空）。整数でない・±2^53 の外なら null。上限を超えたら 1 つ超えた所でやめる。 */
function range(args: Json[]): Json {
  const from = integer(args[0]);
  const to = integer(args[1]);
  // integer は ±2^53 に丸めるので、丸まった数は 1 ずつ並べられない。
  if (args.length !== 2 || from === null || to === null || from !== args[0] || to !== args[1]) return null;
  return Array.from({ length: Math.max(0, Math.min(to - from, MAX_ARRAY_COUNT) + 1) }, (_, i) => from + i);
}

/** 数値・文字列・それ以外の順にまとめ、まとまりの中を `<` の順に（安定）。desc は数値どうし・文字列どうしの順だけ逆。 */
function sortBy(args: Json[]): Json {
  if (args.length !== 2 && args.length !== 3) return null;
  const a = items(args[0]);
  const path = typeof args[1] === "string" ? parsePath(args[1]) : null;
  if (a === null || path === null) return null;
  let descending = false;
  if (args.length === 3) {
    if (args[2] !== "asc" && args[2] !== "desc") return null;
    descending = args[2] === "desc";
  }
  const rank = (v: Json) => (typeof v === "number" ? (Number.isFinite(v) ? 0 : 2) : typeof v === "string" ? 1 : 2);
  const order = (l: Json, r: Json) =>
    (typeof l === "number" && typeof r === "number") || (typeof l === "string" && typeof r === "string") ? (l < r ? -1 : l > r ? 1 : 0) : 0;
  const keyed = a.map((v) => ({ v, k: keyOf(v, path) }));
  keyed.sort((l, r) => {
    const rl = rank(l.k);
    const rr = rank(r.k);
    if (rl !== rr) return rl - rr;
    return descending ? order(r.k, l.k) : order(l.k, r.k);
  });
  return keyed.map((e) => e.v);
}

/** 名前 → 実装。 */
export const ARRAY_FUNCTIONS: Readonly<Record<string, (args: Json[]) => Json>> = { append, remove, toggle, concat, slice, move, filter, sortBy, every, some, sum, split, pick, pluck, indexOf, range, keys: (args) => sortedEntries(args)?.map(([key]) => key) ?? null, values: (args) => sortedEntries(args)?.map(([, value]) => value) ?? null };
