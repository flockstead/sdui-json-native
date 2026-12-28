// 式から呼べる関数（仕様の 5.5・5.6 節）と、関数・評価が出す報告の受け口。React に触れない。

import { ARRAY_FUNCTIONS, contains, exceedsArrayLimit, joinItems, toNumber, TRIM } from "./array-functions.ts";
import { formatDate } from "./date-format.ts";
import { embedText } from "./embedded-text.ts";
import { isObject, type Json } from "./json.ts";
import { ceil, floor, formatCurrency, formatNumber, max, min, round } from "./number-format.ts";
import { Pattern, PatternSyntaxError } from "./pattern.ts";
import { encodeURL, halfwidth, MAX_TEXT_LENGTH, replaceText, substring } from "./text-functions.ts";
import { durationParts, formatDuration, relativeTime, timestamp } from "./time-format.ts";

/**
 * 式の評価が黙って null・false にしたもの（画面の状態をたどる検査が集める。両実装の SduiEvaluationNote）。
 * kind は undefinedRead（無いキー・中を持たない値のメンバを読んだ。detail は読んだパス）・typeMismatch（detail は演算子）・
 * comparedText（文字の定数と == ・!= で比べた。detail はその文字）。wholePath は式の全体がパス 1 つか。
 */
export interface EvaluationNote {
  readonly kind: "undefinedRead" | "typeMismatch" | "comparedText";
  readonly detail: string;
  readonly location: string;
  readonly source: string;
  readonly wholePath: boolean;
}

/**
 * 両実装と同じ報告を出して評価するときの付け足し（画面のテストの実行器が使う）。issues に報告の code を足す。
 * functions はアプリの関数、strings は `t()` の文言の引き方（無ければ空の表で、`t()` は missingString）。
 * これを渡すと、知らない関数は unknownFunction を報告する（見本の描画では渡さず、黙って null）。
 */
export interface EvaluationContext {
  readonly issues: string[];
  readonly functions?: Readonly<Record<string, (args: Json[]) => Json>>;
  readonly strings?: (key: string) => string | null;
  /** 黙って null・false にしたものを受け取る先（画面の状態をたどる検査だけが付ける。報告にはしない）。 */
  readonly probe?: (note: EvaluationNote) => void;
}

export const finite = (n: number): Json => (Number.isFinite(n) ? n : null);


/** 引数を 1 つ取る関数。引数の数が違えば null。 */
export const unary =
  (f: (a: Json) => Json) =>
  (args: Json[]): Json =>
    args.length === 1 ? f(args[0] ?? null) : null;

/** ロケールに依存しない、コードポイントごとの変換（1 文字ずつ変えるので、語末のσのような文脈の規則は使わない）。 */
const caseMap = (upper: boolean) =>
  unary((a) => (typeof a === "string" ? [...a].map((c) => (upper ? c.toUpperCase() : c.toLowerCase())).join("") : null));

/** 式から呼べる関数（名前 → 実装）。知らない名前は null。 */
const FUNCTIONS: Readonly<Record<string, (args: Json[]) => Json>> = {
  length: unary((a) => {
    if (typeof a === "string") return [...a].length;
    if (Array.isArray(a)) return a.length;
    if (isObject(a)) return Object.keys(a).length;
    return null;
  }),
  isEmpty: unary((a) => a === null || a === "" || (Array.isArray(a) && a.length === 0) || (isObject(a) && Object.keys(a).length === 0)),
  trim: unary((a) => (typeof a === "string" ? a.replace(TRIM, "") : null)),
  contains,
  toNumber: unary(toNumber),
  formatNumber,
  round, floor, ceil, min, max, halfwidth,
  formatCurrency,
  formatDate,
  timestamp,
  durationParts,
  formatDuration,
  relativeTime,
  lowercase: caseMap(false),
  uppercase: caseMap(true),
  substring,
};

/** 見本の評価器が評価する組み込み関数の名前（能力表 schema/capabilities.json との突き合わせに使う）。 */
export function previewFunctionNames(): string[] {
  return [...Object.keys(FUNCTIONS), ...Object.keys(ARRAY_FUNCTIONS), "replace", "encodeURL", "join"];
}

