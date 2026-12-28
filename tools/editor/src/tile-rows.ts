// 同じ形のタイルを何枚かずつ横に並べた段の並び（カテゴリの 2×2 など）。運営の人には 1 つの並びに見えるので、1 枚を複製する・消す・
// 上下へ動かすと、前後の段から詰めて、どの段も同じ枚数にそろえる。React に触れない。

import { componentName } from "./component-type.ts";
import { childrenOf, isObject, propsOf, type Json, type JsonObject } from "./json.ts";
import { nodeAt, samePath, updateAt, type Path } from "./tree.ts";

const isSpacer = (node: Json): boolean => isObject(node) && node.type === "spacer";
/** 幅を等しく分けるカード・箱か、コンポーネント。 */
const isTile = (node: Json): boolean => isObject(node) && (componentName(node.type) !== null || ((node.type === "column" || node.type === "stack") && propsOf(node).width === "fill"));

interface TileRows {
  /** 段を並べた縦の枠と、並びの初めの段の番号。 */
  parent: Path;
  first: number;
  /** 段（中身は除く）と、段の数・1 段の枚数。 */
  frame: JsonObject;
  count: number;
  columns: number;
  /** 最後の段の足りない分を、すき間で埋めてあるか（埋めていなければ、残りのタイルが広がる並び）。 */
  padded: boolean;
}

/** [path] の部品がタイルなら、その並び。段が 1 つだけ・段の枚数や見た目がばらばらなら null。 */
function tileRowsAt(root: Json, path: Path): TileRows | null {
  const [row, tile] = path.slice(-2);
  const parent = path.slice(0, -2);
  if (tile?.slot !== "children" || row?.slot !== "children" || row.index === undefined || nodeAt(root, parent)?.type !== "column") return null;
  const picked = nodeAt(root, path);
  if (picked === null || !isTile(picked)) return null;
  const rows = childrenOf(nodeAt(root, parent) as Json);
  const frameOf = (node: Json | undefined): string | null => {
    if (!isObject(node) || node.type !== "row" || node.template !== undefined) return null;
    const { children, id: _, ...frame } = node;
    const tiles = childrenOf(node).filter((child) => !isSpacer(child));
    return Array.isArray(children) && tiles.length > 0 && tiles.every((child) => isTile(child) && isObject(child) && child.type === picked.type) ? JSON.stringify(frame) : null;
  };
  const frame = frameOf(rows[row.index]);
  if (frame === null) return null;
  let first = row.index;
  while (frameOf(rows[first - 1]) === frame) first--;
  let end = row.index + 1;
  while (frameOf(rows[end]) === frame) end++;
  const sizes = rows.slice(first, end).map((one) => childrenOf(one).length);
  const columns = sizes[0] ?? 0;
  const last = sizes.pop() ?? 0;
  // すき間があってよいのは、最後の段の後ろだけ。
  const flat = rows.slice(first, end).flatMap(childrenOf);
  const spare = flat.findIndex(isSpacer);
  if (sizes.length === 0 || columns < 2 || last > columns || sizes.some((size) => size !== columns) || (spare >= 0 && !flat.slice(spare).every(isSpacer))) return null;
  return { parent, first, frame: JSON.parse(frame) as JsonObject, count: end - first, columns, padded: last === columns };
}

/** 並びのタイルを [tiles] に替え、段に分け直す。選ぶのは [select] 枚目。 */
function retiled(root: Json, rows: TileRows, tiles: readonly Json[], select: number): { root: JsonObject; path: Path } | null {
  const { parent, first, count, columns } = rows;
  const lines = Array.from({ length: Math.ceil(tiles.length / columns) }, (_, i): JsonObject => {
    const line = tiles.slice(i * columns, (i + 1) * columns);
    const spare = rows.padded ? Array.from({ length: columns - line.length }, (): JsonObject => ({ type: "spacer" })) : [];
    return { ...structuredClone(rows.frame), children: [...line, ...spare] };
  });
  const next = updateAt(root, parent, (node) => ({ ...node, children: [...childrenOf(node).slice(0, first), ...lines, ...childrenOf(node).slice(first + count)] }));
  return next === null ? null : { root: next, path: tileAt(rows, Math.max(0, Math.min(select, tiles.length - 1))) };
}

/** 並びの [at] 枚目のパス。 */
const tileAt = ({ parent, first, columns }: TileRows, at: number): Path => [...parent, { slot: "children", index: first + Math.floor(at / columns) }, { slot: "children", index: at % columns }];

const tilesOf = (root: Json, { parent, first, count }: TileRows): Json[] => childrenOf(nodeAt(root, parent) ?? {}).slice(first, first + count).flatMap(childrenOf).filter((tile) => !isSpacer(tile));
const flatIndex = (rows: TileRows, path: Path): number => ((path.at(-2)?.index ?? 0) - rows.first) * rows.columns + (path.at(-1)?.index ?? 0);

/** タイル [path] を複製した（[added] が 1）・消した（0）後の木 [after] の段を、同じ枚数にそろえる。タイルの並びでなければ null。 */
export function evenTiles(root: Json, path: Path, after: JsonObject, added: 0 | 1): { root: JsonObject; path: Path } | null {
  const rows = tileRowsAt(root, path);
  return rows === null ? null : retiled(after, rows, tilesOf(after, rows), flatIndex(rows, path) + added);
}

/** タイル [path] を隣と入れ替える（段の端なら、前の段の最後・次の段の最初と）。隣が無ければ null、タイルの並びでなければ undefined。 */
export function swappedTile(root: Json, path: Path, delta: -1 | 1): { root: JsonObject; path: Path } | null | undefined {
  const rows = tileRowsAt(root, path);
  if (rows === null) return undefined;
  const tiles = tilesOf(root, rows);
  const from = flatIndex(rows, path);
  const to = from + delta;
  if (tiles[to] === undefined) return null;
  [tiles[from], tiles[to]] = [tiles[to] as Json, tiles[from] as Json];
  return retiled(root, rows, tiles, to);
}

