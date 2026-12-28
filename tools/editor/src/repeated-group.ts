// 同じ作りの組（質問と答え・見出しと説明など）が、枠にまとめられずにくり返し並んだ所。運営の人には 1 組に見えるので、
// 上下へ動かす・つかんで運ぶ・複製するときは組ごと扱う。React に触れない。

import { withOwnBinds } from "./input-bind.ts";
import { childrenOf, isObject, type Json, type JsonObject, propsOf } from "./json.ts";
import { nodeAt, type Path, samePath, updateAt } from "./tree.ts";

/** 1 組の部品の数の上限。 */
const MAX_SIZE = 4;
/** 組ごとに違ってよい props（中身と色。色だけが違う行の並びは、組とみなさない）。 */
const FREE: ReadonlySet<string> = new Set(["text", "title", "label", "url", "alt", "spans", "color", "background"]);

/** 部品の作り（中の文字・写真・色を除いた形）。 */
const makeOf = (node: Json): Json =>
  !isObject(node) ? null : [node.type ?? null, Object.fromEntries(Object.entries(propsOf(node)).filter(([key]) => !FREE.has(key)).sort(([a], [b]) => (a < b ? -1 : 1))), childrenOf(node).map(makeOf)];

const isDivider = (node: Json): boolean => isObject(node) && node.type === "divider";

interface Group {
  parent: Path;
  /** 並び。間だけを線で区切った並びは、最後の組にも線を足してある（[padded]）。 */
  children: readonly Json[];
  padded: boolean;
  /** くり返しの初めの番号と、組の数・1 組の部品の数。 */
  first: number;
  count: number;
  size: number;
  /** [path] の部品のある組の番号。 */
  at: number;
}

/** [path] の部品（組の中で、ほかの部品と並んでいないもの）のある組。くり返しの中に無ければ null。 */
function groupAt(root: Json, path: Path): Group | null {
  for (let depth = path.length - 1; depth >= 0; depth--) {
    const step = path[depth];
    if (step?.slot !== "children" || step.index === undefined) return null;
    const parent = path.slice(0, depth);
    const own = childrenOf(nodeAt(root, parent) ?? {});
    const line = own.find(isDivider);
    const padded = line !== undefined && !isDivider(own.at(-1) ?? null);
    const children = padded ? [...own, line] : own;
    const makes = children.map((child) => JSON.stringify(makeOf(child)));
    for (let size = 2; size <= MAX_SIZE; size++) {
      const same = (index: number) => index >= 0 && makes[index + size] !== undefined && makes[index] === makes[index + size];
      let first = step.index;
      if (!same(first)) first -= size;
      if (!same(first)) continue;
      while (same(first - 1)) first--;
      let end = first;
      while (same(end)) end++;
      const count = Math.floor((end + size - first) / size);
      // 半端は前に寄せる（答えと同じ見た目の前書き、初めの線）。
      first = end + size - count * size;
      const at = Math.floor((step.index - first) / size);
      const group = children.slice(first, first + size);
      // 部品 1 つと線のくり返しは、線で区切った行（lined-rows.ts）。
      if (count >= 2 && at >= 0 && group.filter((node) => !isDivider(node)).length >= 2 && new Set(makes.slice(first, first + size)).size === size) {
        return { parent, children, padded, first, count, size, at };
      }
    }
    // 区切り線のほかに並ぶ部品があるなら、その中での操作。
    if (own.filter((child) => !isDivider(child)).length > 1) return null;
  }
  return null;
}

type Arranged = { root: JsonObject; paths: Path[] };

/** 組を並べ替えた・足した後の木と、組を [by] だけ後ろへずらした [paths]。 */
function placed(root: Json, { parent, size, padded }: Group, paths: readonly Path[], children: readonly Json[], by: number): Arranged | null {
  const next = updateAt(root, parent, (node) => ({ ...node, children: padded ? children.slice(0, -1) : [...children] }));
  const shifted = (path: Path): Path => path.map((step, depth) => (depth === parent.length ? { ...step, index: (step.index ?? 0) + by * size } : step));
  return next === null ? null : { root: next, paths: paths.map(shifted) };
}

/** 部品 [paths] のある組（同じ並びの中で、上からの順。1 つの組の部品をいくつ選んでいても 1 つ）。組の並びでない部品があれば空。 */
function groupsAt(root: Json, paths: readonly Path[]): readonly Group[] {
  const groups = paths.map((path) => groupAt(root, path)).filter((group) => group !== null);
  const [first] = groups;
  if (first === undefined || groups.length < paths.length || groups.some((group) => !samePath(group.parent, first.parent) || group.first !== first.first)) return [];
  return groups.filter((group, i) => groups.findIndex(({ at }) => at === group.at) === i).sort((a, b) => a.at - b.at);
}

/** 並び [children] の、組 [from] を [to] 番目へ動かす。 */
function moveIn(children: Json[], { first, size }: Group, from: number, to: number): void {
  children.splice(first + to * size, 0, ...children.splice(first + from * size, size));
}

/** 部品 [paths] のある組を、前（-1）か後ろ（1）の組と入れ替える。端の組なら null、組の並びでなければ undefined。 */
export function swappedGroups(root: Json, paths: readonly Path[], delta: -1 | 1): Arranged | null | undefined {
  const groups = groupsAt(root, paths);
  const [group] = groups;
  if (group === undefined) return undefined;
  if (groups.some(({ at }) => at + delta < 0 || at + delta >= group.count)) return null;
  const children = [...group.children];
  for (const { at } of delta < 0 ? groups : [...groups].reverse()) moveIn(children, group, at, at + delta);
  return placed(root, group, paths, children, delta);
}

/** 1 つの組の部品 [paths] を、同じ並びのほかの組の所（[parent] の [index] 番目の前）へ運ぶとき、組ごと近いほうの切れ目へ動かす。自分の組の中・組の並びの外へなら null。 */
export function movedGroup(root: Json, paths: readonly Path[], parent: Path, index: number): Arranged | null {
  const [group, other] = groupsAt(root, paths);
  if (group === undefined || other !== undefined || !samePath(group.parent, parent.slice(0, group.parent.length))) return null;
  // ほかの組の部品の枠の中（質問の文字の上など）に落としたときは、その部品の前か後ろ。
  const inner = parent[group.parent.length];
  const target = inner === undefined ? index : (inner.index ?? 0) + (index > 0 ? 1 : 0);
  const at = (target - group.first) / group.size;
  if (at < 0 || at > group.count || (at >= group.at && at <= group.at + 1)) return null;
  const gap = Math.round(at);
  const to = gap > group.at ? gap - 1 : gap;
  const children = [...group.children];
  moveIn(children, group, group.at, to);
  return placed(root, group, paths, children, to - group.at);
}

/** 組の初めの部品（質問・見出し）[path] の組の写しを、すぐ後ろに足す。組の並びでない・後ろの部品（答え・文。段落を足したいことがある）なら null。 */
export function duplicatedGroup(root: Json, path: Path, components: readonly Json[] = []): { root: JsonObject; path: Path } | null {
  const group = groupAt(root, path);
  if (group === null) return null;
  const children = [...group.children];
  const from = group.first + group.at * group.size;
  if (path[group.parent.length]?.index !== from) return null;
  const { children: copies } = withOwnBinds(root, { type: "column", children: structuredClone(children.slice(from, from + group.size)) }, { inputsOnly: true, components });
  children.splice(from + group.size, 0, ...(copies as Json[]));
  const copied = placed(root, group, [path], children, 1);
  return copied === null ? null : { root: copied.root, path: copied.paths[0] ?? path };
}
