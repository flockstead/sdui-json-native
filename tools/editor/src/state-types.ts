// 画面の state の型：初めの値と、setState・入力の bind・scrollState が書く値を重ねる。決まりは release-values.ts の頭。

import { valueAt } from "./array-functions.ts";
import { componentName } from "./component-type.ts";
import { segments } from "./embedded-text.ts";
import { pickerOptionPath } from "./explore-inputs.ts";
import { type ExpressionAst, parseExpression } from "./expression.ts";
import { inferTypes } from "./infer-types.ts";
import { isObject, type Json, objectOf } from "./json.ts";
import { T_ANY, T_ARRAY, T_BOOL, T_NULL, T_NUMBER, T_OBJECT, T_STRING, typeOfValue, type ValueTypes } from "./value-types.ts";

/** state の下のパスの 1 段。null は式で組み立てた段（どのキーにも当たる）。 */
export type Step = string | null;

/** state へ書く所：パスと、書く値の型（式なら前の回の state の型で推す）。 */
interface Write {
  steps: Step[];
  /** 書く所の種類（入力の bind・setState・scrollState）。 */
  source: "bind" | "set" | "scroll";
  value: { kind: "types"; types: ValueTypes } | { kind: "expression"; ast: ExpressionAst };
}

/** state の型を引く道具。 */
export interface StateTypes {
  /** state の下のパス（段の並び）の値の型。 */
  at(steps: readonly Step[]): ValueTypes;
}

/** 木をたどる深さの上限（壊れた入力でも止まる）。 */
const MAX_DEPTH = 256;
/** 型の組が増えなくなるまで回す回数の上限（超えたら書く所を全部 ANY にする）。 */
const MAX_ROUNDS = 12;

/** `state.` を省いたパス（`a.b.0`・`fav.${id}`）を段に分ける。式を含む段は null。 */
export function stepsOf(path: string): Step[] {
  // 式の中の `.`（`fav.${args.id}`）で切らないように、式を印に置き換えてから切る。
  const marked = segments(path).map((part) => (part.kind === "text" ? part.text : "\u0000")).join("");
  return marked.split(".").map((part) => (part.includes("\u0000") ? null : part));
}

/** 文字の値（`${}` を含みうる）の型。全体が 1 つの式なら式の型、ほかは文字（3 節）。 */
function templateValue(value: string): Write["value"] {
  const parts = segments(value);
  const only = parts.length === 1 ? parts[0] : undefined;
  if (only?.kind === "expression") {
    const ast = parseExpression(only.source);
    return ast === null ? { kind: "types", types: T_NULL } : { kind: "expression", ast };
  }
  return { kind: "types", types: T_STRING };
}

/** 入力の部品の bind：書く先、書く値の型、読める値の型（13.1 節。外の型は報告して既定の表示）。 */
export interface InputBind {
  type: string;
  path: string;
  writes: ValueTypes;
  reads: ValueTypes;
}

/** `range` が真・偽・式のどれか。 */
function rangeOf(props: Readonly<Record<string, Json>>): boolean | null {
  const range = props.range;
  if (range === undefined || range === null || range === false) return false;
  return range === true ? true : null;
}

/** ノードが種類の分かる入力の部品なら、その bind（13.1 節）。 */
export function inputBind(node: Json): InputBind | null {
  if (!isObject(node) || typeof node.type !== "string" || !isObject(node.props)) return null;
  const props = node.props;
  const path = props.bind;
  if (typeof path !== "string") return null;
  const scalar = T_STRING | T_NUMBER | T_BOOL;
  switch (node.type) {
    case "textField":
      return { type: node.type, path, writes: T_STRING, reads: scalar | T_NULL };
    case "toggle":
      return { type: node.type, path, writes: T_BOOL, reads: T_BOOL | T_NULL };
    case "picker": {
      // 選んだ選択肢の value をそのまま書く。選択肢が式なら文字・数・真偽のどれか。
      const options = props.options;
      let writes = 0;
      if (Array.isArray(options)) {
        for (const option of options) {
          // 要素ごと式で書いた選択肢（`"${data.more}"`）は、評価するとどんな value にもなる。
          if (typeof option === "string" && option.includes("${")) writes |= scalar;
          if (!isObject(option)) continue;
          const value = valueAt(option, pickerOptionPath(props, "valueKey")) ?? null;
          writes |= typeof value === "string" && value.includes("${") ? scalar : typeOfValue(value) & scalar;
        }
      } else writes = scalar;
      return { type: node.type, path, writes: writes || scalar, reads: scalar | T_NULL };
    }
    case "datePicker":
      return { type: node.type, path, writes: T_STRING, reads: T_STRING | T_NULL };
    case "calendar": {
      const range = rangeOf(props);
      const shape = range === true ? T_OBJECT : range === false ? T_STRING : T_STRING | T_OBJECT;
      return { type: node.type, path, writes: shape, reads: shape | T_NULL };
    }
    case "table":
      // 並べ替えの状態 {column, descending}（仕様 13 節「表」）。
      return { type: node.type, path, writes: T_OBJECT, reads: T_OBJECT | T_NULL };
    case "slider": {
      const range = rangeOf(props);
      const shape = range === true ? T_ARRAY : range === false ? T_NUMBER : T_NUMBER | T_ARRAY;
      return { type: node.type, path, writes: shape, reads: shape | T_NULL };
    }
    default:
      return null;
  }
}

