// 区切り線・記号をはさんで並ぶ行（マイページの「お気に入り ― 国・地域と言語 ―」など）。運営の人には行の並びに見えるので、
// 複製・消す・上下へ動かすときは、行の間の線の数が崩れないようにする。React に触れない。

import { isFixedGap } from "./box.ts";
import { outermost, removeNodes } from "./group.ts";
import { childrenOf, isObject, type Json, type JsonObject, propsOf } from "./json.ts";
import { nodeAt, samePath, updateAt, type Path } from "./tree.ts";

/** 並びの間に置く記号（「写真 ＋ 写真 ＋ 写真」「手順 → 手順」「送料 ｜ 返品」など）。 */
const MARK = /^[+＋×✕=＝/／|｜・>＞›→⇒▶▸↓⇓▼▾&＆]$/u;

/** 仲間の間を区切るもの（区切り線と、記号 1 つだけの文字）か。 */
export const isLine = (node: Json | undefined): boolean => isObject(node) && (node.type === "divider" || (node.type === "text" && typeof propsOf(node).text === "string" && MARK.test(String(propsOf(node).text).trim())));

interface LinedRow {
  parent: Path;
  index: number;
  rows: readonly Json[];
  /** 上・下の線の向こうの、同じ種類の行の番号。 */
  before: number | null;
  after: number | null;
}

/** [path] の部品が、並びの中の行なら、線の向こうの仲間と一緒に返す。 */
function linedRow(root: Json, path: Path): LinedRow | null {
  const step = path[path.length - 1];
  if (step?.slot !== "children" || step.index === undefined) return null;
  const { index } = step;
  const parent = path.slice(0, -1);
  const rows = childrenOf(nodeAt(root, parent) ?? {});
  const node = rows[index];
  if (!isObject(node) || isLine(node)) return null;
  const same = (at: number): boolean => {
    const other = rows[at];
    return isObject(other) && other.type === node.type && !isLine(other);
  };
  // 線なしで続く仲間がいれば、線は行の間でなく、まとまりの境（小計・送料・返金 ― 合計 など）。
  const alone = (at: number): boolean => !same(at - 1) && !same(at + 1);
  const mate = (delta: -1 | 1): number | null => {
    const at = index + delta * 2;
    return isLine(rows[index + delta]) && same(at) && alone(index) && alone(at) ? at : null;
  };
  return { parent, index, rows, before: mate(-1), after: mate(1) };
}

const put = (root: Json, parent: Path, rows: readonly Json[]): JsonObject | null => updateAt(root, parent, (node) => ({ ...node, children: [...rows] }));
const childPath = (parent: Path, index: number): Path => [...parent, { slot: "children", index }];

/** 行 [path] を、線の向こうの仲間と入れ替える（線はそのまま）。線をはさんだ仲間が無ければ null。 */
export function swappedAcrossLine(root: Json, path: Path, delta: -1 | 1): { root: JsonObject; path: Path } | null {
  const row = linedRow(root, path);
  const to = delta < 0 ? row?.before : row?.after;
  if (row === null || to === null || to === undefined) return null;
  const rows = [...row.rows];
  [rows[row.index], rows[to]] = [rows[to] as Json, rows[row.index] as Json];
  const next = put(root, row.parent, rows);
  return next === null ? null : { root: next, path: childPath(row.parent, to) };
}

/** 行 [path] を複製した後の木 [copied]（写しはすぐ後ろ）の、行と写しの間に、仲間との間と同じ線（すき間の部品で空けていれば、同じすき間）を足す。どちらも無ければ null。 */
export function withLineBetween(root: Json, path: Path, copied: JsonObject): { root: JsonObject; path: Path } | null {
  const row = linedRow(root, path);
  if (row === null) return null;
  const beside = [row.rows[row.index + 1], row.rows[row.index - 1]];
  const between = row.before === null && row.after === null ? beside.find((node) => isObject(node) && isFixedGap(node)) : beside[row.after === null ? 1 : 0];
  if (between === undefined) return null;
  const rows = [...childrenOf(nodeAt(copied, row.parent) ?? {})];
  rows.splice(row.index + 1, 0, structuredClone(between));
  const next = put(copied, row.parent, rows);
  return next === null ? null : { root: next, path: childPath(row.parent, row.index + 2) };
}

/** 部品を消すと 2 つ続くすき間のうち、狭いほうの（消した後の）番号。続かなければ null。 */
function spareGap({ rows, index }: LinedRow): number | null {
  const size = (node: Json | undefined): number | null => (isObject(node) && isFixedGap(node) ? Number(Object.values(propsOf(node)).find((value) => typeof value === "number")) : null);
  const [before, after] = [size(rows[index - 1]), size(rows[index + 1])];
  return before === null || after === null ? null : before < after ? index - 1 : index;
}

