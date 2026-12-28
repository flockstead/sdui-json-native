// 画面の中で作ったコンポーネント（画面の `components`）を、もう一度置く・名前を変える・使わなくなったら消す。React に触れない。

import { matchesQuery } from "./part-words.ts";
import { viewedComponent } from "./component-edit.ts";
import { componentLabel } from "./component-labels.ts";
import { componentsOf } from "./components.ts";
import { copyObject, isObject, put, type Json, type JsonObject } from "./json.ts";
import { COMPONENT_PREFIX, componentName } from "./component-type.ts";

/** 部品でなく値が入るキー（中に `type` があっても、コンポーネントを使う所ではない）。 */
const DATA_KEYS: ReadonlySet<string> = new Set(["state", "data", "props", "args", "params", "request"]);

/** 値の中で使っているコンポーネントの名前。 */
export function usesIn(value: Json | undefined): Set<string> {
  const found = new Set<string>();
  const stack: Json[] = value === undefined ? [] : [value];
  while (stack.length > 0) {
    const current = stack.pop() as Json;
    if (Array.isArray(current)) for (const child of current) stack.push(child);
    else if (isObject(current)) {
      const name = componentName(current.type);
      if (name !== null) found.add(name);
      for (const [key, child] of Object.entries(current)) if (!DATA_KEYS.has(key)) stack.push(child as Json);
    }
  }
  return found;
}

/** コンポーネント [name] を開いた中身に、[target] が（間にいくつ挟んでも）出てくるか。自分自身も数える。 */
export function containsComponent(name: string, target: string, table: Readonly<Record<string, Json>>): boolean {
  const seen = new Set<string>();
  const stack = [name];
  while (stack.length > 0) {
    const current = stack.pop() as string;
    if (current === target) return true;
    if (seen.has(current)) continue;
    seen.add(current);
    if (Object.hasOwn(table, current)) stack.push(...usesIn(table[current]));
  }
  return false;
}

/** コンポーネント [name] の中身を [document] の本文に直すと、自分の中に自分が出てくるか（アプリは描けない）。 */
export function holdsItself(document: Json, name: string, library: Readonly<Record<string, Json>>): boolean {
  if (!isObject(document)) return false;
  const table = { ...library, ...componentsOf(document) };
  return [...usesIn(document.body)].some((used) => containsComponent(used, name, table));
}

/**
 * 部品のタブに出す、この画面のコンポーネント（呼び名の順）。探す文字があれば、呼び名か名前に含むものだけ。
 * 中身を直している間は、そのコンポーネントを含むものを出さない（自分の中に自分を置くと、アプリは描けない）。
 */
export function ownComponents(document: Json | null, query: string, library: Readonly<Record<string, Json>> = {}): string[] {
  if (document === null) return [];
  const own = componentsOf(document);
  const viewed = viewedComponent(document);
  return Object.keys(own)
    .filter((name) => matchesQuery(`${componentLabel(name)} ${name}`, query) && (viewed === null || !containsComponent(name, viewed, { ...library, ...own })))
    .sort((a, b) => componentLabel(a).localeCompare(componentLabel(b), "ja"));
}

/** この画面のどこでも使っていないコンポーネント。中身を直している間の写しには画面の木が無く、使っているかが分からないので空。 */
export function unusedComponents(document: Json | null): string[] {
  if (!isObject(document) || viewedComponent(document) !== null) return [];
  const used = usesIn(document);
  return Object.keys(componentsOf(document)).filter((name) => !used.has(name));
}

const idle = new WeakMap<object, Json>();

/**
 * 画面の木からたどって使うコンポーネントだけにした写し（全部使っていれば、そのまま）。切り離した後などに残った定義は、アプリに
 * 出ず、キャンバスにも見えないので、中の知らせを出しても直す所が無い。同じ画面には同じ写しを返す（検査は画面ごとに結果を覚えている）。
 */
export function withoutIdleComponents(document: Json): Json {
  if (!isObject(document) || !isObject(document.components) || viewedComponent(document) !== null) return document;
  const kept = idle.get(document);
  if (kept !== undefined) return kept;
  const { components, ...rest } = document;
  const own = components as JsonObject;
  const live = new Set<string>();
  const stack = [...usesIn(rest as Json)];
  while (stack.length > 0) {
    const name = stack.pop() as string;
    if (live.has(name) || !Object.hasOwn(own, name)) continue;
    live.add(name);
    stack.push(...usesIn(own[name]));
  }
  const names = Object.keys(own);
  let out: Json = document;
  if (live.size < names.length) {
    const next: JsonObject = {};
    for (const name of names) if (live.has(name)) put(next, name, own[name] as Json);
    out = live.size === 0 ? (rest as Json) : { ...document, components: next };
  }
  idle.set(document, out);
  return out;
}

/** 使っていないコンポーネント [name] を画面から消す。使っている・無いなら null。 */
export function removeComponent(document: Json, name: string): JsonObject | null {
  if (!isObject(document) || !unusedComponents(document).includes(name)) return null;
  const next = copyObject(document);
  const components = copyObject(componentsOf(document));
  delete components[name];
  if (Object.keys(components).length === 0) delete next.components;
  else put(next, "components", components);
  return next;
}

/** 名前を変えられるか。中身を直している間の写しでは、画面の木にある使う所を直せないので変えない。 */
export function canRenameComponent(document: Json, name: string): boolean {
  return viewedComponent(document) === null && Object.hasOwn(componentsOf(document), name);
}

/** [value] の中で使うコンポーネントを、[names]（前の名前 → 新しい名前）の新しい名前にする。 */
export function withComponentNames(value: Json, names: ReadonlyMap<string, string>): Json {
  if (Array.isArray(value)) return value.map((item) => withComponentNames(item, names));
  if (!isObject(value)) return value;
  const out: JsonObject = {};
  for (const [key, child] of Object.entries(value)) {
    const to = key === "type" ? names.get(componentName(child) ?? "") : undefined;
    put(out, key, to !== undefined ? `${COMPONENT_PREFIX}${to}` : DATA_KEYS.has(key) ? (child as Json) : withComponentNames(child as Json, names));
  }
  return out;
}

/**
 * コンポーネントの名前を変え、画面の中で使う所も全部新しい名前にする（定義の並び順はそのまま）。
 * 変えられない・もうある名前（画面か、店の共通のもの [library]）なら null。
 */
export function renameComponent(document: Json, from: string, to: string, library: Readonly<Record<string, Json>> = {}): JsonObject | null {
  if (!isObject(document) || to === "" || Object.hasOwn(library, to) || !canRenameComponent(document, from) || Object.hasOwn(componentsOf(document), to)) return null;
  const next = withComponentNames(document, new Map([[from, to]])) as JsonObject;
  const components: JsonObject = {};
  for (const [name, definition] of Object.entries(componentsOf(next))) put(components, name === from ? to : name, definition as Json);
  put(next, "components", components);
  return next;
}
