// 一覧の「1 件の形」の中の文字・写真を、一覧の外へ動かす・貼るときに、1 件目の中身で埋める。外では 1 件ごとの値（item）が無いので、
// そのままだと何も出ない。キャンバスで見えていた 1 件目と同じものを置く。アプリが読み込む一覧は、中身が分からないので埋めない。React に触れない。

import { callerLocals, mapExpressions, REBINDING_SLOTS } from "./caller-locals.ts";
import { asText, filledBody } from "./component-detach.ts";
import { copyObject, isObject, type Json, type JsonObject, objectOf, put } from "./json.ts";
import type { FindDefinition } from "./open-template.ts";
import { nodeAt, type Path } from "./tree.ts";
import { componentName } from "./component-type.ts";

const MAX_DEPTH = 256;

/** [path] が、一覧などの 1 件の形の中か。 */
export const inItem = (path: Path): boolean => path.some(({ slot }) => slot === "template");

/** [path] の部品が読む 1 件（いちばん内側の一覧の 1 件目）。画面に直に書いた中身でなければ null。 */
function firstItem(root: Json, path: Path): JsonObject | null {
  const depth = path.map(({ slot }) => slot).lastIndexOf("template");
  const holder = depth < 0 ? null : nodeAt(root, path.slice(0, depth));
  const items = isObject(holder?.props) ? holder.props.items : undefined;
  const first = Array.isArray(items) ? items[0] : undefined;
  return isObject(first) ? first : null;
}

/** 1 件をまるごと渡す式（`${item}`）か。 */
const isWholeItem = (value: Json | undefined): boolean => typeof value === "string" && /^\$\{\s*item\s*\}$/.test(value);

/** 中の文字を、式として読ませない形にした値。 */
function plainValue(value: Json, depth = 0): Json {
  if (typeof value === "string") return asText(value);
  if (depth > MAX_DEPTH) return value;
  if (Array.isArray(value)) return value.map((child) => plainValue(child, depth + 1));
  if (!isObject(value)) return value;
  const out: JsonObject = {};
  for (const [key, child] of Object.entries(value)) put(out, key, plainValue(child as Json, depth + 1));
  return out;
}

/**
 * 1 件をまるごと受け取るコンポーネントの使う所を、中身に開く。一覧の外では、まるごとの値を欄で直せないので、
 * 文字や写真を 1 つずつ直せる部品にする。
 */
function withoutRowComponents(value: Json, find: FindDefinition, depth = 0): Json {
  if (depth > MAX_DEPTH) return value;
  if (Array.isArray(value)) return value.map((child) => withoutRowComponents(child, find, depth + 1));
  if (!isObject(value)) return value;
  const name = componentName(value.type);
  if (name !== null) {
    const args = objectOf(value.args);
    const body = Object.values(args).some((arg) => isWholeItem(arg as Json)) ? filledBody(find(name), args) : null;
    if (body === null) return value;
    const out = copyObject(withoutRowComponents(body, find, depth + 1) as JsonObject);
    // 出す期間（visible）は使う側のもの、id は使う側にあればそちら（仕様 1.6 節）。
    delete out.visible;
    for (const key of ["id", "visible"]) if (value[key] !== undefined && value[key] !== null) put(out, key, value[key] as Json);
    return out;
  }
  const own = typeof value.type === "string" && Object.hasOwn(REBINDING_SLOTS, value.type) ? (REBINDING_SLOTS[value.type] ?? []) : [];
  const out: JsonObject = {};
  for (const [key, child] of Object.entries(value)) put(out, key, own.includes(key) ? (child as Json) : withoutRowComponents(child as Json, find, depth + 1));
  return out;
}

/** 値だけを読む式（`item.title`）の名前。違えば null。 */
const keyOf = (expression: string): string | null => /^\s*item\s*\.\s*([A-Za-z_]\w*)\s*$/.exec(expression)?.[1] ?? null;

/** 文字列の中の `${item.名前}` を [item] の値にする。全体が 1 つの式なら、値をそのまま（型を保つ）。ほかの式は触らない。 */
function filled(text: string, item: JsonObject): Json {
  if (isWholeItem(text)) return plainValue(item);
  const whole = /^\$\{([^{}']*)\}$/.exec(text)?.[1];
  const key = whole === undefined ? null : keyOf(whole);
  if (key !== null) {
    const value = Object.hasOwn(item, key) ? (item[key] ?? null) : null;
    return typeof value === "string" ? asText(value) : value;
  }
  // 文字と混ざった式は、式を文字に置き換える（mapExpressions は式の中だけを替えるので、画面の文字に出てこない NUL の印を付けてから外す）。
  const values: string[] = [];
  const marked = mapExpressions(text, (expression) => {
    const name = keyOf(expression);
    const value = name !== null && Object.hasOwn(item, name) ? item[name] : undefined;
    if (typeof value !== "string" && typeof value !== "number") return expression;
    values.push(typeof value === "string" ? asText(value) : String(value));
    return `\u0000${values.length - 1}\u0000`;
  });
  return marked.replace(/\$\{\u0000(\d+)\u0000\}/g, (_, index: string) => values[Number(index)] ?? "");
}

function visit(value: Json, item: JsonObject, depth: number): Json {
  if (depth > MAX_DEPTH) return value;
  if (typeof value === "string") return value.includes("${") ? filled(value, item) : value;
  if (Array.isArray(value)) return value.map((child) => visit(child, item, depth + 1));
  if (!isObject(value)) return value;
  // 中の一覧の 1 件の形の item は、その一覧のもの。
  const own = typeof value.type === "string" && Object.hasOwn(REBINDING_SLOTS, value.type) ? (REBINDING_SLOTS[value.type] ?? []) : [];
  const out: JsonObject = {};
  for (const [key, child] of Object.entries(value)) put(out, key, own.includes(key) ? (child as Json) : visit(child as Json, item, depth + 1));
  return out;
}

/** 1 件の形の中の使う所 [path] が渡す引数 [args] を、1 件目の中身で決めたもの（コンポーネントの中身を直すときの見本）。1 件目が分からなければそのまま。 */
export function firstItemArgs(root: Json, path: Path, args: JsonObject): JsonObject {
  const item = inItem(path) ? firstItem(root, path) : null;
  if (item === null) return args;
  const out: JsonObject = {};
  for (const [key, value] of Object.entries(args)) put(out, key, isWholeItem(value) ? item : visit(value as Json, item, 0));
  return out;
}

/** 画面 [root] の 1 件の形の中にある部品 [path] を、1 件目の中身で埋めた写し。埋めるものが無い・埋めきれない（計算する式・番号など）なら null。[find] はコンポーネントの定義の引き方。 */
export function withFirstItem(root: Json, path: Path, node: JsonObject = nodeAt(root, path) as JsonObject, find: FindDefinition = () => undefined): JsonObject | null {
  if (!inItem(path) || callerLocals(node).length === 0) return null;
  const item = firstItem(root, path);
  if (item === null) return null;
  const out = visit(withoutRowComponents(node, find), item, 0) as JsonObject;
  return callerLocals(out).length === 0 ? out : null;
}
