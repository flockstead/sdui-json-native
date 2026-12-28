// 一覧・ページ送りが並べる中身（`items`）を、画面の `state` に書いて `${state.名前}` で読んでいる形の読み書き。
// 画面が開いた後に書き換えないもの（ホームのバナーなど）だけを、`items` に直に書いた中身と同じ欄で直せるようにする。React に触れない。

import { copyObject, isObject, put, type Json, type JsonObject } from "./json.ts";
import { definitionsOf, withOpenTemplate } from "./open-template.ts";
import { REPEATERS } from "./repeat-items.ts";
import { nodeAt, updateAt, type Path } from "./tree.ts";
import { componentName } from "./component-type.ts";

const MAX_DEPTH = 128;

/** `${state.名前}` ちょうどなら、その名前。 */
function stateName(value: Json | undefined): string | null {
  return typeof value === "string" ? (/^\$\{\s*state\.([A-Za-z_]\w*)\s*\}$/.exec(value)?.[1] ?? null) : null;
}

/** 書き込む先 [place] の、state の名前。式で決まるなら null。 */
const writtenName = (place: string): string | null => /^(\w+)(?=[.[]|$)/.exec(place)?.[1] ?? null;

/** 画面と、画面が使う店のコンポーネントの定義（中で使うものも）を [visit] に渡す。visit が true を返したら止めて true。 */
function someObject(document: Json, library: JsonObject, visit: (value: JsonObject) => boolean): boolean {
  const seen = new Set<string>();
  const walk = (value: Json, depth: number): boolean => {
    if (depth > MAX_DEPTH) return true;
    if (Array.isArray(value)) return value.some((child) => walk(child, depth + 1));
    if (!isObject(value)) return false;
    if (visit(value)) return true;
    const name = componentName(value.type);
    if (name !== null && !seen.has(name) && Object.hasOwn(library, name)) {
      seen.add(name);
      if (walk(library[name] as Json, 0)) return true;
    }
    return Object.values(value).some((child) => walk(child as Json, depth + 1));
  };
  return walk(document, 0);
}

/** 画面のどこかが、state の [name]（かその中）を書き換えるか（setState・入力の bind・並べ替えの reorder.bind・scrollState）。先が式で決まるものは、書き換えるとみなす。 */
function isRewritten(document: Json, library: JsonObject, name: string): boolean {
  const hits = (place: Json | undefined): boolean => typeof place === "string" && [name, null].includes(writtenName(place));
  return someObject(document, library, (value) => (value.type === "setState" && hits(value.path)) || hits(value.bind) || hits(value.scrollState));
}

/** state の [name] を読む所の数。番号などで中の 1 件を直に読む所があれば null（並べ替えると、別の件に変わる）。 */
function readsOf(document: Json, library: JsonObject, name: string): number | null {
  const read = new RegExp(`(?<![\\w.])state\\.${name}(?!\\w)(\\s*[.[])?`, "g");
  let count = 0;
  const inside = someObject(document, library, (value) =>
    Object.values(value).some((child) => {
      for (const text of Array.isArray(child) ? child : [child]) {
        if (typeof text !== "string" || !text.includes("${")) continue;
        for (const match of text.matchAll(read)) {
          if (match[1] !== undefined) return true;
          count++;
        }
      }
      return false;
    }),
  );
  return inside ? null : count;
}

/** [node] が並べる中身を、画面の state に書いてあるもの。 */
export interface StateItems {
  name: string;
  /** 中身を `items` に直に書いた形の部品。 */
  node: JsonObject & { type: string };
  /** 同じ中身を読む、ほかの所の数（直すと一緒に変わる）。 */
  others: number;
}

/** [node] の中身が画面の state にあり、開いた後に書き換わらないなら、その中身。直せないもの・別の形なら null。[library] は店の共通のコンポーネントの表。 */
export function stateItemsOf(document: Json | null, node: Json | null, library: JsonObject = {}): StateItems | null {
  if (!isObject(document) || !isObject(document.state) || !isObject(node) || typeof node.type !== "string" || !REPEATERS.has(node.type) || !isObject(node.props)) return null;
  const name = stateName(node.props.items);
  if (name === null || !Object.hasOwn(document.state, name)) return null;
  const items = document.state[name];
  if (!Array.isArray(items) || isRewritten(document, library, name)) return null;
  const reads = readsOf(document, library, name);
  if (reads === null) return null;
  return { name, others: Math.max(reads - 1, 0), node: { ...node, type: node.type, props: { ...node.props, items } } };
}

/** `stateItemsOf` の [held] の部品を直した [next] を、部品（`items` は元の式のまま）と、state に書く中身に分ける。 */
export function splitStateItems(held: StateItems, next: JsonObject): { node: JsonObject; items: Json } {
  const props = isObject(next.props) ? copyObject(next.props) : {};
  const items = Array.isArray(props.items) ? props.items : [];
  put(props, "items", `\${state.${held.name}}`);
  return { node: { ...next, props }, items };
}

/** 画面の state の [name] を [items] にした文書。 */
export function withStateItems(document: JsonObject, name: string, items: Json): JsonObject {
  const state = isObject(document.state) ? copyObject(document.state) : {};
  put(state, name, items);
  return { ...document, state };
}

/** [path] を包む、1 件の形（template）を持つ部品の中身を `items` に直に書いた形にした根（1 件ごとの値を探すのに使う）。1 件の形の中のコンポーネントは中身に開く。無ければそのまま。 */
export function withWrittenItems(document: Json | null, root: JsonObject, path: Path, library: JsonObject = {}): JsonObject {
  const at = path.map((step) => step.slot).lastIndexOf("template");
  const owner = at < 0 ? null : path.slice(0, at);
  const list = owner === null ? null : nodeAt(root, owner);
  if (owner === null || list === null) return root;
  const next = withOpenTemplate(stateItemsOf(document, list, library)?.node ?? list, definitionsOf(document, library));
  return next === list ? root : (updateAt(root, owner, () => next) ?? root);
}
