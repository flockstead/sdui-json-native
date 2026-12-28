// 部品（コンポーネント）を使うノードの type（`@component/名前`。仕様 1.6 節）の読み方。React に触らない。

import { isObject, visitObjects, type Json } from "./json.ts";

export const COMPONENT_PREFIX = "@component/";

/** `@component/名前` なら名前、そうでなければ null（空の名前もそのまま返す）。 */
export function componentName(type: unknown): string | null {
  return typeof type === "string" && type.startsWith(COMPONENT_PREFIX) ? type.slice(COMPONENT_PREFIX.length) : null;
}

/** 中のどこかで使っている部品の名前。 */
export function componentsUsedIn(value: Json): Set<string> {
  const names = new Set<string>();
  visitObjects(value, ({ type }) => {
    const name = componentName(type);
    if (name !== null) names.add(name);
  });
  return names;
}

/** 画面が部品の束から使う部品の名前（画面の `components` が持つ名前は画面の中で片づくので入れない）。 */
export function libraryComponentsUsedBy(document: Json): Set<string> {
  const names = componentsUsedIn(document);
  if (isObject(document) && isObject(document.components)) for (const own of Object.keys(document.components)) names.delete(own);
  return names;
}
