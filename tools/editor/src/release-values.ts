// 公開の前に、式の値の型の食い違い（数と文字を + でつなぐ・文字と数を < で比べる など）を見つける純粋な関数。
// 式言語は暗黙の変換をしないので（5.3 節）、型が合わない演算は両 OS で黙って null か false になる。画面は崩れず、値だけが消える。
// React・D1 に触れない。release-check.ts の checkRelease が画面ごとに呼ぶ。
//
// 真偽として読む所（visible・sticky・if の condition・confirmLeave の when、式の中の ?: の条件・&& と || の左辺・!）に、いつも真の値（数・文字・配列・
// オブジェクトだけで null も false も無い）が来るときも知らせる。null と false だけが偽なので、0・''・空の配列で隠すつもりの書き方は効かない。
//
// 値の型は「あり得る型の組」（null・真偽・数・文字・配列・オブジェクト）で持つ。決めきれない所は全部の型（ANY）にし、
// 演算の両辺の組から「どの組み合わせでも成り立たない」ときだけ知らせる（誤って知らせないことを優先する）。
//
// - state の型: 画面の `state` の初めの値と、`setState` が書く値・入力の `bind`（部品の書く型。textField は文字、toggle は真偽など。
//   種類の分からない bind は ANY）・`scrollState`（オブジェクト）を重ねる。
//   `setState` の値の式が state を読むので、型の組が増えなくなるまで回す。書く先の頭を式で組み立てる `setState` があれば state は全部 ANY。
//   初めの値の配列の中は ANY（append などで変わる）。初めの値のオブジェクトに無く、どこからも書かないキーは null。
// - `env.now` は数。`data`・ほかの `env`・`item`・`args` などの名前は ANY。データの契約を渡したときは release-data.ts が見本の応答の型で引き直す（RootTypes）。
//   アプリの関数の結果も ANY。
// - 組み込みの関数は、結果の型と、引数が取れる型（VALUE_PARAMS）を持つ。取れない型しか来ない引数は知らせる（その呼び出しは null）。
// - 知らせた所の値は ANY として外へ伝える（1 つの誤りを外側の演算で何度も知らせない）。state の型を推すときは null（実際の値）。
// - 入力の部品の bind の先に、部品が読めない型の初めの値・setState の定数を入れている所も知らせる（checkBinds）。
// - 片方がいつも null の演算・引数は知らせない（書かれていない state は check-screens の別の検査が知らせ、`x == null` は守りの書き方）。

import { segments } from "./embedded-text.ts";
import { parseExpression } from "./expression.ts";
import { inferTypes, type RootTypes } from "./infer-types.ts";
import { isObject, type Json, visitObjects } from "./json.ts";
import { forEachExpressionString } from "./release-expressions.ts";
import { collectWrites, initialAt, inputBind, type StateTypes, stateTypes, stepsOf } from "./state-types.ts";
import { alwaysTruthy, describeTypes, T_ANY, truthyHint } from "./value-types.ts";

export interface ValueIssue {
  /** 場所（JSON Pointer）。 */
  path: string;
  kind: "value";
  message: string;
}

/** 値を真偽として読むキー（ノードの visible・sticky、if の condition、離れる前の確認の when）。式 1 つの値がいつも真なら知らせる。 */
const CONDITION_KEY = /\/(visible|sticky|condition|confirmLeave\/when)$/;

/** 式 1 つの値（場所が真偽として読むキーなら、いつも真かも見る）の食い違い。 */
export function valueProblems(value: string, path: string, state: StateTypes, roots: RootTypes | null = null): string[] {
  const problems: string[] = [];
  const parts = segments(value);
  for (const part of parts) {
    if (part.kind !== "expression") continue;
    const ast = parseExpression(part.source);
    if (ast === null) continue;
    const found = inferTypes(ast, state, T_ANY, roots);
    problems.push(...found.problems);
    if (parts.length === 1 && CONDITION_KEY.test(path) && found.problems.length === 0 && alwaysTruthy(found.types)) {
      const key = path.slice(path.lastIndexOf("/") + 1);
      problems.push(`${key} の \${${part.source.length > 40 ? `${part.source.slice(0, 40)}…` : part.source}} は${describeTypes(found.types)}で、いつも真（null と false だけが偽。${truthyHint(found.types)}）`);
    }
  }
  return problems;
}

/**
 * 入力の部品の bind の先に、部品が読めない型の値を初めの値か setState の定数で入れている所（13.1 節。報告して既定の表示）。
 * 例: toggle の bind に文字の "true"、slider の bind に文字の "50"。式で書く値・式で組み立てたパスは見ない。
 */
function checkBinds(document: Json, library: Json | null): ValueIssue[] {
  const initial = isObject(document) ? document.state : undefined;
  const { writes, dynamic } = collectWrites(document, library);
  if (dynamic) return [];
  const out: ValueIssue[] = [];
  visitObjects(document, (value, at) => {
    const input = inputBind(value);
    const steps = input === null ? [] : stepsOf(input.path);
    if (input !== null && steps.every((step) => step !== null)) {
      let types = initialAt(initial, steps);
      for (const write of writes) {
        if (write.source === "set" && write.value.kind === "types" && write.steps.length === steps.length && write.steps.every((step, i) => step === steps[i])) {
          types |= write.value.types;
        }
      }
      const wrong = types === T_ANY ? 0 : types & ~input.reads;
      if (wrong !== 0) {
        out.push({
          path: `${at}/props/bind`,
          kind: "value",
          message: `${input.type} の bind の state.${input.path} に、初めの値か setState で${describeTypes(wrong)}を入れているが、${input.type} が読めるのは${describeTypes(input.reads)}だけ（報告して既定の表示になる）`,
        });
      }
    }
  }, (_, at) => at !== "/state");
  return out;
}

/** 画面ドキュメントの式の、型の食い違い。library は部品の束（`{ components }`。画面が使う束の部品も state に書く）。 */
export function checkValues(document: Json, library: Json | null = null): ValueIssue[] {
  const state = stateTypes(document, library);
  const out: ValueIssue[] = [];
  forEachExpressionString(document, (value, path) => {
    const seen = new Set<string>();
    for (const message of valueProblems(value, path, state)) {
      if (seen.has(message)) continue;
      seen.add(message);
      out.push({ path, kind: "value", message });
    }
  });
  out.push(...checkBinds(document, library));
  return out;
}
