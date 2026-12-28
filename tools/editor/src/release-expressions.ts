// 公開の前に、画面ドキュメントの式（`${…}`）を読み、両実装で必ず null になる書き方を見つける純粋な関数。
// React・D1 に触れない。release-check.ts から呼ぶ。
//
// 今見るもの:
// - 読めない式: 構文の誤り、長さ（UTF-16 で 2048）や入れ子の上限超え（5.5 節）。両実装は `expressionSyntax` などを報告して null にする。
// - 知らない関数: 組み込み（能力表 schema/capabilities.json の functions）にも、アプリの関数（options.functions）にも無い名前。
//   両実装は `unknownFunction` を報告して null にする。アプリの関数を渡さないときは、組み込みでない名前を全部知らせる。
// - 引数の数の違い: 組み込みの関数を、能力表の minArgs〜maxArgs の外の数で呼んでいる。両実装は報告なしで null にする。
// - 閉じていない `${`: 両実装は `${` から後ろを文字のまま描き、`expressionSyntax` を報告する（3 節）。`$${` は文字の `${`。
// - 言語を省いた formatDate: 日本語の文字のある画面で、月の名前・曜日・午前午後（`MMM`・`E`・`a`）を出す書式を言語なしで
//   呼んでいる。両実装は英語（`Dec`・`Sat`・`PM`）で出す（5.4 節。誤りではないが、日本語の画面ではたいてい書き忘れ）。
//
// 両実装が式として読まない所（state の初めの値・部品の args の既定値・scrollTo/swipeCard の target・alert/haptic の style）は見ない。

import capabilities from "../../../schema/capabilities.json" with { type: "json" };
import { FILTER_OPERATORS } from "./array-functions.ts";
import { canonicalJson } from "./canonical-json.ts";
import { type Json, type JsonObject, visitValues } from "./json.ts";
import { functionHint } from "./release-names.ts";
import { expressionsIn, hasUnclosedExpression } from "./embedded-text.ts";
import { type ExpressionAst, expressionCalls, expressionProblem, MAX_LENGTH, parseExpression } from "./expression.ts";

export interface ExpressionIssue {
  /** 場所（JSON Pointer）。 */
  path: string;
  kind: "expression" | "function";
  message: string;
}

export interface FunctionCapability {
  name: string;
  minArgs: number;
  /** null は上限なし。 */
  maxArgs: number | null;
  since: string;
}

/** 能力表の組み込み関数。 */
export const BUILTIN_FUNCTIONS: ReadonlyMap<string, FunctionCapability> = new Map(
  (capabilities.functions as FunctionCapability[]).map((f) => [f.name, f]),
);

/**
 * 両実装が `${}` を評価せず文字のまま読む所（見ない）。画面の `state` の初めの値（5.4 節）と部品の `args` の既定値（1.6 節）は
 * 場所で飛ばし、ここにはアクションの type ごとのキーを書く。
 */
const LITERAL_KEYS: Readonly<Record<string, readonly string[]>> = {
  scrollTo: ["target"],
  swipeCard: ["target"],
  alert: ["style"],
  haptic: ["style"],
};
const COMPONENT_ARGS = /^\/components\/[^/]+\/args$/;

const argsText = (f: FunctionCapability): string =>
  f.maxArgs === null ? `${f.minArgs} 個以上` : f.minArgs === f.maxArgs ? `${f.minArgs} 個` : `${f.minArgs}〜${f.maxArgs} 個`;

/** 読めない式の理由。構文の誤りは、見つかった所（何文字目の何）と、よくある書き違いの手がかりを添える。 */
function unreadable(source: string): string {
  const problem = expressionProblem(source);
  if (problem === null || problem.code === "tooLong") return `長さが上限（${MAX_LENGTH}）を超えている`;
  if (problem.code !== "expressionSyntax") return "入れ子が深すぎる";
  const offset = problem.offset;
  if (offset === null) return "構文が誤っている";
  if (offset >= source.length) return "構文が誤っている：式が途中で終わっている";
  // 何文字目はコードポイントで数える（1 始まり。サロゲートの対を 2 つに数えない）。見せる字もコードポイント 1 つ。
  const near = [...source.slice(offset)][0] ?? "";
  const at = `${[...source.slice(0, offset)].length + 1} 文字目の「${near}」で構文が誤っている`;
  const method = near === "(" && /\.[A-Za-z_][A-Za-z0-9_]*$/.test(source.slice(0, offset));
  const hint = near === "=" && source[offset + 1] === ">" ? ARROW_HINT : method ? METHOD_HINT : (wordHint(source, offset) ?? HINTS[near]);
  return hint === undefined ? at : `${at}。${hint}`;
}