/**
 * 画面の state に書く所を集める。頭を式で組み立てる書き込み・深すぎてたどりきれない所・中身の分からない部品
 * （画面の components にも部品の束にも無い `@component/…`）があれば dynamic。
 * 部品の束は、画面が使うかによらず全部の部品の書く所を足す（書く所が増えるのは型が広がるだけで、誤って知らせない）。
 */
export function collectWrites(document: Json, library: Json | null): { writes: Write[]; dynamic: boolean } {
  const writes: Write[] = [];
  let dynamic = false;
  const own = objectOf(objectOf(document).components);
  const shared = objectOf(objectOf(library).components);
  const add = (path: string, value: Write["value"], source: Write["source"]): void => {
    const steps = stepsOf(path);
    if (steps[0] === null || steps[0] === "") dynamic = true;
    else writes.push({ steps, value, source });
  };
  /** 種類の分かる入力の props（bind の書く型を決めたもの）。ほかの bind は何でも書くとみなす。 */
  const typed = new Set<object>();
  const visit = (value: Json, at: string, depth: number): void => {
    if (depth > MAX_DEPTH) {
      dynamic = true;
      return;
    }
    if (at === "/state") return;
    if (Array.isArray(value)) {
      value.forEach((item, i) => visit(item, `${at}/${i}`, depth + 1));
      return;
    }
    if (!isObject(value)) return;
    const name = componentName(value.type);
    if (name !== null) {
      if (!Object.hasOwn(own, name) && !Object.hasOwn(shared, name)) dynamic = true;
    }
    if (value.type === "setState" && typeof value.path === "string") {
      const written = value.value;
      add(value.path, typeof written === "string" ? templateValue(written) : { kind: "types", types: typeOfValue(written) }, "set");
    }
    const input = inputBind(value);
    if (input !== null && isObject(value.props)) {
      typed.add(value.props);
      // 式で組み立てた段のある bind は、埋めた値の `.` で深い所にも書きうるので、何でも書くとみなす。
      add(input.path, { kind: "types", types: stepsOf(input.path).includes(null) ? T_ANY : input.writes }, "bind");
    }
    if (typeof value.bind === "string" && !typed.has(value)) add(value.bind, { kind: "types", types: T_ANY }, "bind");
    if (typeof value.scrollState === "string") add(value.scrollState, { kind: "types", types: T_OBJECT }, "scroll");
    for (const [key, child] of Object.entries(value)) visit(child as Json, `${at}/${key}`, depth + 1);
  };
  visit(document, "", 0);
  if (isObject(library)) visit(shared, "/library", 0);
  return { writes, dynamic };
}

/** 初めの値の中のパスの型。配列の中は ANY。 */
export function initialAt(state: Json | undefined, steps: readonly Step[]): ValueTypes {
  let at: Json | undefined = state;
  for (const step of steps) {
    if (at === null || at === undefined || typeof at !== "object") return T_NULL;
    if (Array.isArray(at) || step === null) return T_ANY;
    if (!Object.hasOwn(at, step)) return T_NULL;
    at = at[step];
  }
  return typeOfValue(at);
}

/** 2 つのパスの短い方の長さまでが、どれも同じ段か式の段か。 */
function sharesPrefix(a: readonly Step[], b: readonly Step[]): boolean {
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) if (a[i] !== null && b[i] !== null && a[i] !== b[i]) return false;
  return true;
}

/** 画面ドキュメントの state の型（初めの値と書く所を重ね、増えなくなるまで回したもの）。 */
export function stateTypes(document: Json, library: Json | null = null): StateTypes {
  const initial = isObject(document) ? document.state : undefined;
  const { writes, dynamic } = collectWrites(document, library);
  if (dynamic) return { at: () => T_ANY };
  let written: ValueTypes[] = writes.map(() => 0);
  const lookup = (types: readonly ValueTypes[]): StateTypes => ({
    at(steps) {
      if (steps.length === 0) return T_OBJECT;
      let out = initialAt(initial, steps);
      writes.forEach((write, i) => {
        if (!sharesPrefix(write.steps, steps)) return;
        const value = types[i] ?? T_ANY;
        if (write.steps.length === steps.length) out |= value;
        // 読む所の上へ書く: 書いた値の中を読む。配列・オブジェクトでなければ null。
        else if (write.steps.length < steps.length) out |= value & (T_ARRAY | T_OBJECT) ? T_ANY : T_NULL;
        // 読む所の下へ書く: 読む所は入れ物になる。
        else out |= T_ARRAY | T_OBJECT;
      });
      return out;
    },
  });
  for (let round = 0; round < MAX_ROUNDS; round++) {
    const current = lookup(written);
    const next = writes.map((write, i) => (written[i] ?? 0) | (write.value.kind === "types" ? write.value.types : inferTypes(write.value.ast, current, T_NULL).types));
    if (next.every((types, i) => types === written[i])) return current;
    written = next;
  }
  return lookup(writes.map(() => T_ANY));
}
