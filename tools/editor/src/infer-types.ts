// 式 1 つの値の型を推し、成り立たない演算・引数を知らせる。決まりは release-values.ts の頭。

import { chainOf, type ChainStep } from "./expression-reads.ts";
import type { ExpressionAst } from "./expression.ts";
import { BUILTIN_FUNCTIONS } from "./release-expressions.ts";
import type { StateTypes, Step } from "./state-types.ts";
import { alwaysTruthy, describeTypes, NON_NULL_WHEN_FITS, T_ANY, T_ARRAY, T_BOOL, T_NULL, T_NUMBER, T_OBJECT, T_STRING, truthyHint, typeOfValue, VALUE_PARAMS, VALUE_RESULTS, type ValueTypes } from "./value-types.ts";

/** state のほかの名前（`data`・`item`・`args`）の型を引く道具（データの契約の見本から。release-data.ts）。 */
export interface RootTypes {
  roots: ReadonlySet<string>;
  /** 名前の後の並びの値の型。決めないなら null（何でも）。 */
  at(root: string, steps: readonly ChainStep[]): ValueTypes | null;
}

/** 式の型と、型の食い違い（場所の無い文言）。roots を渡すと、state のほかの名前の型もそこから引く。 */
export function inferTypes(
  ast: ExpressionAst,
  state: StateTypes,
  poison: ValueTypes = T_ANY,
  roots: RootTypes | null = null,
): { types: ValueTypes; problems: string[] } {
  const problems: string[] = [];
  const visit = (node: ExpressionAst): ValueTypes => {
    switch (node.kind) {
      case "lit":
        return typeOfValue(node.value);
      case "name":
        return node.name === "state" ? T_OBJECT : T_ANY;
      case "member": {
        const steps = stateSteps(node);
        if (steps !== null) {
          // 段の中の [式] も検査する。
          for (let at: ExpressionAst = node; at.kind === "member"; at = at.target) if (typeof at.key !== "string") visit(at.key);
          for (let i = 1; i < steps.length; i++) {
            if (scalarMember(memberAt(node, steps.length - 1 - i), state.at(steps.slice(0, i)))) return poison;
          }
          return state.at(steps);
        }
        // 今の時刻はライブラリが数で入れる（5.4 節）。アプリのテストの env に無いことはある。
        const now = typeof node.key === "string" ? node.key : node.key.kind === "lit" ? node.key.value : null;
        if (now === "now" && node.target.kind === "name" && node.target.name === "env") return T_NUMBER | T_NULL;
        const chain = roots === null ? null : chainOf(node, roots.roots);
        if (roots !== null && chain !== null) {
          for (let at: ExpressionAst = node; at.kind === "member"; at = at.target) if (typeof at.key !== "string") visit(at.key);
          return roots.at(chain.root, chain.steps) ?? T_ANY;
        }
        const target = visit(node.target);
        if (typeof node.key !== "string") visit(node.key);
        if (scalarMember(node, target)) return poison;
        return target & (T_ARRAY | T_OBJECT) ? T_ANY : T_NULL;
      }
      case "call": {
        const args = node.args.map(visit);
        const params = VALUE_PARAMS[node.name] ?? [];
        const result = VALUE_RESULTS[node.name];
        const arity = BUILTIN_FUNCTIONS.get(node.name);
        if (result === undefined || arity === undefined) return T_ANY;
        // 引数の数の違いは式の検査（release-expressions.ts）が知らせる。値は null。
        if (args.length < arity.minArgs || (arity.maxArgs !== null && args.length > arity.maxArgs)) return T_NULL;
        for (let i = 0; i < Math.min(args.length, params.length); i++) {
          const accepted = params[i] ?? T_ANY;
          const given = args[i] ?? T_ANY;
          if ((accepted & given) === 0 && given !== T_NULL) {
            problems.push(`${node.name} の ${i + 1} つ目の引数 ${show(node.args[i])} は${describeTypes(given)}だが、${describeTypes(accepted)}しか取らない（いつも null）`);
            return poison;
          }
        }
        if (node.name === "formatDate" && args[0] !== undefined && args[0] & T_NUMBER && !(args[0] & ~(T_NUMBER | T_NULL)) && (args[3] ?? T_NULL) === T_NULL) {
          problems.push(`formatDate に数（ミリ秒）の ${show(node.args[0])} を渡しているが、時差が無いので何日か決まらない（いつも null。4 つ目の引数に '+09:00' か、アプリが渡す時差を書く）`);
          return poison;
        }
        // 取れる型だけが来るなら null にならない関数（引数の型の誤りでだけ null を返すもの）。
        const fits = params.every((accepted, i) => i >= args.length || ((args[i] ?? T_ANY) & ~accepted) === 0);
        return fits && NON_NULL_WHEN_FITS.has(node.name) ? result & ~T_NULL : result;
      }
      case "unary": {
        const operand = visit(node.operand);
        if (node.op === "!") {
          truthiness(node.operand, operand, "!");
          return T_BOOL;
        }
        if (!(operand & T_NUMBER) && operand !== T_NULL) {
          problems.push(`-${show(node.operand)} の ${show(node.operand)} は${describeTypes(operand)}で、数でない（いつも null）`);
          return poison;
        }
        return T_NUMBER | (operand & ~T_NUMBER ? T_NULL : 0);
      }
      case "cond":
        truthiness(node.test, visit(node.test), "?:");
        return visit(node.then) | visit(node.else);
      case "binary":
        return binary(node.op, node.left, node.right);
    }
  };
  /**
   * 文字・数・真偽（と null）にしかならない値のメンバを読む（`state.err.text` の err が文字）。中を持たないのでいつも null（5.3 節）。
   * いつも null の値（書いていない state）は別の検査が知らせるので見ない。data・item などの契約の見本から引く名前は release-data.ts が知らせる。
   */
  const scalarMember = (member: ExpressionAst, target: ValueTypes): boolean => {
    if (member.kind !== "member" || target === T_NULL) return false;
    // ほかの言語の書き方。配列にも文字にも length という中身は無い。
    if (member.key === "length" && target & (T_ARRAY | T_STRING) && !(target & T_OBJECT)) {
      problems.push(`${show(member)} は読めない（いつも null）。数えるなら length(${show(member.target)}) と書く`);
      return true;
    }
    if (target & (T_ARRAY | T_OBJECT)) return false;
    problems.push(`${show(member.target)} は${describeTypes(target)}で、${show(member)} は読めない（中を持つのは配列・オブジェクトだけ。いつも null）`);
    return true;
  };
  /** 真偽として読む所（?: の条件・&&・||・!）に、いつも真の値（null でも false でもない）が来るなら知らせる。 */
  const truthiness = (node: ExpressionAst, types: ValueTypes, where: string): void => {
    if (!alwaysTruthy(types)) return;
    problems.push(`${where} の ${show(node)} は${describeTypes(types)}で、いつも真（null と false だけが偽。${truthyHint(types)}）`);
  };
  const binary = (op: string, leftAst: ExpressionAst, rightAst: ExpressionAst): ValueTypes => {
    const left = visit(leftAst);
    const right = visit(rightAst);
    const both = (bit: number): boolean => (left & bit) !== 0 && (right & bit) !== 0;
    // 片方がいつも null（書いていない state・null の定数）なら知らせない（書かれていない state は別の検査が知らせ、`== null` は守りの書き方）。
    const nullSide = left === T_NULL || right === T_NULL;
    const pair = `${show(leftAst)}（${describeTypes(left)}）と ${show(rightAst)}（${describeTypes(right)}）`;
    switch (op) {
      case "&&":
      case "||":
        // 右辺（`a || '既定'` の既定）は見ない。左辺が 0・'' で偽になるつもりの書き方を見つける。
        truthiness(leftAst, left, op);
        if (!alwaysTruthy(left) && rightAst.kind === "lit" && (typeof rightAst.value === "string" || typeof rightAst.value === "number")) {
          // ?? は null だけを置き換える。左辺が false になりうるなら ?: で書く。
          const right = op === "&&" ? `${show(leftAst)} ? ${show(rightAst)} : ''` : left & T_BOOL ? `${show(leftAst)} ? '…' : ${show(rightAst)}` : `${show(leftAst)} ?? ${show(rightAst)}`;
          problems.push(`${op} は true か false になり、${show(rightAst)} は出ない（${right} と書く）`);
        }
        return T_BOOL;
      case "??":
        return (left & ~T_NULL) | (left & T_NULL ? right : 0);
      case "==":
      case "!=":
        if ((left & right) === 0 && !nullSide) {
          problems.push(`${pair}を ${op} で比べているが、型が違うので いつも ${op === "==" ? "false" : "true"}（暗黙の変換はしない）`);
        }
        return T_BOOL;
      case "<":
      case "<=":
      case ">":
      case ">=":
        if (!both(T_NUMBER) && !both(T_STRING) && !nullSide) {
          problems.push(`${pair}を ${op} で比べているが、比べられるのは数どうし・文字どうしだけ（いつも false）`);
        }
        return T_BOOL;
      case "+":
        if (!both(T_NUMBER) && !both(T_STRING) && !nullSide) {
          const hint = (left | right) & T_STRING ? "。文字にするなら formatNumber を使うか、式の外の文字に「あと ${…} 点」のように書く" : "";
          problems.push(`${pair}を + でつないでいるが、+ は数どうし・文字どうしだけ（いつも null${hint}）`);
          return poison;
        }
        return (both(T_NUMBER) ? T_NUMBER : 0) | (both(T_STRING) ? T_STRING : 0) | T_NULL;
      default:
        if (!both(T_NUMBER) && !nullSide) {
          const hint = (left | right) & T_STRING ? "。文字の数は toNumber で数にする" : "";
          problems.push(`${pair}を ${op} で計算しているが、計算できるのは数どうしだけ（いつも null${hint}）`);
          return poison;
        }
        return T_NUMBER | T_NULL;
    }
  };
  const types = visit(ast);
  return { types, problems };
}

