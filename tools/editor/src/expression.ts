// 式言語（仕様の 5 節）を読んで構文木にし、木をたどる。評価は evaluate.ts。
// 上限（式の長さ 2048・再帰 256）は仕様と同じにして、サーバの JSON で固まらないようにする。React に触れない。

import { canonical } from "./embedded-text.ts";
import type { Json } from "./json.ts";

/** 式の長さの上限。 */
export const MAX_LENGTH = 2048;
/** 入れ子の深さの上限。 */
export const MAX_DEPTH = 256;
/** 構文木の高さの上限（葉は 1。括弧は数えない）。 */
export const MAX_HEIGHT = 64;

/** 字句。at は式の中の始まり（UTF-16 の位置。読めないときの位置の知らせに使う）。 */
type Token =
  | { kind: "num"; value: number; at: number }
  | { kind: "str"; value: string; at: number }
  | { kind: "name"; value: string; at: number }
  | { kind: "op"; value: string; at: number };

/** 式の構文木。 */
export type ExpressionAst =
  | { kind: "lit"; value: Json }
  | { kind: "name"; name: string }
  | { kind: "member"; target: ExpressionAst; key: ExpressionAst | string }
  | { kind: "call"; name: string; args: ExpressionAst[] }
  | { kind: "unary"; op: string; operand: ExpressionAst }
  | { kind: "binary"; op: string; left: ExpressionAst; right: ExpressionAst }
  | { kind: "cond"; test: ExpressionAst; then: ExpressionAst; else: ExpressionAst };

/** 読めない・評価をやめた式。code は両実装の報告の code（expressionSyntax・expressionTooDeep・evaluationStepLimit）。 */
export class ExpressionError extends Error {
  readonly code: string;
  /** 読めなくなった所（UTF-16 の位置）。分からなければ null。 */
  readonly offset: number | null;
  constructor(code = "expressionSyntax", offset: number | null = null) {
    super(code);
    this.code = code;
    this.offset = offset;
  }
}

const OPS = ["??", "||", "&&", "==", "!=", "<=", ">=", "<", ">", "+", "-", "*", "/", "%", "!", "?", ":", ".", "[", "]", "(", ")", ","];

function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < source.length) {
    const c = source[i] ?? "";
    if (c === " " || c === "\t" || c === "\n" || c === "\r") {
      i++;
      continue;
    }
    const prev = tokens[tokens.length - 1];
    // `.` の直後の数字だけの並びは名前（items.0）。
    if (/[0-9]/.test(c) && !(prev?.kind === "op" && prev.value === ".")) {
      const m = /^[0-9]+(?:\.[0-9]+)?/.exec(source.slice(i));
      if (m === null) throw new ExpressionError("expressionSyntax", i);
      const value = Number(m[0]);
      // 有限でない数（桁があふれたリテラル）は読めない（5.1 節。両実装と同じ）。
      if (!Number.isFinite(value)) throw new ExpressionError("expressionSyntax", i);
      tokens.push({ kind: "num", value, at: i });
      i += m[0].length;
      continue;
    }
    if (/[A-Za-z_0-9]/.test(c)) {
      // 名前は英字か _ で始まる。`.` の直後だけ、数字だけの並びも名前（items.0）。`state.0a` は誤り。
      const m = /^(?:[A-Za-z_][A-Za-z0-9_]*|[0-9]+(?![A-Za-z_]))/.exec(source.slice(i));
      if (m === null) throw new ExpressionError("expressionSyntax", i);
      tokens.push({ kind: "name", value: m[0], at: i });
      i += m[0].length;
      continue;
    }
    if (c === "'") {
      let value = "";
      const start = i;
      i++;
      for (;;) {
        if (i >= source.length) throw new ExpressionError("expressionSyntax", start);
        const d = source[i] ?? "";
        if (d === "'") break;
        if (d === "\\") {
          const e = source[i + 1];
          const map: Record<string, string> = { "'": "'", "\\": "\\", n: "\n", t: "\t" };
          if (e === undefined || map[e] === undefined) throw new ExpressionError("expressionSyntax", i);
          value += map[e];
          i += 2;
          continue;
        }
        value += d;
        i++;
      }
      i++;
      tokens.push({ kind: "str", value, at: start });
      continue;
    }
    const op = OPS.find((o) => source.startsWith(o, i));
    if (op === undefined) throw new ExpressionError("expressionSyntax", i);
    tokens.push({ kind: "op", value: op, at: i });
    i += op.length;
  }
  return tokens;
}

const BINARY: readonly (readonly string[])[] = [["??"], ["||"], ["&&"], ["==", "!="], ["<", "<=", ">", ">="], ["+", "-"], ["*", "/", "%"]];