const METHOD_HINT = "値に付けるメソッドは無い。関数は `uppercase(state.name)` のように名前で呼ぶ";
const ARROW_HINT = "式に関数（`=>`）は書けない。配列の項目を並べるなら list・column の items と template を使う";
/** ほかの言語の `and`・`or`・`not`・`?.` で書いた所の手がかり。 */
function wordHint(source: string, offset: number): string | undefined {
  const before = source.slice(0, offset);
  const after = source.slice(offset);
  if (/^and\b/i.test(after)) return HINTS["&"];
  if (/^or\b/i.test(after)) return HINTS["|"];
  if (/(?:^|[^.\w])not\s+$/i.test(before)) return "否定は `!`";
  if (after.startsWith(".") && before.endsWith("?")) return "`?.` でなく `.` と書く（途中が null なら全体が null になる）";
  return undefined;
}

/** よくある書き違いの手がかり（式に書けないもの。5 節）。 */
const HINTS: Readonly<Record<string, string>> = {
  "[": "式に配列のリテラル `[…]` は書けない（`[` は添字 `a[i]` だけ）。決まった並びは、ノードの let に `[\"a\", \"b\"]` と書いて let.名前 で読む（1 から n の数は range(1, n)）。空の既定値は書かず null のままにする（list の items は null なら項目なし）",
  "{": "式にオブジェクトのリテラル `{…}` は書けない。値は state か data に置いて読む",
  '"': "式の中の文字列は `'` で囲む",
  "=": "比べるのは `==`、代入は式でなく setState で書く",
  "`": "文字と式を混ぜるなら、`合計 ${state.total} 円` のように、文字の中に ${…} を置く",
  "&": "かつは `&&`",
  "|": "または は `||`",
};

const BUILTIN_NAMES: ReadonlySet<string> = new Set(BUILTIN_FUNCTIONS.keys());

/** 文字の中を探す関数。 */
const SEARCHES: ReadonlySet<string> = new Set(["replace", "split", "matches", "contains"]);

/** 式の中の文字のリテラルに `${` があるか。 */
function quotesTemplate(ast: unknown): boolean {
  if (Array.isArray(ast)) return ast.some(quotesTemplate);
  if (typeof ast !== "object" || ast === null) return false;
  const node = ast as Record<string, unknown>;
  // 置き換える・分ける・探す相手の文字（`replace(s, '${name}', x)`）は、わざと書いた `${` とみなす。
  if (node.kind === "call" && SEARCHES.has(node.name as string)) return (node.args as unknown[]).some((arg) => (arg as ExpressionAst).kind !== "lit" && quotesTemplate(arg));
  if (node.kind === "lit") return typeof node.value === "string" && node.value.includes("${");
  return Object.values(node).some(quotesTemplate);
}

/** 1 つの式を検査する（場所は呼ぶ側が付ける）。 */
export function checkExpression(source: string, appFunctions: ReadonlySet<string> | null = null): Array<Omit<ExpressionIssue, "path">> {
  const calls = expressionCalls(source);
  if (calls === null) {
    return [{ kind: "expression", message: `式 \${${clip(source)}} を読めない（${unreadable(source)}）。両 OS で null になる` }];
  }
  const out: Array<Omit<ExpressionIssue, "path">> = [];
  if (quotesTemplate(parseExpression(source))) {
    out.push({ kind: "expression", message: "式の中の文字に書いた ${…} は、計算されずにそのまま出る。式の中でつなぐなら 'あと ' + formatNumber(x) + ' 点'、式の外に出せるなら「あと ${x} 点」と書く" });
  }
  const seen = new Set<string>();
  for (const call of calls) {
    const builtin = BUILTIN_FUNCTIONS.get(call.name);
    if (builtin !== undefined) {
      if (call.args < builtin.minArgs || (builtin.maxArgs !== null && call.args > builtin.maxArgs)) {
        const once = `arity:${call.name}:${call.args}`;
        if (seen.has(once)) continue;
        seen.add(once);
        out.push({ kind: "function", message: `${call.name} を引数 ${call.args} 個で呼んでいるが、引数は ${argsText(builtin)}（いつも null）` });
      }
      const op = call.name === "filter" && call.args === 4 ? call.argAsts[2] : undefined;
      if (op?.kind === "lit" && !FILTER_OPERATORS.includes(op.value as string)) {
        const once = `filter:${canonicalJson(op.value)}`;
        if (seen.has(once)) continue;
        seen.add(once);
        out.push({ kind: "function", message: `filter の比べ方に書けるのは ${FILTER_OPERATORS.join("・")} で、${canonicalJson(op.value)} は読めない（いつも null）` });
      }
      continue;
    }
    if (appFunctions?.has(call.name)) continue;
    const once = `unknown:${call.name}`;
    if (seen.has(once)) continue;
    seen.add(once);
    out.push({
      kind: "function",
      message:
        appFunctions === null
          ? `${call.name} は組み込みの関数に無い（アプリが登録していなければ null）${functionHint(call.name, BUILTIN_NAMES)}`
          : `${call.name} は組み込みの関数にもアプリの関数にも無い（いつも null）${functionHint(call.name, new Set([...BUILTIN_NAMES, ...appFunctions]))}`,
    });
  }
  return out;
}

