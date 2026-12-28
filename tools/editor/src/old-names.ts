// 0.4.0 で名前をそろえた設定（仕様 17 節）の、前の名前。新しいアプリは両方を読むが、0.3 までのアプリは前の名前しか読まない。
// お客さんのアプリが 0.3 までなら、エディタも前の名前で書く。React に触れない。

import { isObject, type Json, type JsonObject } from "./json.ts";
import { compareLibraryVersions, parseLibraryVersion } from "./release-library.ts";

/** 新しい名前が読める、いちばん古いライブラリの版。 */
const RENAMED_IN = "0.4.0";

/** 部品の type → 新しい名前 → 前の名前（props の中）。 */
const OLD_PROPS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  pager: { showsIndicators: "showsIndicator" },
  chart: { showsLegend: "showLegend", showsGrid: "showGrid" },
};

const oldPropsOf = (type: Json | undefined): Readonly<Record<string, string>> => (typeof type === "string" && Object.hasOwn(OLD_PROPS, type) ? (OLD_PROPS[type] ?? {}) : {});

/** 部品 [type] の props の [key] の前の名前。無ければ undefined。 */
export const oldPropName = (type: string, key: string): string | undefined => {
  const names = oldPropsOf(type);
  return Object.hasOwn(names, key) ? names[key] : undefined;
};

/** 部品 [type] の props の前の名前か（今のアプリも同じ意味で読む）。 */
export const isOldProp = (type: string, key: string): boolean => Object.values(oldPropsOf(type)).includes(key);

/** お客さんのアプリが、前の名前しか読めないか。版が分からなければ読めるとみなす。 */
const needsOldNames = (library: string | undefined): boolean => library !== undefined && parseLibraryVersion(library) !== null && compareLibraryVersions(library, RENAMED_IN) < 0;

/** props の [key] を [value] にする（undefined は消す）。前の名前と 2 つ並べない。 */
export function withNamedProp(type: string, props: JsonObject, key: string, value: Json | undefined, library: string | undefined): JsonObject {
  const old = oldPropName(type, key);
  const next = { ...props };
  delete next[key];
  if (old !== undefined) delete next[old];
  if (value !== undefined) next[old !== undefined && needsOldNames(library) ? old : key] = value;
  return next;
}

/** 前の名前で書いた props を、新しい名前で読む（右の欄が使う。両方あれば新しい名前）。 */
export function readNamed(type: string, props: JsonObject): JsonObject {
  let read = props;
  for (const [key, old] of Object.entries(oldPropsOf(type))) if (props[old] !== undefined) read = withNamedProp(type, read, key, props[key] ?? props[old], undefined);
  return read;
}

/** 取り込んだ画面の新しい名前を、お客さんのアプリが読める名前に直す。直すものが無ければ同じ値を返す。 */
export function namedForApp(document: Json, library: string | undefined): Json {
  if (!needsOldNames(library)) return document;
  const visit = (value: Json): Json => {
    if (Array.isArray(value)) {
      const next = value.map(visit);
      return next.some((item, i) => item !== value[i]) ? next : value;
    }
    if (!isObject(value)) return value;
    const names = oldPropsOf(value.type);
    let changed = false;
    const next: JsonObject = {};
    for (const [key, child] of Object.entries(value)) {
      let moved = visit(child as Json);
      if (key === "props" && isObject(moved) && Object.keys(moved).some((name) => Object.hasOwn(names, name))) {
        moved = Object.fromEntries(Object.entries(moved).map(([name, inner]) => [Object.hasOwn(names, name) ? (names[name] as string) : name, inner])) as JsonObject;
      }
      if (moved !== child) changed = true;
      next[key] = moved;
    }
    return changed ? next : value;
  };
  return visit(document);
}