/** 行 [path] を消した後の木 [removed] から、余った線（続けて 2 本になる線・並びの端に残る線）か、2 つ続くすき間の狭いほうを 1 つ外す。余らなければそのまま。 */
export function withoutSpareLine(root: Json, path: Path, removed: JsonObject): JsonObject {
  const row = linedRow(root, path);
  if (row === null) return removed;
  const double = isLine(row.rows[row.index - 1]) && isLine(row.rows[row.index + 1]);
  // 消した後は、下にあった線が行のあった番号になる。
  const spare = double || row.after !== null ? row.index : row.before !== null ? row.index - 1 : spareGap(row);
  if (spare === null) return removed;
  return put(removed, row.parent, childrenOf(nodeAt(removed, row.parent) ?? {}).filter((_, i) => i !== spare)) ?? removed;
}

/** 選んだ部品 [units] をまとめて消す。線で区切る並びの行なら、余った線も外す（線も一緒に選んでいれば、選んだものだけを消す）。1 つも消せなければ null。 */
export function withoutRows(root: Json, units: readonly Path[]): JsonObject | null {
  if (units.some((unit) => isLine(nodeAt(root, unit) ?? undefined))) return removeNodes(root, units);
  let next: JsonObject | null = null;
  // 後ろから消すので、前のパスはずれない（外す線は、消した行のすぐ隣）。
  for (const unit of outermost(root, units).reverse()) {
    const before: Json = next ?? root;
    const removed = removeNodes(before, [unit]);
    if (removed !== null) next = withoutSpareLine(before, unit, removed);
  }
  return next;
}

/** 行 [path] を、同じ並びの [to] 番目の前へ動かす。元の所の余った線を外し、行った先では隣の行との間に線を足す。線で区切る並びの中の移動でなければ null。 */
export function movedAcrossLines(root: Json, path: Path, to: number): { root: JsonObject; path: Path } | null {
  const row = linedRow(root, path);
  const node = row?.rows[row.index];
  if (row === null || !isObject(node) || (row.before === null && row.after === null) || to === row.index || to === row.index + 1) return null;
  const line = row.rows[row.index + (row.after === null ? -1 : 1)] as Json;
  const [above, below] = [row.rows[to - 1], row.rows[to]];
  const mate = (other: Json | undefined): boolean => isObject(other) && other.type === node.type && !isLine(other);
  if (!mate(above) && !mate(below) && !(isLine(above) && mate(row.rows[to - 2]))) return null;
  const removed = put(root, row.parent, row.rows.filter((_, i) => i !== row.index));
  if (removed === null) return null;
  const rest = childrenOf(nodeAt(withoutSpareLine(root, path, removed), row.parent) ?? {});
  const at = mate(above) ? rest.indexOf(above as Json) + 1 : below === undefined ? rest.length : rest.indexOf(below);
  rest.splice(at, 0, ...(mate(above) ? [structuredClone(line), node] : [node, structuredClone(line)]));
  const next = put(root, row.parent, rest);
  return next === null ? null : { root: next, path: childPath(row.parent, rest.indexOf(node)) };
}

/** いくつもの行 [units] を、同じ並び [parent] の [to] 番目の前へ、線をはさんだまま並べて動かす。線で区切る並びの中の移動でなければ null。 */
export function manyMovedAcrossLines(root: Json, units: readonly Path[], parent: Path, to: number): { root: JsonObject; paths: Path[] } | null {
  if (!units.every((unit) => samePath(unit.slice(0, -1), parent))) return null;
  const rowsIn = (from: Json) => childrenOf(nodeAt(from, parent) ?? {});
  const picked = units.map((unit) => nodeAt(root, unit) as Json);
  // 動かすたびに番号がずれるので、すぐ後ろに来る部品（線でないもの）を目印にする。
  const mark = rowsIn(root).find((row, i) => i >= to && !isLine(row) && !picked.includes(row));
  let next: JsonObject | null = null;
  for (const node of picked) {
    const rows = rowsIn(next ?? root);
    const at = mark === undefined ? rows.length : rows.indexOf(mark);
    if (rows.slice(0, at).filter((row) => !isLine(row)).at(-1) === node) continue;
    next = movedAcrossLines(next ?? root, childPath(parent, rows.indexOf(node)), at)?.root ?? null;
    if (next === null) return null;
  }
  return next === null ? null : { root: next, paths: picked.map((node) => childPath(parent, rowsIn(next as JsonObject).indexOf(node))) };
}
