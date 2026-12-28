// 使う側の一時スコープ（list・grid・pager の項目の `item`・`index`）を読む式を、部品の引数に移す。React に触らない。
// 部品の中からは使う側の item・index が見えない（仕様 1.6 節）ので、一覧の行を部品にするときは、同じ名前の引数で渡し、
// 中の式を `args.item`・`args.index` に書き換える。式の字句は仕様 5.1 節、埋め込みは 3 節に合わせる。

import { isObject, put, type Json, type JsonObject } from "./json.ts";
import { isNode } from "./tree.ts";

/** 部品にするときに引数へ移す、使う側の一時スコープの名前。 */
export const CALLER_LOCALS = ["item", "index"] as const;
export type CallerLocal = (typeof CALLER_LOCALS)[number];

/** `item`・`index` を自分で決め直す置き場所（その中の `item`・`index` は、その並びの項目のもの）。 */
export const REBINDING_SLOTS: Readonly<Record<string, readonly string[]>> = {
  // onReorder は動かした項目の item と新しい番号の index を読む（仕様 14.1 節）。
  list: ["template", "sectionHeader", "onReorder"],
  grid: ["template"],
  pager: ["template"],
  // template を書いた並び・重ねた枠は、項目の数だけ繰り返す（仕様 13 節）。
  row: ["template"],
  column: ["template"],
  stack: ["template"],
  // onSwipeLeft・onSwipeRight も払ったカードの item・index を読む（仕様 14.4 節）。
  swipeCards: ["template", "leftOverlay", "rightOverlay", "onSwipeLeft", "onSwipeRight"],
  // onRowTap は押した行の item・index を読む（仕様 13 節「表」）。
  table: ["onRowTap"],
  // onPinTap は押したピンの item・index を読む（仕様 13 節「地図」）。
  map: ["onPinTap"],
};

type Rename = (name: CallerLocal) => string;

function isCallerLocal(name: string): name is CallerLocal {
  return (CALLER_LOCALS as readonly string[]).includes(name);
}

/** 式の字句（仕様 5.1 節）：文字列リテラル（閉じていなければ最後まで）・名前・数（`items.0` の添字と続く英数字も）・空白・ほかの 1 字。 */
const TOKEN = /'(?:\\[^]|[^'\\])*'?|[A-Za-z_]\w*|\d[\w.]*|\s+|[^]/y;

/**
 * 式 [expression] の中の名前を順に [replace] へ渡し、返した text に置き換える（end は続きを読む所。null なら変えない）。
 * メンバー名（`.item`）・文字列リテラル（`'item'`）・関数の呼び出し（`item(…)`。アプリが item という関数を足すこともある）は渡さない。
 */
