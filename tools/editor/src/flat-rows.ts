// 横に並べる枠の高さが 0 になって、中の部品ごと見えなくなるのを防ぐ。一覧・スクロールする枠などは、横に並べると高さを隣に合わせるので、
// 合わせる相手（文字・写真など）がいなくなると何も見えない。横の並びの中の縦の枠の幅も同じ。React に触れない。

import { isExpression, isObject, type Json, type JsonObject, propsOf } from "./json.ts";
import { sidePadding } from "./layout-nodes.ts";
import { crowdingChild, PHONE_WIDTH } from "./long-text-row.ts";
import { switchFrame } from "./panel-frame.ts";
import { collapsed, takesRest } from "./release-layout.ts";
import { nodeAt, type Path } from "./tree.ts";

/** 高さが 0 になる横の並びか（折り返す枠の中は、ほかの子に高さを合わせない）。 */
function isFlat(node: Json | null | undefined): node is JsonObject & { type: string } {
  if (!isObject(node) || node.type !== "row") return false;
  const wrap = isObject(node.props) ? node.props.wrap : undefined;
  return wrap !== true && !isExpression(wrap) && collapsed(node, "height") !== null;
}

/** 枠 [paths] の並べる向きを横に変えると、高さが 0 になって見えなくなるときの理由。ならなければ null。 */
export function flatProblem(before: Json, after: Json, paths: readonly Path[]): string | null {
  const turned = paths.some((path) => {
    const from = nodeAt(before, path);
    return from !== null && from.type !== "row" && isFlat(nodeAt(after, path));
  });
  return turned ? "一覧やスクロールする枠だけを横に並べると、アプリで見えなくなります。先に、この枠の「高さ」を数で決めてください" : null;
}

/** 横の並びの中の、幅を決めていないために幅が 0 になる縦の枠か。 */
function isThin(node: Json | null | undefined, parent: JsonObject | null): node is JsonObject & { type: string } {
  if (!isObject(node) || node.type !== "column" || parent?.type !== "row") return false;
  const wrap = isObject(parent.props) ? parent.props.wrap : undefined;
  return wrap !== true && !isExpression(wrap) && collapsed(node, "width") !== null;
}

/** 横の並びの中で、残りの幅を全部取って、後ろの部品を画面の外へ押し出す枠か。 */
function pushesOut(node: Json | null | undefined, parent: JsonObject | null): node is JsonObject & { type: string } {
  if (!isObject(node) || typeof node.type !== "string" || parent?.type !== "row" || !Array.isArray(parent.children)) return false;
  const wrap = isObject(parent.props) ? parent.props.wrap : undefined;
  if (wrap === true || isExpression(wrap) || !takesRest(node)) return false;
  return parent.children.slice(parent.children.indexOf(node) + 1).some((next) => isObject(next) && next.type !== "panel" && next.type !== "spacer" && next.visible !== false);
}

/** 長い文字のせいで、後ろの部品を画面の外へ押し出す子か（公開の前の検査の long-text-row.ts と同じ見方）。[room] は横の並びの中の幅の上限。 */
function crowds(node: JsonObject, parent: JsonObject | null, room: number): boolean {
  if (parent?.type !== "row" || !Array.isArray(parent.children) || parent.template !== undefined) return false;
  const props = propsOf(parent);
  if (props.wrap === true || isExpression(props.wrap)) return false;
  return parent.children[crowdingChild(parent.children, room, typeof props.spacing === "number" ? props.spacing : 0, ["height", "maxHeight", "aspectRatio", "style"].some((key) => props[key] !== undefined && props[key] !== null))] === node;
}

/** 部品 [node] の中で使える幅の上限（[room] は、部品を置く所の幅の上限）。横に送る所の中には決まりが無い。 */
function roomInside(node: JsonObject, room: number): number {
  const props = propsOf(node);
  if (props.axis === "horizontal" || node.type === "marquee") return Infinity;
  return (typeof props.width === "number" ? props.width : room) - sidePadding(props);
}

/** 木の中の、大きさが 0 になる枠（高さが 0 の横の並び・幅が 0 の縦の枠）と、後ろの部品を押し出す枠を集める。 */
function lostFrames(value: Json, found: Set<string> = new Set(), parent: JsonObject | null = null, room = PHONE_WIDTH, depth = 0): Set<string> {
  if (depth > 256) return found;
  if (Array.isArray(value)) for (const child of value) lostFrames(child, found, parent, room, depth + 1);
  else if (isObject(value)) {
    if (isFlat(value) || isThin(value, parent) || pushesOut(value, parent) || crowds(value, parent, room)) found.add(JSON.stringify(value));
    const inner = typeof value.type === "string" ? roomInside(value, room) : room;
    for (const child of Object.values(value)) lostFrames(child as Json, found, value, inner, depth + 1);
  }
  return found;
}

/**
 * 部品を足した・消した・動かしたために、大きさが 0 になって中身ごと見えなくなる枠を直す。横の並びに一覧などだけが残ったら縦に並べる枠に変え
 * （残った 1 つの見え方は同じ）、横の並びの中の縦の枠に横いっぱいの部品だけがあるか、枠が
 * 残りの幅を全部取る（長い文字も）ために後ろの部品を画面の外へ押し出すなら、その幅を「いっぱい」にする（ほかの部品の残りに収まる）。
 * 前からそうだった枠は触らない。変えるものが無ければ [after] をそのまま返す。
 */
export function withoutLostFrames<T extends Json>(before: Json, after: T): T {
  const old = lostFrames(before);
  if (![...lostFrames(after)].some((frame) => !old.has(frame))) return after;
  const fixed = (value: Json, parent: JsonObject | null, room: number): Json => {
    if (Array.isArray(value)) return value.map((child) => fixed(child, parent, room));
    if (!isObject(value)) return value;
    const fresh = !old.has(JSON.stringify(value));
    const node = fresh && isFlat(value) ? switchFrame(value, "column") : fresh && (isThin(value, parent) || pushesOut(value, parent) || crowds(value, parent, room)) ? { ...value, props: { ...propsOf(value), width: "fill" } } : value;
    const inner = typeof value.type === "string" ? roomInside(value, room) : room;
    return Object.fromEntries(Object.entries(node).map(([key, child]) => [key, fixed(child as Json, value, inner)]));
  };
  return fixed(after, null, PHONE_WIDTH) as T;
}
