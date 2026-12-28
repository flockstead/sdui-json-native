// 式の構文木（expression.ts）の評価。演算と名前・添字の引き方（仕様の 5 節）。
// 評価のノード数の上限（10000）は仕様と同じにして、サーバの JSON で固まらないようにする。React に触れない。

import { ordered } from "./array-functions.ts";
import { call, type EvaluationContext, type EvaluationNote, finite } from "./expression-functions.ts";
import { type ExpressionAst, ExpressionError, isNullOrBool, parseExpression, pathOf, pathText } from "./expression.ts";
import { isObject, jsonEqual, type Json } from "./json.ts";
import { MAX_MATCH_WORK } from "./pattern.ts";
import { MAX_TEXT_LENGTH } from "./text-functions.ts";

/** 式から引ける名前（state・data・env と、item・index などの一時スコープ）。 */
export type Scope = Readonly<Record<string, Json>>;

/** 評価するノードの数の上限。 */
export const MAX_STEPS = 10000;

export const truthy = (v: Json) => v !== null && v !== false;

/** `target.key`・`target[key]` の値。配列は 0 以上の整数の添字（`.` で書いたときは数字だけの名前）、オブジェクトは文字列のキー。 */
export function member(target: Json, key: Json, dotted: boolean): Json {
  if (Array.isArray(target)) {
    const index = dotted ? (/^(0|[1-9][0-9]*)$/.test(key as string) ? Number(key) : -1) : typeof key === "number" && Number.isInteger(key) ? key : -1;
    return index >= 0 && index < target.length ? (target[index] ?? null) : null;
  }
  if (isObject(target) && typeof key === "string") return Object.hasOwn(target, key) ? (target[key] ?? null) : null;
  return null;
}

/** 両辺を評価したあとの 2 項演算（&&・||・?? 以外）。比べられない・計算できないときは false か null。 */
function binaryValue(op: string, l: Json, r: Json): Json {
  if (op === "==") return jsonEqual(l, r);
  if (op === "!=") return !jsonEqual(l, r);
  if (op === "<" || op === "<=" || op === ">" || op === ">=") return ordered(op, l, r);
  if (op === "+" && typeof l === "string" && typeof r === "string") return l + r;
  if (typeof l !== "number" || typeof r !== "number") return null;
  if (op === "+") return finite(l + r);
  if (op === "-") return finite(l - r);
  if (op === "*") return finite(l * r);
  if (r === 0) return null;
  return finite(op === "/" ? l / r : l % r);
}

/** 値の種類の名前（typeMismatch の判定）。 */
function kindOf(v: Json): string {
  if (v === null) return "null";
  if (Array.isArray(v)) return "array";
  return typeof v === "object" ? "object" : typeof v;
}

/** どちらも null でない値の、型の合わない演算か（両実装の mismatched と同じ）。 */
function mismatched(op: string, l: Json, r: Json): boolean {
  if (l === null || r === null) return false;
  const same = kindOf(l) === kindOf(r);
  if (op === "==" || op === "!=") return !same;
  if (op === "+" || op === "<" || op === "<=" || op === ">" || op === ">=") return !(same && (typeof l === "number" || typeof l === "string"));
  return typeof l !== "number" || typeof r !== "number";
}

