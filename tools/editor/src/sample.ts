// キャンバスで `${式}` を見本の値で描くための、値の埋め方（式の評価は evaluate.ts）。
// 画面の state の初めの値と、list の項目（item・index）を名前として引く。描くための見本なので、
// アプリの関数・t()・matches() は評価せず null にする（両実装と完全に同じ結果を約束しない。保存する JSON は変えない）。
// React に触れない（Node のテストで確かめる）。

import { embedText, scanSegments, segments } from "./embedded-text.ts";
import { evaluate, run, type Scope } from "./evaluate.ts";
import type { EvaluationContext } from "./expression-functions.ts";
import { type ExpressionAst, ExpressionError, parseReporting } from "./expression.ts";
import { isObject, type Json } from "./json.ts";
import { MAX_TEXT_LENGTH } from "./text-functions.ts";

/** 値を見本の値にする。文字列全体が 1 つの `${式}` なら式の値、文字と混ざっていれば埋め込んだ文字列、それ以外はそのまま。 */
export function resolve(value: Json | undefined, scope: Scope): Json | undefined {
  if (typeof value !== "string" || !value.includes("${")) return value;
  const parts = segments(value);
  const [only] = parts;
  if (parts.length === 1 && only?.kind === "expression") return evaluate(only.source, scope);
  return parts.map((part) => (part.kind === "text" ? part.text : embedText(evaluate(part.source, scope)))).join("");
}

/**
 * 値の中の `${}` を、両実装と同じ報告を出して評価する（文字列全体が 1 つの式なら式の値、混ざれば埋め込んだ文字列、
 * 配列・オブジェクトは中まで）。両実装の SduiBinding と同じく、先に値全体を読んで構文の報告を出し（閉じていない `${` は
 * 文字のまま残して expressionSyntax）、そのあと評価の報告を出す。報告は report(code, 場所) に出す（場所は配列・オブジェクトの
 * 中なら `location.0`・`location.key`）。オブジェクトのキーは JSON.parse が作った順に回す（整数に見えるキーが先になるのは JS の決まり）。
 */
export function resolveReporting(
  value: Json,
  scope: Scope,
  context: Omit<EvaluationContext, "issues">,
  location: string,
  report: (code: string, location: string) => void,
  compileReports = true,
): Json {
  type Part = { text: string } | { ast: ExpressionAst | null; source: string };
  type Compiled =
    | { kind: "const"; value: Json }
    | { kind: "array"; items: Compiled[] }
    | { kind: "object"; fields: Array<[string, Compiled]> }
    | { kind: "template"; location: string; parts: Part[] };
  const compile = (v: Json, at: string): Compiled => {
    if (Array.isArray(v)) return { kind: "array", items: v.map((item, i) => compile(item, `${at}.${i}`)) };
    if (isObject(v)) return { kind: "object", fields: Object.entries(v).map(([k, child]) => [k, compile(child, `${at}.${k}`)]) };
    if (typeof v !== "string" || !v.includes("${")) return { kind: "const", value: v };
    const { parts, unclosed } = scanSegments(v);
    const out: Part[] = [];
    for (const part of parts) {
      if (part.kind === "text") {
        out.push({ text: part.text });
        continue;
      }
      const ast = parseReporting(part.source);
      if (typeof ast === "string" && compileReports) report(ast, at);
      out.push({ ast: typeof ast === "string" ? null : ast, source: part.source });
    }
    if (unclosed && compileReports) report("expressionSyntax", at);
    return { kind: "template", location: at, parts: out };
  };
  const evaluateAst = (ast: ExpressionAst | null, source: string, at: string): Json => {
    if (ast === null) return null;
    const issues: string[] = [];
    let result: Json = null;
    try {
      result = run(ast, scope, { ...context, issues }, { source, location: at });
    } catch (error) {
      if (!(error instanceof ExpressionError)) throw error;
    }
    for (const code of issues) report(code, at);
    return result;
  };
  const run2 = (c: Compiled): Json => {
    switch (c.kind) {
      case "const":
        return c.value;
      case "array":
        return c.items.map(run2);
      case "object": {
        // `__proto__` のキーも自分のキーとして置く（代入するとプロトタイプが変わる）。
        const out: Record<string, Json> = {};
        for (const [k, child] of c.fields) Object.defineProperty(out, k, { value: run2(child), enumerable: true, writable: true, configurable: true });
        return out;
      }
      case "template": {
        const [only] = c.parts;
        if (c.parts.length === 1 && only !== undefined && "ast" in only) return evaluateAst(only.ast, only.source, c.location);
        let text = "";
        for (const part of c.parts) {
          text += "text" in part ? part.text : embedText(evaluateAst(part.ast, part.source, c.location));
          if (text.length > MAX_TEXT_LENGTH) {
            report("evaluationStepLimit", c.location);
            return null;
          }
        }
        return text;
      }
    }
  };
  return run2(compile(value, location));
}

/** 画面の state の下のパス（13.1 節の bind。`a.b.0`）の値。読めないパス・無い値は null。式は組み立てずにたどる。 */
export function readStatePath(state: Json | undefined, path: Json | undefined): Json {
  if (typeof path !== "string" || !/^[A-Za-z_][A-Za-z0-9_]*(\.(?:[A-Za-z_][A-Za-z0-9_]*|0|[1-9][0-9]*))*$/.test(path)) return null;
  let current: Json = state ?? null;
  for (const key of path.split(".")) {
    if (Array.isArray(current) && /^[0-9]+$/.test(key)) current = current[Number(key)] ?? null;
    else if (isObject(current) && Object.hasOwn(current, key)) current = current[key] ?? null;
    else return null;
  }
  return current;
}