/** `state.a.b`・`state['a'].0` の段。根が state でない・state 自身なら null。 */
function stateSteps(node: ExpressionAst): Step[] | null {
  const steps: Step[] = [];
  let at = node;
  while (at.kind === "member") {
    const key = at.key;
    if (typeof key === "string") steps.push(key);
    else if (key.kind === "lit" && typeof key.value === "string") steps.push(key.value);
    // `[0]` は配列だけを引き、オブジェクトのキー "0" は引かない（5.3 節）。どの段にも当たる段として扱う。
    else steps.push(null);
    at = at.target;
  }
  if (at.kind !== "name" || at.name !== "state") return null;
  return steps.reverse();
}

/** member の並びを外側から skip 段たどった所（`state.a.b.c` の 1 段なら `state.a.b`）。 */
function memberAt(node: ExpressionAst, skip: number): ExpressionAst {
  let at = node;
  for (let i = 0; i < skip && at.kind === "member"; i++) at = at.target;
  return at;
}

/** 構文木を短い式の文字に戻す（文言用）。 */
function show(node: ExpressionAst | undefined): string {
  const text = node === undefined ? "" : render(node, 0);
  return text.length > 40 ? `${text.slice(0, 40)}…` : text;
}

function render(node: ExpressionAst, depth: number): string {
  if (depth > 16) return "…";
  switch (node.kind) {
    case "lit":
      return typeof node.value === "string" ? `'${node.value.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'` : JSON.stringify(node.value);
    case "name":
      return node.name;
    case "member":
      return typeof node.key === "string" ? `${render(node.target, depth + 1)}.${node.key}` : `${render(node.target, depth + 1)}[${render(node.key, depth + 1)}]`;
    case "call":
      return `${node.name}(${node.args.map((arg) => render(arg, depth + 1)).join(", ")})`;
    case "unary":
      return `${node.op}${render(node.operand, depth + 1)}`;
    case "binary":
      return `(${render(node.left, depth + 1)} ${node.op} ${render(node.right, depth + 1)})`;
    case "cond":
      return `(${render(node.test, depth + 1)} ? ${render(node.then, depth + 1)} : ${render(node.else, depth + 1)})`;
  }
}
