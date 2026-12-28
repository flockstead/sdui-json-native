// 式を評価せずに読む道具（式が読む名前の並び・条件の式の読み取り・出し分けの形）。公開の前の検査と、画面の状態をたどる検査が使う。
// 構文は expression.ts の parseExpression。React に触れない。

import type { Json } from "./json.ts";
import { segments } from "./embedded-text.ts";
import { evaluateParsed } from "./evaluate.ts";
import { childAsts, fixedKey, MAX_DEPTH, parseExpression, pathText, visitAst, type ExpressionAst } from "./expression.ts";

type Ast = ExpressionAst;

/** 式の中の `名前.キー.キー…` の 1 段。`.` で書いた名前は key、`[ ]` の数値・文字列の定数は index・key、式で組み立てた所は null。 */
export type ChainStep = { key: string; dotted: boolean } | { index: number } | null;

/** 式の中の `名前.…` の並び（データの契約の検査が使う）。root は先頭の名前、steps はそこから先。 */
export type MemberChain = { root: string; steps: ChainStep[] };

/** 条件の式が読む値（`state.stock`・`item.soldOut` のような名前の並び）ごとの、比べている文字の値と、真偽として読むか。 */
export type ConditionTerms = Map<string, { literals: Json[]; truthy: boolean }>;

/** 名前の並び（`state.stock`・`item['price']`・`index`）を `.` でつないだ文字。式で組み立てたキーがあれば null。 */
function pathOf(node: Ast, depth: number): string | null {
  if (depth > MAX_DEPTH) return null;
  if (node.kind === "name") return node.name;
  if (node.kind !== "member") return null;
  const key = typeof node.key === "string" ? node.key : node.key.kind === "lit" && (typeof node.key.value === "string" || typeof node.key.value === "number") ? String(node.key.value) : null;
  const target = pathOf(node.target, depth + 1);
  return key === null || target === null ? null : `${target}.${key}`;
}

const COMPARISONS: ReadonlySet<string> = new Set(["==", "!=", "<", "<=", ">", ">="]);
const isTruthy = (value: Json): boolean => value !== null && value !== false;

/** 決めきれない所のある条件の式（`state.step >= 2`・`state.step == 0 && length(state.cart) > 0`）。 */
export interface LooseCondition {
  /** 式が読む、名前の並び。 */
  names: ReadonlySet<string>;
  /** 大小で比べている数（名前の並び → 比べる数）。 */
  bounds: ReadonlyMap<string, readonly number[]>;
  /** [names] の値だけを決めた [scope] で、真になりうるか。names に無い値・関数・計算は、どちらにもなりうるとみなす。 */
  mayHold(names: ReadonlySet<string>, scope: Record<string, Json>): boolean;
}

/** `conditionTerms` で読み切れない条件の式を読む。構文が誤っていれば null。 */
export function looseCondition(source: string): LooseCondition | null {
  const ast = parseExpression(source);
  if (ast === null) return null;
  const names = new Set<string>();
  const bounds = new Map<string, number[]>();
  visitAst(ast, (node) => {
    const path = pathOf(node, 0);
    if (path !== null) {
      names.add(path);
      return false;
    }
    if (node.kind === "binary") {
      const [named, literal] = node.left.kind === "lit" ? [node.right, node.left] : [node.left, node.right];
      const compared = pathOf(named, 0);
      if (compared !== null && /^[<>]/.test(node.op) && literal.kind === "lit" && typeof literal.value === "number") bounds.set(compared, [...(bounds.get(compared) ?? []), literal.value]);
    }
    return true;
  });
  return {
    names,
    bounds,
    mayHold: (decided, scope) => {
      /** 真・偽・決められない（null）。 */
      const hold = (node: Ast, depth: number): boolean | null => {
        if (depth > MAX_DEPTH) return null;
        if (node.kind === "lit") return isTruthy(node.value);
        if (node.kind === "unary" && node.op === "!") {
          const inner = hold(node.operand, depth + 1);
          return inner === null ? null : !inner;
        }
        if (node.kind === "binary" && (node.op === "&&" || node.op === "||")) {
          const ends = node.op === "||";
          const sides = [hold(node.left, depth + 1), hold(node.right, depth + 1)];
          return sides.includes(ends) ? ends : sides.includes(null) ? null : !ends;
        }
        const read = node.kind === "binary" && COMPARISONS.has(node.op) && (node.left.kind === "lit" || node.right.kind === "lit") ? (node.left.kind === "lit" ? node.right : node.left) : node;
        const path = pathOf(read, 0);
        return path !== null && decided.has(path) ? isTruthy(evaluateParsed(node, scope)) : null;
      };
      return hold(ast, 0) !== false;
    },
  };
}

