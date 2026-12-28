// 「この一覧だけに出す」の条件。商品の一覧の画面が読むコレクションの gid を、選んだものと比べる形だけを読む
// （`data.collection.value.id == 'gid://store/Collection/1' || …`）。条件は店のアシスタントが付け、エディタは言葉で見せて外せるだけにする。
// ハンドルは店の人が変えられるので、gid で覚える。React に触れない。

import { isObject, type Json, type JsonObject } from "./json.ts";
import { periodOf } from "./period.ts";

const TERM = /^data\.([A-Za-z_]\w*)\.value\.id == '(gid:\/\/\w+\/Collection\/\d+)'$/;

/** 言葉に並べるコレクションの数の上限。 */
const MAX_NAMES = 3;

/** 出す条件 [visible] が「この一覧だけに出す」なら、そのコレクションの gid。1 つでも違う形が混ざれば null（間違った言い換えをしない）。 */
export function onlyCollections(visible: Json | undefined): string[] | null {
  const rest = periodOf(visible)?.rest ?? null;
  if (rest === null) return null;
  const terms = rest.split(" || ").map((term) => TERM.exec(term));
  const [first] = terms;
  if (first === undefined || terms.some((term) => term === null || term[1] !== first?.[1])) return null;
  return [...new Set(terms.map((term) => (term as RegExpExecArray)[2] as string))];
}

/** 条件の言葉。[names] は gid ごとの名前。名前の分からないものがあれば、名前を並べずに言う。 */
export function onlyCollectionsWords(ids: readonly string[], names: ReadonlyMap<string, string>): string {
  const known = ids.flatMap((id) => names.get(id) ?? []);
  if (known.length < ids.length) return "選んだコレクションの一覧だけに出す";
  const more = known.length - MAX_NAMES;
  return `${known.slice(0, MAX_NAMES).map((name) => `「${name}」`).join("")}${more > 0 ? `ほか ${more} つ` : ""}の一覧だけに出す`;
}

/** 名前を読むクエリの params（親に頼んで店で流す。embed-bridge.ts の queryRunner）。 */
export const namesQuery = (ids: readonly string[]): JsonObject => ({ query: "query($ids: [ID!]!) { nodes(ids: $ids) { ... on Collection { id title } } }", variables: { ids: [...ids] } });

/** クエリの答えから、gid ごとの名前。店のアプリに出していないコレクションは答えに無い（null）ので入らない。 */
export function namesFrom(data: Json): Map<string, string> {
  const nodes = isObject(data) && Array.isArray(data.nodes) ? data.nodes : [];
  return new Map(nodes.flatMap((node) => (isObject(node) && typeof node.id === "string" && typeof node.title === "string" && node.title.trim() !== "" ? [[node.id, node.title.trim()] as const] : [])));
}