function parse(tokens: Token[], end = 0): ExpressionAst {
  let at = 0;
  let depth = 0;
  const peek = () => tokens[at];
  /** 今の字句（無ければ式の終わり）で読めない。 */
  const fail = (index = at) => new ExpressionError("expressionSyntax", tokens[index]?.at ?? end);
  const isOp = (value: string) => {
    const t = peek();
    return t?.kind === "op" && t.value === value;
  };
  const expect = (value: string) => {
    if (!isOp(value)) throw fail();
    at++;
  };
  const nest = <T>(fn: () => T): T => {
    if (++depth > MAX_DEPTH) throw new ExpressionError("expressionTooDeep");
    try {
      return fn();
    } finally {
      depth--;
    }
  };
  const conditional = (): ExpressionAst => {
    const test = binary(0);
    if (!isOp("?")) return test;
    at++;
    const then = nest(conditional);
    expect(":");
    return { kind: "cond", test, then, else: nest(conditional) };
  };
  const binary = (level: number): ExpressionAst => {
    const ops = BINARY[level];
    if (ops === undefined) return unary();
    let left = binary(level + 1);
    for (;;) {
      const t = peek();
      if (t?.kind !== "op" || !ops.includes(t.value)) return left;
      at++;
      left = { kind: "binary", op: t.value, left, right: binary(level + 1) };
    }
  };
  const unary = (): ExpressionAst => {
    if (isOp("!") || isOp("-")) {
      const op = (peek() as { value: string }).value;
      at++;
      return nest(() => ({ kind: "unary", op, operand: unary() }));
    }
    return postfix();
  };
  const postfix = (): ExpressionAst => {
    let target = primary();
    for (;;) {
      if (isOp(".")) {
        at++;
        const t = peek();
        if (t?.kind !== "name") throw fail();
        at++;
        target = { kind: "member", target, key: t.value };
      } else if (isOp("[")) {
        at++;
        // 添字・関数の引数の中の式も 1 段と数える（両実装の parseConditional と同じ。5.5 節）。
        const key = nest(conditional);
        expect("]");
        target = { kind: "member", target, key };
      } else return target;
    }
  };
  const primary = (): ExpressionAst => {
    const t = peek();
    if (t === undefined) throw fail();
    at++;
    if (t.kind === "num" || t.kind === "str") return { kind: "lit", value: t.value };
    if (t.kind === "name") {
      if (/^[0-9]/.test(t.value)) throw fail(at - 1);
      if (t.value === "null") return { kind: "lit", value: null };
      if (t.value === "true") return { kind: "lit", value: true };
      if (t.value === "false") return { kind: "lit", value: false };
      if (isOp("(")) {
        at++;
        const args: ExpressionAst[] = [];
        if (!isOp(")")) {
          for (;;) {
            args.push(nest(conditional));
            if (!isOp(",")) break;
            at++;
          }
        }
        expect(")");
        return { kind: "call", name: t.value, args };
      }
      return { kind: "name", name: t.value };
    }
    if (t.value === "(") {
      const inner = nest(conditional);
      expect(")");
      return inner;
    }
    throw fail(at - 1);
  };
  // 最上位の式も 1 段と数える（括弧 255 個までは読め、256 個は深すぎる。limits.json）。
  const ast = nest(conditional);
  if (at !== tokens.length) throw fail();
  if (height(ast) > MAX_HEIGHT) throw new ExpressionError("expressionTooDeep");
  return ast;
}

/** 構文木の高さ（葉は 1）。 */
function height(node: ExpressionAst): number {
  switch (node.kind) {
    case "lit":
    case "name":
      return 1;
    case "member":
      return 1 + Math.max(height(node.target), typeof node.key === "string" ? 0 : height(node.key));
    case "call":
      return 1 + Math.max(0, ...node.args.map(height));
    case "unary":
      return 1 + height(node.operand);
    case "binary":
      return 1 + Math.max(height(node.left), height(node.right));
    case "cond":
      return 1 + Math.max(height(node.test), height(node.then), height(node.else));
  }
}

/** 式を構文木にする。読めない式（構文の誤り・長さや入れ子の上限超え）は null。 */
export function parseExpression(source: string): ExpressionAst | null {
  if (source.length > MAX_LENGTH) return null;
  try {
    return parse(tokenize(source), source.length);
  } catch (error) {
    if (error instanceof ExpressionError || error instanceof RangeError) return null;
    throw error;
  }
}

/** 式として読めるか（評価はしない。長さの上限を超えたものは読めないとする）。 */
export const canParse = (source: string): boolean => parseExpression(source) !== null;

/**
 * 読めない式の理由（公開前の検査の文言に使う）。読める式は null。
 * code は両実装の報告の code（expressionSyntax・expressionTooDeep）か、長さの上限超えの `tooLong`。
 * offset は構文の誤りが見つかった所（UTF-16 の位置。式の終わりなら source.length）。
 */
export function expressionProblem(source: string): { code: string; offset: number | null } | null {
  if (source.length > MAX_LENGTH) return { code: "tooLong", offset: null };
  try {
    parse(tokenize(source), source.length);
    return null;
  } catch (error) {
    if (error instanceof ExpressionError) return { code: error.code, offset: error.code === "expressionSyntax" ? error.offset : null };
    if (error instanceof RangeError) return { code: "expressionTooDeep", offset: null };
    throw error;
  }
}

/** 読んだ式の控え（同じ式を何度も評価する画面の状態をたどる検査のため）。数が上限を超えたら捨てて作り直す。 */
const PARSED = new Map<string, ExpressionAst | string>();