/**
 * 出し分けの検査（release-branches.ts）が値の組み合わせを作るための、条件の式の読み取り。名前の並び・文字の値・`!`・`&&`・`||`・
 * `==`・`!=`（片方が名前の並び、もう片方が文字の値）だけで書いた式に限り、それ以外（関数・計算・大小の比較・式で組み立てたキー）は null。
 */
export function conditionTerms(source: string): ConditionTerms | null {
  const ast = parseExpression(source);
  if (ast === null) return null;
  const terms: ConditionTerms = new Map();
  const term = (path: string) => {
    let found = terms.get(path);
    if (found === undefined) {
      found = { literals: [], truthy: false };
      terms.set(path, found);
    }
    return found;
  };
  const visit = (node: Ast, depth: number): boolean => {
    if (depth > MAX_DEPTH) return false;
    if (node.kind === "lit") return true;
    if (node.kind === "unary") return node.op === "!" && visit(node.operand, depth + 1);
    if (node.kind === "binary" && (node.op === "&&" || node.op === "||")) return visit(node.left, depth + 1) && visit(node.right, depth + 1);
    if (node.kind === "binary" && (node.op === "==" || node.op === "!=")) {
      const [named, literal] = node.left.kind === "lit" ? [node.right, node.left] : [node.left, node.right];
      const path = pathOf(named, depth + 1);
      if (path === null || literal.kind !== "lit") return false;
      const entry = term(path);
      if (!entry.literals.some((v) => v === literal.value)) entry.literals.push(literal.value);
      return true;
    }
    const path = pathOf(node, depth + 1);
    if (path === null) return false;
    term(path).truthy = true;
    return true;
  };
  return visit(ast, 0) ? terms : null;
}

/** member の木を根まで下り、根が roots の名前なら並びを返す。 */
export function chainOf(node: Ast, roots: ReadonlySet<string>): MemberChain | null {
  const steps: ChainStep[] = [];
  let at = node;
  while (at.kind === "member") {
    const key = at.key;
    if (typeof key === "string") steps.push({ key, dotted: true });
    else if (key.kind === "lit" && typeof key.value === "string") steps.push({ key: key.value, dotted: false });
    else if (key.kind === "lit" && typeof key.value === "number") steps.push({ index: key.value });
    else steps.push(null);
    at = at.target;
  }
  if (at.kind !== "name" || !roots.has(at.name)) return null;
  return { root: at.name, steps: steps.reverse() };
}

/**
 * 式が読む `data.…`・`item.…` などの並びを、いちばん長い所で返す（`data.a.value.items[0].price` は 1 つ）。
 * 並びの途中の `[式]` の中の並びも返す。読めない式は空。評価はしないので、条件の両方の枝を返す。
 */
export function memberChains(source: string, roots: readonly string[]): MemberChain[] {
  const wanted = new Set(roots);
  const out: MemberChain[] = [];
  const visit = (node: Ast, depth: number): boolean => {
    if (node.kind !== "member") return true;
    const chain = chainOf(node, wanted);
    if (chain !== null) out.push(chain);
    // 並びの中の [式] は、並びに入っていてもいなくても中を見る。
    let at: Ast = node;
    while (at.kind === "member") {
      if (typeof at.key !== "string") visitAst(at.key, visit, depth + 1);
      at = at.target;
    }
    if (chain === null) visitAst(at, visit, depth + 1);
    return false;
  };
  visitAst(parseExpression(source), visit);
  return out;
}

/** 式が読む名前のうち roots にあるもの（null なら全部。名前だけ・名前.キー・添字の中のどれも。読めない式は空）。 */
export function rootNames(source: string, roots: readonly string[] | null): Set<string> {
  const out = new Set<string>();
  visitAst(parseExpression(source), (node) => {
    if (node.kind === "name" && (roots === null || roots.includes(node.name))) out.add(node.name);
  });
  return out;
}

/**
 * 式が読む `root` のすぐ下のキー（`root.キー`・`root['キー']`）。`root` を丸ごと読む・式や数で引くなら null（どのキーか決まらない）。
 * 読めない式は空。両実装の SduiStateReads と同じ判定。
 */
export function keyReads(source: string, root: string): Set<string> | null {
  const ast = parseExpression(source);
  const out = new Set<string>();
  const visit = (node: Ast): boolean => {
    if (node.kind === "name") return node.name !== root;
    const key = node.kind === "member" && node.target.kind === "name" && node.target.name === root ? fixedKey(node.key) : null;
    if (key === null) return childAsts(node).every(visit);
    out.add(key);
    return true;
  };
  return ast === null || visit(ast) ? out : null;
}