function clip(source: string): string {
  return source.length > 40 ? `${source.slice(0, 40)}…` : source;
}

/**
 * 画面ドキュメント（か骨格）の中で、両実装が式として読む文字をたどる（state の初めの値・部品の args の既定値・LITERAL_KEYS は飛ばす）。
 * 要るライブラリの版（release-library.ts）も同じ所を見る。
 */
export function forEachExpressionString(document: Json, visitor: (value: string, path: string) => void): void {
  const isLiteral = ({ type }: JsonObject, key: string): boolean => typeof type === "string" && Object.hasOwn(LITERAL_KEYS, type) && LITERAL_KEYS[type]?.includes(key) === true;
  visitValues(
    document,
    (value, path) => {
      if (typeof value === "string" && value.includes("${")) visitor(value, path);
    },
    (key, at, node) => !isLiteral(node, key) && at !== "/state" && !COMPONENT_ARGS.test(at),
  );
}

/** 日本語の文字（かな・漢字）。 */
const JAPANESE = /[぀-ヿ㐀-鿿]/;

/** 木の文字（式の外も含む）に日本語の文字があるか。 */
function hasJapanese(document: Json): boolean {
  let found = false;
  visitValues(document, (value) => {
    if (typeof value === "string") found ||= JAPANESE.test(value);
    return !found;
  });
  return found;
}

/** 書式が言語で変わる字（月の名前 `MMM`・`MMMM`、曜日 `E`、午前午後 `a`）を使うか。`'…'` の中は文字のまま。 */
function namesWords(format: string): boolean {
  const bare = format.replace(/'[^']*'/g, "");
  return /MMM|E|a/.test(bare);
}

/** 式の中の、言語を渡していない（省く・null）・言語で変わる書式の formatDate の書式。 */
function formatsWithoutLanguage(source: string): string[] {
  return (expressionCalls(source) ?? []).flatMap(({ name, argAsts: [, format, language] }) => {
    const omitted = language === undefined || (language.kind === "lit" && language.value === null);
    return name === "formatDate" && omitted && format?.kind === "lit" && typeof format.value === "string" && namesWords(format.value) ? [format.value] : [];
  });
}

/** 画面ドキュメント（か骨格）の中の式をすべて検査する。 */
export function checkExpressions(document: Json, appFunctions: ReadonlySet<string> | null = null): ExpressionIssue[] {
  const out: ExpressionIssue[] = [];
  const japanese = hasJapanese(document);
  forEachExpressionString(document, (value, path) => {
    for (const source of expressionsIn(value)) {
      for (const issue of checkExpression(source, appFunctions)) out.push({ path, ...issue });
      if (!japanese) continue;
      for (const format of formatsWithoutLanguage(source)) {
        out.push({ path, kind: "function", message: `formatDate の書式 '${format}' は月の名前・曜日・午前午後を言語で書くが、言語を渡していない（英語で出る。日本語なら 3 つ目の引数に 'ja' か env.locale）` });
      }
    }
    if (hasUnclosedExpression(value)) out.push({ path, kind: "expression", message: "閉じていない ${ がある（後ろは文字のまま出る。文字の ${ は $${ と書く）" });
  });
  return out;
}