const MAX_PARSED = 4096;

/** 式を読む（評価しない）。読めなければ報告の code。 */
export function parseReporting(source: string): ExpressionAst | string {
  const hit = PARSED.get(source);
  if (hit !== undefined) return hit;
  const parsed = parseUncached(source);
  // スタック切れ（RangeError）はその時の呼び出しの深さ次第なので控えない。
  if (parsed === STACK_EXHAUSTED) return "expressionTooDeep";
  if (PARSED.size >= MAX_PARSED) PARSED.clear();
  PARSED.set(source, parsed);
  return parsed;
}

const STACK_EXHAUSTED = "\u0000stack";

function parseUncached(source: string): ExpressionAst | string {
  if (source.length > MAX_LENGTH) return "expressionTooLong";
  try {
    return parse(tokenize(source), source.length);
  } catch (error) {
    if (error instanceof ExpressionError) return error.code;
    if (error instanceof RangeError) return STACK_EXHAUSTED;
    throw error;
  }
}

/** 式の木の、すぐ下の部分の式（書いた順）。 */
export function childAsts(node: ExpressionAst): readonly ExpressionAst[] {
  switch (node.kind) {
    case "member":
      return typeof node.key === "string" ? [node.target] : [node.target, node.key];
    case "call":
      return node.args;
    case "unary":
      return [node.operand];
    case "binary":
      return [node.left, node.right];
    case "cond":
      return [node.test, node.then, node.else];
    default:
      return [];
  }
}

/** 式の木を上から順にたどる（条件の両方の枝も）。visit が false を返した所の中はたどらない。読めなかった式（null）では何もしない。 */
export function visitAst(node: ExpressionAst | null, visit: (node: ExpressionAst, depth: number) => boolean | void, depth = 0): void {
  if (node === null || depth > MAX_DEPTH || visit(node, depth) === false) return;
  for (const child of childAsts(node)) visitAst(child, visit, depth + 1);
}

/** `.キー`・`['キー']` のキー。式や数で引くなら null。 */
export function fixedKey(key: ExpressionAst | string): string | null {
  if (typeof key === "string") return key;
  return key.kind === "lit" && typeof key.value === "string" ? key.value : null;
}

/** 式が読む `state`・`data` の直下のキー。キーを式で組み立てる所（`state[x]`）は key を null にする。読めない式は空。 */
export function scopeReads<S extends string = "state" | "data">(
  source: string,
  // この既定の値は、S が既定（"state" | "data"）のときだけ正しい（S を変えて呼ぶ側は scopes も渡す）。
  scopes: readonly S[] = ["state", "data"] as unknown as readonly S[],
): Array<{ scope: S; key: string | null }> {
  const out: Array<{ scope: S; key: string | null }> = [];
  const wanted = new Set<string>(scopes);
  visitAst(parseExpression(source), (node) => {
    if (node.kind === "member" && node.target.kind === "name" && wanted.has(node.target.name)) out.push({ scope: node.target.name as S, key: fixedKey(node.key) });
  });
  return out;
}

/**
 * 式が呼ぶ関数の名前と引数の数（公開前の検査が使う）。読めない式（構文の誤り・長さや入れ子の上限超え）は null。
 * 評価はしないので、`a ? f(1) : g(2)` の両方の枝の呼び出しを返す。
 */
export function expressionCalls(source: string): Array<{ name: string; args: number; argAsts: readonly ExpressionAst[] }> | null {
  const ast = parseExpression(source);
  if (ast === null) return null;
  const out: Array<{ name: string; args: number; argAsts: readonly ExpressionAst[] }> = [];
  visitAst(ast, (node) => {
    if (node.kind === "call") out.push({ name: node.name, args: node.args.length, argAsts: node.args });
  });
  return out;
}

export const isNullOrBool = (node: ExpressionAst) => node.kind === "lit" && (node.value === null || typeof node.value === "boolean");

/**
 * `state.a.b`・`data['x'].value` のような、名前から始まるパス。定数でない添字は [dynamic] にして手前を残す（`state.m[…]`）。
 * null なら、定数でない添字があるパスは null。パスでない式も null。
 */
function pathWith(node: ExpressionAst, dynamic: string | null): string | null {
  if (node.kind === "name") return node.name;
  if (node.kind !== "member") return null;
  const base = pathWith(node.target, dynamic);
  if (base === null) return null;
  if (typeof node.key === "string") return `${base}.${node.key}`;
  if (node.key.kind !== "lit") return dynamic === null ? null : base + dynamic;
  const key = node.key.value;
  return typeof key === "string" ? `${base}.${key}` : `${base}[${canonical(key)}]`;
}

/** 名前から始まるパス（定数でない添字・パスでない式なら null）。 */
export const pathOf = (node: ExpressionAst): string | null => pathWith(node, null);

/** 名前から始まるパスの文字。定数でない添字は `[…]` にして手前を残す（両実装の readPaths の path と同じ）。 */
export const pathText = (node: ExpressionAst): string | null => pathWith(node, "[…]");
