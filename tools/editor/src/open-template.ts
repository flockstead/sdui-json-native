// 一覧の 1 件の形（template）がコンポーネントのとき、1 件ごとの値（`${item.title}` など）を何に使うかは、コンポーネントの中身に書いてある。
// 欄や知らせで使い道を見るときだけ、引数を埋めた中身に開いた写しを使う（書き戻すのは元の部品）。React に触れない。

import { filledBody } from "./component-detach.ts";
import { componentsOf } from "./components.ts";
import { copyObject, isObject, type Json, type JsonObject, objectOf, put } from "./json.ts";
import { componentName } from "./component-type.ts";

const MAX_DEPTH = 128;

/** コンポーネントの名前から定義を引く。 */
export type FindDefinition = (name: string) => Json | undefined;

/** 画面の components、無ければ店の共通のもの [library] から引く。 */
export const definitionsOf = (document: Json | null, library: JsonObject = {}): FindDefinition => {
  const own = document === null ? {} : componentsOf(document);
  return (name) => (Object.hasOwn(own, name) ? own[name] : Object.hasOwn(library, name) ? library[name] : undefined) ?? undefined;
};

/** [value] の中のコンポーネントの使う所を中身に開く。開く所が無ければ同じ物を返す。引数を埋められない中身・自分を使う中身はそのまま。 */
function opened(value: Json, find: FindDefinition, inside: readonly string[], depth: number): Json {
  if (depth > MAX_DEPTH) return value;
  if (Array.isArray(value)) {
    const next = value.map((child) => opened(child, find, inside, depth + 1));
    return next.every((child, i) => child === value[i]) ? value : next;
  }
  if (!isObject(value)) return value;
  const name = componentName(value.type);
  if (name !== null) {
    const body = inside.includes(name) ? null : filledBody(find(name), objectOf(value.args));
    return body === null ? value : opened(body, find, [...inside, name], depth + 1);
  }
  let out: JsonObject | null = null;
  for (const [key, child] of Object.entries(value)) {
    const next = opened(child as Json, find, inside, depth + 1);
    if (next === child) continue;
    out ??= copyObject(value);
    put(out, key, next);
  }
  return out ?? value;
}

/** 一覧の部品 [node] の 1 件の形の中のコンポーネントを、中身に開いた写し。コンポーネントが無ければ [node] のまま。 */
export function withOpenTemplate<T extends JsonObject>(node: T, find: FindDefinition): T {
  if (node.template === undefined || node.template === null) return node;
  const template = opened(node.template, find, [], 0);
  return template === node.template ? node : { ...node, template };
}

/** 部品 [node] の写し。コンポーネントの使う所なら、中身に開く（広がり方など、中身で決まるものを見るとき）。 */
export function openedPart(node: Json, find: FindDefinition): Json {
  return opened(node, find, [], 0);
}
