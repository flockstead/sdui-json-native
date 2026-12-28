// 複製した・貼った部品の名前（id）を、画面の中で重ならないものにする。同じ名前が 2 つあると、写しのボタンを押しても元の部品へ
// 動いてしまい（scrollTo・focus・swipeCard は名前で相手を探す）、画面のテストからも指せない。React に触れない。

import { isObject, type Json, type JsonObject } from "./json.ts";

/** 相手の部品を名前で指すアクションと、その名前を書くキー（focus の id は 0.3 までの名前。target が無いときに読む）。 */
const POINTERS: Readonly<Record<string, readonly string[]>> = { focus: ["target", "id"], scrollTo: ["target", "key"], swipeCard: ["target"] };

const pointersOf = (value: JsonObject): readonly string[] => (typeof value.type === "string" && Object.hasOwn(POINTERS, value.type) ? (POINTERS[value.type] as readonly string[]) : []);

/** 部品を名前で指すアクション [value] の、指している部品の名前（式で書いたもの・指さないものは null）。scrollTo の key（行の印のことがある）は数えない。 */
export function pointedId(value: JsonObject): string | null {
  const [key] = pointersOf(value);
  const id = key === undefined ? undefined : value.type === "focus" && value.target === undefined ? value.id : value[key];
  return typeof id === "string" && !id.includes("${") ? id : null;
}

/** 部品の名前を集める。props（並べる中身の id など）と、部品を指すアクションの id は、部品の名前ではない。 */
function idsIn(value: Json, found: Set<string> = new Set()): Set<string> {
  if (Array.isArray(value)) for (const child of value) idsIn(child, found);
  else if (isObject(value)) {
    if (typeof value.type === "string" && typeof value.id === "string" && !value.id.includes("${") && pointersOf(value).length === 0) found.add(value.id);
    for (const [key, child] of Object.entries(value)) if (key !== "props") idsIn(child as Json, found);
  }
  return found;
}

/** [root] に足す部品 [added] の名前を、[root] で使っていないものにした写し（中のアクションが指す先も合わせる。重ならなければそのまま返す）。 */
export function withOwnIds(root: Json, added: JsonObject): JsonObject {
  const taken = idsIn(root);
  const own = idsIn(added);
  const names = new Map<string, string>();
  for (const id of own) {
    if (!taken.has(id)) continue;
    const base = id.replace(/\d+$/, "");
    let n = 2;
    while (taken.has(`${base}${n}`) || own.has(`${base}${n}`)) n++;
    names.set(id, `${base}${n}`);
    taken.add(`${base}${n}`);
  }
  return names.size === 0 ? added : (withNames(added, names) as JsonObject);
}

/** 名前だけが違うものを同じとみなすための、部品の名前を出てくる順の番号にした写し（比べるときだけ使う）。 */
export function withNumberedIds(part: Json): Json {
  const own = idsIn(part);
  return own.size === 0 ? part : withNames(part, new Map([...own].map((id, i) => [id, `id_${i}`])));
}

/** [part] の中の部品の名前と、それを指すアクションの相手を、[names] のとおりに替えた写し。 */
function withNames(part: Json, names: ReadonlyMap<string, string>): Json {
  // focus は、部品の中の欄を「使う側の id/中の id」でも指せる（仕様 1.6 節）。名前が替わるのは使う側だけ。
  const moved = (id: string, pointer: boolean): string => {
    const slash = pointer ? id.indexOf("/") : -1;
    return names.get(id) ?? (slash > 0 ? (names.get(id.slice(0, slash)) ?? id.slice(0, slash)) + id.slice(slash) : id);
  };
  const renamed = (value: Json, inProps: boolean): Json => {
    if (Array.isArray(value)) return value.map((child) => renamed(child, inProps));
    if (!isObject(value)) return value;
    const pointers = pointersOf(value);
    const keys = pointers.length > 0 ? pointers : !inProps && typeof value.type === "string" ? ["id"] : [];
    return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, typeof child === "string" && keys.includes(key) ? moved(child, value.type === "focus") : renamed(child as Json, inProps || key === "props")]));
  };
  return renamed(part, false);
}