/** いくつものタイル [paths] を、同じ並びの段 [parent] の [index] 番目の前へ動かす。同じ並びの中の移動でなければ null。 */
export function movedTiles(root: Json, paths: readonly Path[], parent: Path, index: number): { root: JsonObject; paths: Path[] } | null {
  const rows = sharedRows(root, paths);
  const row = parent.at(-1)?.index;
  if (rows === null || row === undefined || row < rows.first || row >= rows.first + rows.count || !samePath(parent.slice(0, -1), rows.parent)) return null;
  const tiles = tilesOf(root, rows);
  const picked = paths.map((path) => flatIndex(rows, path)).sort((a, b) => a - b);
  const to = Math.min(flatIndex(rows, [...parent, { slot: "children", index }]), tiles.length);
  const others = (from: number, end?: number) => tiles.slice(from, end).filter((_, i) => !picked.includes(from + i));
  const before = others(0, to);
  const next = retiled(root, rows, [...before, ...picked.map((from) => tiles[from] as Json), ...others(to)], 0);
  return next === null ? null : { root: next.root, paths: picked.map((_, i) => tileAt(rows, before.length + i)) };
}

/** いくつものタイル [paths] が 1 つの並びのものなら、その並び。 */
function sharedRows(root: Json, paths: readonly Path[]): TileRows | null {
  const [first] = paths;
  const rows = first === undefined ? null : tileRowsAt(root, first);
  if (first === undefined || rows === null) return null;
  const inRows = (path: Path): boolean => path.length === first.length && samePath(path.slice(0, -2), rows.parent) && (path.at(-2)?.index ?? -1) >= rows.first && (path.at(-2)?.index ?? -1) < rows.first + rows.count;
  return paths.every(inRows) ? rows : null;
}

/** タイル [paths] を、上（-1）か下（1）の段の同じ列のタイルと入れ替える。1 枚でも行き先が無ければ null、1 つの並びのタイルでなければ undefined。 */
export function swappedTileRows(root: Json, paths: readonly Path[], delta: -1 | 1): { root: JsonObject; paths: Path[] } | null | undefined {
  const rows = sharedRows(root, paths);
  if (rows === null) return undefined;
  const tiles = tilesOf(root, rows);
  const step = delta * rows.columns;
  const from = paths.map((path) => flatIndex(rows, path));
  // 進む側から入れ替える（続く段を一緒に選んでいても、順が崩れない）。
  for (const index of [...from].sort((a, b) => delta * (b - a))) {
    const [tile, other] = [tiles[index], tiles[index + step]];
    if (tile === undefined || other === undefined) return null;
    [tiles[index], tiles[index + step]] = [other, tile];
  }
  const next = retiled(root, rows, tiles, 0);
  return next === null ? null : { root: next.root, paths: from.map((index) => tileAt(rows, index + step)) };
}

/** いくつものタイル [paths] だけを、同じ枚数ずつの段に並べ直した木と、その段。1 つの並びのタイルでなければ null。 */
export function onlyTiles(root: Json, paths: readonly Path[]): { root: JsonObject; rows: Path[] } | null {
  const rows = sharedRows(root, paths);
  if (rows === null) return null;
  const picked = paths.map((path) => flatIndex(rows, path)).sort((a, b) => a - b);
  const tiles = tilesOf(root, rows);
  const next = retiled(root, rows, picked.map((index) => tiles[index] as Json), 0);
  return next === null ? null : { root: next.root, rows: Array.from({ length: Math.ceil(picked.length / rows.columns) }, (_, i) => tileAt(rows, i * rows.columns).slice(0, -1)) };
}

/** どれも、同じ 1 つの並びのタイルか。 */
export const areTiles = (root: Json, paths: readonly Path[]): boolean => sharedRows(root, paths) !== null;

/** いくつものタイル [paths] を消し、残りの段を同じ枚数にそろえる。1 つの並びのタイルでない・1 枚も残らないなら null。 */
export function withoutTiles(root: Json, paths: readonly Path[]): JsonObject | null {
  const rows = sharedRows(root, paths);
  if (rows === null) return null;
  const picked = new Set(paths.map((path) => flatIndex(rows, path)));
  const left = tilesOf(root, rows).filter((_, index) => !picked.has(index));
  return left.length === 0 ? null : (retiled(root, rows, left, 0)?.root ?? null);
}

/** いくつものタイル [paths] の写しを、いちばん後ろの 1 枚の後ろに並べ、段を同じ枚数にそろえる（段をまたいで選んでいてもよい）。1 つの並びのタイルでなければ null。 */
export function duplicatedTiles(root: Json, paths: readonly Path[], copyOf: (from: Json, node: JsonObject) => JsonObject): { root: JsonObject; paths: Path[] } | null {
  const rows = sharedRows(root, paths);
  if (rows === null) return null;
  const tiles = tilesOf(root, rows);
  const picked = paths.map((path) => flatIndex(rows, path)).sort((a, b) => a - b);
  const end = (picked.at(-1) ?? 0) + 1;
  const copies: JsonObject[] = [];
  for (const index of picked) copies.push(copyOf([root, ...copies], structuredClone(tiles[index]) as JsonObject));
  const next = retiled(root, rows, [...tiles.slice(0, end), ...copies, ...tiles.slice(end)], 0);
  return next === null ? null : { root: next.root, paths: copies.map((_, i) => tileAt(rows, end + i)) };
}