export function run(ast: ExpressionAst, scope: Scope, context?: EvaluationContext, place?: { source: string; location: string }): Json {
  let steps = 0;
  // 1 回の評価で matches() に使える照合の仕事量の残り（5.6 節）。
  const budget = { work: MAX_MATCH_WORK };
  const probe = context?.probe;
  const notes: Array<Pick<EvaluationNote, "kind" | "detail">> = [];
  // 無いキーを読んでも知らせない深さ（`??` の左・`? :` の条件・`&&`・`||`・`!` の中・null と真偽の定数と比べる側）。
  let guarded = 0;
  const guarding = <T>(fn: () => T): T => {
    if (probe === undefined) return fn();
    guarded++;
    try {
      return fn();
    } finally {
      guarded--;
    }
  };
  const noteMissing = (node: ExpressionAst, base: Json, key: string) => {
    if (probe === undefined || guarded > 0) return;
    if ((isObject(base) && !Object.hasOwn(base, key)) || typeof base === "string" || typeof base === "number" || typeof base === "boolean") {
      notes.push({ kind: "undefinedRead", detail: pathText(node) ?? "…" });
    }
  };
  const visit = (node: ExpressionAst): Json => {
    if (++steps > MAX_STEPS) {
      context?.issues.push("evaluationStepLimit");
      throw new ExpressionError("evaluationStepLimit");
    }
    switch (node.kind) {
      case "lit":
        return node.value;
      case "name":
        return Object.hasOwn(scope, node.name) ? (scope[node.name] ?? null) : null;
      case "member": {
        const target = visit(node.target);
        const dotted = typeof node.key === "string";
        const key = typeof node.key === "string" ? node.key : visit(node.key);
        if (typeof key === "string") noteMissing(node, target, key);
        return member(target, key, dotted);
      }
      case "call":
        return call(node.name, node.args.map(visit), budget, context);
      case "unary": {
        if (node.op === "!") return !truthy(guarding(() => visit(node.operand)));
        const v = visit(node.operand);
        if (probe !== undefined && v !== null && typeof v !== "number") notes.push({ kind: "typeMismatch", detail: "-" });
        return typeof v === "number" ? finite(-v) : null;
      }
      case "cond":
        return truthy(guarding(() => visit(node.test))) ? visit(node.then) : visit(node.else);
      case "binary": {
        // 右辺を評価しないことがあるもの（短絡）だけここで扱う。
        const { op } = node;
        if (op === "&&") return guarding(() => truthy(visit(node.left)) && truthy(visit(node.right)));
        if (op === "||") return guarding(() => truthy(visit(node.left)) || truthy(visit(node.right)));
        if (op === "??") {
          const left = guarding(() => visit(node.left));
          return left === null ? visit(node.right) : left;
        }
        // `x == null`・`x != true` は無いことを確かめる書き方なので、x の側の無いキーは知らせない。
        const nullCheck = (op === "==" || op === "!=") && (isNullOrBool(node.left) || isNullOrBool(node.right));
        const l = nullCheck ? guarding(() => visit(node.left)) : visit(node.left);
        const r = nullCheck ? guarding(() => visit(node.right)) : visit(node.right);
        if (probe !== undefined) {
          if (mismatched(op, l, r)) notes.push({ kind: "typeMismatch", detail: op });
          const literal = node.left.kind === "lit" ? node.left.value : node.right.kind === "lit" ? node.right.value : null;
          if ((op === "==" || op === "!=") && typeof literal === "string") notes.push({ kind: "comparedText", detail: literal });
        }
        // `+` でつなぐ文字列も、テンプレートでつなぐのと同じ長さまで（両実装と同じ。5.5 節）。
        if (op === "+" && typeof l === "string" && typeof r === "string" && l.length + r.length > MAX_TEXT_LENGTH) {
          context?.issues.push("evaluationStepLimit");
          return null;
        }
        return binaryValue(op, l, r);
      }
    }
  };
  try {
    return visit(ast);
  } finally {
    if (probe !== undefined && notes.length > 0) {
      const wholePath = pathOf(ast) !== null;
      for (const n of notes) probe({ ...n, location: place?.location ?? "", source: place?.source ?? "", wholePath });
    }
  }
}

/** 式を評価する。読めない式・上限を超えた式は null。 */
export function evaluate(source: string, scope: Scope): Json {
  const ast = parseExpression(source);
  return ast === null ? null : evaluateParsed(ast, scope);
}

/** 構文木（parseExpression）を評価する。上限を超えたら null。 */
export function evaluateParsed(ast: ExpressionAst, scope: Scope): Json {
  try {
    return run(ast, scope);
  } catch (error) {
    if (error instanceof ExpressionError || error instanceof RangeError) return null;
    throw error;
  }
}