export function replaceNames(expression: string, replace: (name: string, start: number, end: number) => { text: string; end: number } | null): string {
  let out = "";
  let afterDot = false; // 直前の空白でない字句が `.`（後ろはメンバー名）
  for (let i = 0; i < expression.length; ) {
    TOKEN.lastIndex = i;
    const token = TOKEN.exec(expression)?.[0] ?? expression.charAt(i);
    const end = i + token.length;
    const named = !afterDot && /^[A-Za-z_]/.test(token) && !/^\s*\(/.test(expression.slice(end));
    const replaced = named ? replace(token, i, end) : null;
    out += replaced?.text ?? token;
    i = replaced?.end ?? end;
    if (token.trim() !== "") afterDot = token === ".";
  }
  return out;
}

/** 名前の後ろ [end] に続く `.メンバー名`。無ければ null。 */
export function memberAfter(expression: string, end: number): { name: string; end: number } | null {
  const match = /^\s*\.\s*([A-Za-z_]\w*)/.exec(expression.slice(end));
  return match?.[1] === undefined ? null : { name: match[1], end: end + match[0].length };
}

/** 式 [expression] の中の名前 `item`・`index` を [rename] で置き換え、見つけた名前を [found] に足す。 */
function rewriteExpression(expression: string, found: Set<CallerLocal>, rename: Rename): string {
  return replaceNames(expression, (name, _, end) => {
    if (!isCallerLocal(name)) return null;
    found.add(name);
    return { text: rename(name), end };
  });
}

/** 文字列の中の `${式}` だけを書き換える（`$${` は文字。閉じていない `${` から後ろはそのまま。仕様 3 節）。 */
export function rewriteTemplate(text: string, found: Set<CallerLocal>, rename: Rename): string {
  return mapExpressions(text, (expression) => rewriteExpression(expression, found, rename));
}

/** 文字列の中の `${式}` の式を [map] で置き換える（`$${` は文字。閉じていない `${` から後ろはそのまま）。 */
export function mapExpressions(text: string, map: (expression: string) => string): string {
  let out = "";
  let i = 0;
  while (i < text.length) {
    if (text.startsWith("$${", i)) {
      out += "$${";
      i += 3;
      continue;
    }
    if (text.startsWith("${", i)) {
      // 式は、文字列リテラルの外にある最初の `}` まで。
      let j = i + 2;
      let quoted = false;
      while (j < text.length && (quoted || text.charAt(j) !== "}")) {
        if (text.charAt(j) === "'") quoted = !quoted;
        else if (quoted && text.charAt(j) === "\\") j++;
        j++;
      }
      if (j >= text.length) return out + text.slice(i);
      out += "${" + map(text.slice(i + 2, j)) + "}";
      i = j + 1;
      continue;
    }
    out += text.charAt(i);
    i++;
  }
  return out;
}

/** [value] の中の式を書き換えた写し。`list` などの項目の置き場所（REBINDING_SLOTS）の中はそのまま（そこの item は別のもの）。 */
export function rewriteLocals(value: Json, found: Set<CallerLocal>, rename: Rename, depth = 0): Json {
  if (depth > 256) return value;
  if (typeof value === "string") return rewriteTemplate(value, found, rename);
  if (Array.isArray(value)) return value.map((v) => rewriteLocals(v, found, rename, depth + 1));
  if (!isObject(value)) return value;
  // type は配られた JSON の文字列なので、継承したプロパティ（constructor など）を引かない。
  const keep = isNode(value) && Object.hasOwn(REBINDING_SLOTS, value.type) ? (REBINDING_SLOTS[value.type] ?? []) : [];
  const out: JsonObject = {};
  for (const [key, v] of Object.entries(value)) {
    const item = v ?? null;
    put(out, key, keep.includes(key) ? item : rewriteLocals(item, found, rename, depth + 1));
  }
  return out;
}

/**
 * ノードの中の式が読む、使う側の一時スコープの名前（CALLER_LOCALS の順）。中の `list` などの項目の置き場所の中は数えない。
 */
export function callerLocals(value: Json | undefined): CallerLocal[] {
  if (value === undefined) return [];
  const found = new Set<CallerLocal>();
  rewriteLocals(value, found, (name) => name);
  return CALLER_LOCALS.filter((name) => found.has(name));
}

/**
 * 式 [expression] が読む `args.<名前>` の名前を [names] に足す。`args` を名前で引かない読み方（`args` だけ・`args[…]`）が
 * あれば false。
 */
function scanArgs(expression: string, names: Set<string>): boolean {
  let ok = true;
  replaceNames(expression, (name, _, end) => {
    if (name !== "args") return null;
    const member = memberAfter(expression, end);
    if (member === null) ok = false;
    else names.add(member.name);
    return null;
  });
  return ok;
}

/**
 * [value] の中の式が読む、外側の部品の引数の名前（`args.<名前>`。見つけた順）。部品の中身を直している間に「部品にする」とき、
 * 外側の部品の args は新しい部品の中から見えない（仕様 1.6 節）ので、同じ名前の引数で渡すのに使う。一覧の項目の置き場所の中も
 * 外側の args を見るので数える。名前で引かない読み方（`args` だけ・`args[…]`）があれば null。
 */
export function outerArgReads(value: Json | undefined): string[] | null {
  const names = new Set<string>();
  let ok = true;
  const walk = (v: Json | undefined, depth: number): void => {
    if (depth > 256 || v === undefined) return;
    if (typeof v === "string") {
      mapExpressions(v, (expression) => {
        if (!scanArgs(expression, names)) ok = false;
        return expression;
      });
    } else if (Array.isArray(v)) {
      for (const item of v) walk(item, depth + 1);
    } else if (isObject(v)) {
      for (const item of Object.values(v)) walk(item ?? null, depth + 1);
    }
  };
  walk(value, 0);
  return ok ? [...names] : null;
}