/** 配列を受けて、同じ項目の配列を返す組み込みの関数（項目の形が変わらないもの）。 */
const SAME_ITEMS = new Set(["slice", "filter", "sortBy", "remove", "move"]);

/**
 * `list` の items のように配列を書く式が、どの並びの配列の項目を並べうるか。式全体が並び 1 つか、項目を変えない配列の関数
 * （slice・filter・sortBy など）の 1 つ目の引数を並びとし、`a ? b : c`・`b ?? c`・`concat(b, c)` は両側を集める
 * （`null` を書いた側は数えない）。どこか 1 つでも並びで書けていなければ null（形が分からない）。
 */
export function arrayChains(source: string, roots: readonly string[]): MemberChain[] | null {
  const wanted = new Set(roots);
  const out: MemberChain[] = [];
  const visit = (node: Ast | null | undefined, depth: number): boolean => {
    if (!node || depth > MAX_DEPTH) return false;
    if (node.kind === "cond") return visit(node.then, depth + 1) && visit(node.else, depth + 1);
    if (node.kind === "binary" && node.op === "??") return visit(node.left, depth + 1) && visit(node.right, depth + 1);
    if (node.kind === "call" && node.name === "concat" && node.args.length === 2) return node.args.every((arg) => visit(arg, depth + 1));
    if (node.kind === "call" && SAME_ITEMS.has(node.name)) return visit(node.args[0], depth + 1);
    if (node.kind === "lit" && node.value === null) return true;
    const chain = node.kind === "member" ? chainOf(node, wanted) : node.kind === "name" && wanted.has(node.name) ? { root: node.name, steps: [] } : null;
    if (chain) out.push(chain);
    return chain !== null;
  };
  return visit(parseExpression(source), 0) && out.length > 0 ? out : null;
}

/**
 * 値の中の式が読むパス（名前から始まり `.`・定数の添字でつながる一番長いパスを、式の中から全部。UTF-16 の順）。画面の状態をたどる
 * 検査が、同じ値で出し分けている兄弟（`visible`）を組にするのに使う。両実装の readPaths と同じ。
 */
export function readPaths(value: Json | undefined): string[] {
  const out = new Set<string>();
  const collect = (node: Ast, depth: number): boolean => {
    const path = pathText(node);
    if (path === null) return true;
    out.add(path);
    // 添字の中の式も読む。
    for (let at: Ast = node; at.kind === "member"; at = at.target) if (typeof at.key !== "string" && at.key.kind !== "lit") visitAst(at.key, collect, depth + 1);
    return false;
  };
  const visit = (v: Json | undefined): void => {
    if (typeof v === "string") {
      if (!v.includes("${")) return;
      for (const part of segments(v)) {
        if (part.kind === "expression") visitAst(parseExpression(part.source), collect);
      }
    } else if (Array.isArray(v)) v.forEach(visit);
    else if (v !== null && typeof v === "object") Object.values(v).forEach(visit);
  };
  visit(value);
  return [...out].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

const SWITCH_OPERATORS = new Set(["==", "!=", "&&", "||", "??"]);

/**
 * 値が 1 つの `${式}` だけで、式が出し分けの書き方（パス・定数・`==`・`!=`・`!`・`&&`・`||`・`??`・`? :`。添字は定数）だけで
 * できているか（関数・大小の比較・計算を含む式は外す）。両実装の isSwitch と同じ。
 */
export function isSwitch(value: Json | undefined): boolean {
  if (typeof value !== "string" || !value.includes("${")) return false;
  const parts = segments(value);
  const [only] = parts;
  if (parts.length !== 1 || only?.kind !== "expression") return false;
  const ast = parseExpression(only.source);
  const shape = (node: Ast, depth: number): boolean => {
    if (depth > MAX_DEPTH) return false;
    switch (node.kind) {
      case "lit":
      case "name":
        return true;
      case "member":
        return (typeof node.key === "string" || node.key.kind === "lit") && shape(node.target, depth + 1);
      case "call":
        return false;
      case "unary":
        return node.op === "!" && shape(node.operand, depth + 1);
      case "binary":
        return SWITCH_OPERATORS.has(node.op) && shape(node.left, depth + 1) && shape(node.right, depth + 1);
      case "cond":
        return shape(node.test, depth + 1) && shape(node.then, depth + 1) && shape(node.else, depth + 1);
    }
  };
  return ast !== null && shape(ast, 0);
}

/** 式が、コンポーネントに渡した値（args）だけを読むか（何も読まない式は false）。 */
export function readsOnlyArgs(source: string): boolean {
  const chains = memberChains(source, ["args", "state", "data", "env", "item", "index", "result"]);
  return chains.length > 0 && chains.every(({ root }) => root === "args");
}
