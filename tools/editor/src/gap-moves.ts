// 「すき間」の部品をはさんで並ぶ所の、並べ替え。すき間は元の所に残し、部品だけを入れ替える（すき間と入れ替わるだけだと、
// 押しても少ししか動かず、部品どうしがくっついて、元の所にすき間が 2 つ続く）。React に触れない。

import { isFixedGap, isGap } from "./box.ts";
import { childrenOf, isObject, type Json, type JsonObject } from "./json.ts";
import { nodeAt, type Path, samePath, updateAt } from "./tree.ts";

const gapAt = (rows: readonly Json[], index: number): boolean => {
  const node = rows[index];
  return isObject(node) && isGap(node);
};

/** 部品 [paths]（同じ並びのもの。上からの順）を、[to] 番目の前へ動かす。隣にすき間が無い・部品の順が変わらない（すき間をまたぐだけ）なら null。 */
export function movedAcrossGaps(root: Json, paths: readonly Path[], to: number): { root: JsonObject; paths: Path[] } | null {
  const parent = paths[0]?.slice(0, -1);
  const frame = parent === undefined ? null : nodeAt(root, parent);
  if (parent === undefined || frame === null || frame.type === "stack") return null;
  if (paths.some((path) => path.at(-1)?.slot !== "children" || !samePath(path.slice(0, -1), parent))) return null;
  const rows = childrenOf(frame);
  const picked = paths.map((path) => path.at(-1)?.index ?? -1);
  if (picked.some((i) => gapAt(rows, i)) || !picked.some((i) => gapAt(rows, i - 1) || gapAt(rows, i + 1))) return null;
  const places = rows.flatMap((_, i) => (gapAt(rows, i) ? [] : [i]));
  const rest = places.filter((i) => !picked.includes(i));
  const at = rest.filter((i) => i < to).length;
  const order = [...rest.slice(0, at), ...picked, ...rest.slice(at)];
  if (order.every((from, i) => from === places[i])) return null;
  const children = [...rows];
  for (const [i, place] of places.entries()) children[place] = rows[order[i] ?? place] as Json;
  const next = updateAt(root, parent, (node) => ({ ...node, children }));
  return next === null ? null : { root: next, paths: picked.map((_, i) => [...parent, { slot: "children", index: places[at + i] ?? 0 }]) };
}

/** 部品 [path] の前（-1）・後ろ（1）がすき間なら、その向こうの部品と入れ替える。すき間でない・向こうに部品が無いなら null。 */
export function swappedAcrossGap(root: Json, path: Path, delta: -1 | 1): { root: JsonObject; path: Path } | null {
  const index = path.at(-1)?.index;
  if (index === undefined) return null;
  const rows = childrenOf(nodeAt(root, path.slice(0, -1)) ?? {});
  let to = index + delta;
  if (!gapAt(rows, to)) return null;
  while (gapAt(rows, to)) to += delta;
  const moved = rows[to] === undefined ? null : movedAcrossGaps(root, [path], delta < 0 ? to : to + 1);
  return moved === null ? null : { root: moved.root, path: moved.paths[0] ?? path };
}

/** 両端の伸びるすき間（spacer）で真ん中に寄せた並びの、部品 [path] の先が端のすき間だけか。またぐと、その部品だけが端へ離れて真ん中寄せが崩れる。 */
export function endsCentered(root: Json, path: Path, delta: -1 | 1): boolean {
  const index = path.at(-1)?.index;
  const rows = childrenOf(nodeAt(root, path.slice(0, -1)) ?? {});
  const stretches = (node: Json | undefined): boolean => isObject(node) && node.type === "spacer";
  return index !== undefined && rows.length > 3 && stretches(rows[0]) && stretches(rows.at(-1)) && index + delta === (delta < 0 ? 0 : rows.length - 1);
}

/** すき間の片側に置いたばかりの部品 [path] が、反対側の部品にくっつくなら、その間にも同じすき間を足す。くっつかなければそのまま。 */
export function withGapBeside(placed: { root: JsonObject; path: Path }): { root: JsonObject; path: Path } {
  const { root, path } = placed;
  const [parent, step] = [path.slice(0, -1), path.at(-1)];
  if (step?.slot !== "children" || step.index === undefined) return placed;
  const rows = childrenOf(nodeAt(root, parent) ?? {});
  const { index } = step;
  const [before, after] = [rows[index - 1], rows[index + 1]];
  if (!isObject(before) || !isObject(after) || gapAt(rows, index) || isGap(before) === isGap(after)) return placed;
  const gap = isGap(before) ? before : after;
  if (!isFixedGap(gap)) return placed;
  const at = gap === before ? index + 1 : index;
  const next = updateAt(root, parent, (node) => ({ ...node, children: [...rows.slice(0, at), structuredClone(gap), ...rows.slice(at)] }));
  return next === null ? placed : { root: next, path: at === index ? [...parent, { slot: "children", index: index + 1 }] : path };
}