export function call(name: string, args: Json[], budget: { work: number }, context?: EvaluationContext): Json {
  // 名前は式に書かれた文字列なので、Object の組み込みのキー（toString など）を引かない。
  if (Object.hasOwn(FUNCTIONS, name)) return (FUNCTIONS[name] as (args: Json[]) => Json)(args);
  if (Object.hasOwn(ARRAY_FUNCTIONS, name)) {
    const result = (ARRAY_FUNCTIONS[name] as (args: Json[]) => Json)(args);
    if (Array.isArray(result) && exceedsArrayLimit(result.length, args)) {
      context?.issues.push("evaluationStepLimit");
      return null;
    }
    return result;
  }
  if (name === "matches") return matches(args, budget, context);
  if (name === "replace" || name === "encodeURL" || name === "join") {
    const result = name === "replace" ? replaceText(args) : name === "join" ? joinItems(args, embedText, MAX_TEXT_LENGTH) : encodeURL(args, embedText);
    if (result === undefined) context?.issues.push("evaluationStepLimit");
    return result ?? null;
  }
  if (context === undefined) return null;
  if (name === "t") return translate(args, context);
  const app = context.functions !== undefined && Object.hasOwn(context.functions, name) ? context.functions[name] : undefined;
  if (app !== undefined) {
    try {
      return app(args);
    } catch {
      context.issues.push("functionFailed");
      return null;
    }
  }
  context.issues.push("unknownFunction");
  return null;
}

/** `matches(text, pattern)`（5.6 節）。パターンの誤りは invalidPattern、照合の仕事量の上限は evaluationStepLimit で null。 */
function matches(args: Json[], budget: { work: number }, context?: EvaluationContext): Json {
  const [text, source] = args;
  if (args.length !== 2 || typeof text !== "string" || typeof source !== "string") return null;
  let pattern: Pattern;
  try {
    pattern = Pattern.compile(source);
  } catch (error) {
    if (!(error instanceof PatternSyntaxError)) throw error;
    context?.issues.push("invalidPattern");
    return null;
  }
  const result = pattern.matches(text, budget);
  if (result === null) {
    context?.issues.push("evaluationStepLimit");
    return null;
  }
  return result;
}

/** `t(key, 値…)`（16 節）。キーが無い・`{番号}` の引数が無いときは missingString。 */
function translate(args: Json[], context: EvaluationContext): Json {
  const key = args[0];
  if (typeof key !== "string") return null;
  let template: string | null;
  try {
    template = context.strings?.(key) ?? null;
  } catch {
    context.issues.push("functionFailed");
    return null;
  }
  if (template === null) {
    context.issues.push("missingString");
    return null;
  }
  const missing: number[] = [];
  const text = formatString(template, args.slice(1), missing);
  if (text === null) {
    context.issues.push("evaluationStepLimit");
    return null;
  }
  for (let i = 0; i < missing.length; i++) context.issues.push("missingString");
  return text;
}

/** 文言の `{番号}` を引数で置き換える（`{{`・`}}` は `{`・`}`）。長さの上限を超えたら null。両実装の SduiStrings.format と同じ。 */
function formatString(template: string, args: Json[], missing: number[]): string | null {
  let out = "";
  let i = 0;
  while (i < template.length) {
    const c = template[i] as string;
    const next = template[i + 1];
    if ((c === "{" && next === "{") || (c === "}" && next === "}")) {
      if (out.length + 1 > MAX_TEXT_LENGTH) return null;
      out += c;
      i += 2;
      continue;
    }
    if (c === "{") {
      let j = i + 1;
      let index = 0;
      while (j < template.length && /[0-9]/.test(template[j] as string)) {
        index = Math.min(index * 10 + Number(template[j]), 2147483647);
        j++;
      }
      if (j > i + 1 && template[j] === "}") {
        if (index < args.length) {
          const text = embedText(args[index] ?? null);
          if (out.length + text.length > MAX_TEXT_LENGTH) return null;
          out += text;
        } else missing.push(index);
        i = j + 1;
        continue;
      }
    }
    if (out.length + 1 > MAX_TEXT_LENGTH) return null;
    out += c;
    i++;
  }
  return out;
}
