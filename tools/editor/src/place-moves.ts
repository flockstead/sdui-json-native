// 部品を動かすときの、「画面の中の場所へ移る」の行き先の決まり。React に触れない。
//
// 行き先に選んだ部品の手前では、見えない所で縦の枠が分かれている（page-places.ts）。そのまま動かすと、分かれ目を越えられず、行き先も
// 動かした部品でなく「その場所に来た別の部品」になる。動かす間だけ枠をつなぎ、行き先の部品に印を付けて、動かした後に分け直す。

import { pageScroll } from "./hiding-header.ts";
import { childrenOf, isObject, propsOf, type Json, type JsonObject } from "./json.ts";
import { splitColumn, splits, steady } from "./page-places.ts";
import { paddingFrom, paddingParts } from "./panel-size.ts";
import { isInside, nodeAt, samePath, updateAt, type Drop, type Path } from "./tree.ts";

/** 動かす間だけ、行き先の部品に付ける印（値は行き先の名前）。 */
const MARK = "__place";
/** エディタが付けた行き先の名前（page-places.ts の named）。 */
const PLACE = /^place\d+$/;

const placeId = (node: Json | undefined): string | null => (splits(node) && childrenOf(node).length > 0 && typeof node.id === "string" && PLACE.test(node.id) ? node.id : null);
const without = (node: JsonObject, name: string): JsonObject => Object.fromEntries(Object.entries(node).filter(([key]) => key !== name)) as JsonObject;
const marked = (node: Json, name: string): Json => (isObject(node) ? { ...node, [MARK]: name } : node);
const sidesOf = (node: JsonObject) => {
  const parts = paddingParts(propsOf(node).padding);
  return parts.mode === "axes" ? { mode: "sides" as const, top: parts.vertical, bottom: parts.vertical, start: parts.horizontal, end: parts.horizontal } : parts;
};

/** [after] が [before] から分けた続きなら、つないだ枠。分けた後に片方の間隔や余白を変えていれば null。 */
function joined(before: JsonObject, after: JsonObject): JsonObject | null {
  const [a, b] = [sidesOf(before), sidesOf(after)];
  if (a.mode !== "sides" || b.mode !== "sides") return null;
  const rest = ({ spacing, width, alignment }: JsonObject, { start, end }: typeof a) => JSON.stringify([spacing, width, alignment, start, end]);
  const spacing = propsOf(before).spacing;
  if ((a.bottom ?? 0) !== 0 || (b.top ?? 0) !== (spacing ?? 0) || rest(propsOf(before), a) !== rest(propsOf(after), b)) return null;
  const { padding: _padding, ...props } = propsOf(before);
  const padding = paddingFrom({ ...a, bottom: b.bottom }, undefined);
  return { ...before, props: { ...props, ...(padding === undefined ? {} : { padding }) }, children: [...childrenOf(before), ...childrenOf(after)] };
}

type Edited = { root: JsonObject; paths: Path[] } | null;

/** 枠をつないだ画面。 */
interface OpenPlaces {
  root: JsonObject;
  /** もとの画面での場所を、つないだ画面での場所に。 */
  inward(path: Path): Path;
  inwardDrop(drop: NonNullable<Drop>): NonNullable<Drop>;
}

/** [units] を動かすために、行き先のある画面 [root] の枠をつなぐ。行き先が無い画面・分かれた枠そのものを動かすときは null。 */
function openPlaces(root: Json, units: readonly Path[]): OpenPlaces | null {
  const at = pageScroll(root, [], true);
  const page = at === null ? null : nodeAt(root, at);
  if (at === null || !childrenOf(page).some((child) => placeId(child) !== null)) return null;
  if (units.some((unit) => unit.length === at.length + 1 && isInside(unit, at) && splits(nodeAt(root, unit) ?? undefined))) return null;
  const pieces: Json[] = [];
  // もとの子ごとの、つないだ後の番号と、その中での初めの位置。
  const homes: Array<{ index: number; offset: number }> = [];
  for (const child of childrenOf(page)) {
    const name = placeId(child);
    const last = pieces[pieces.length - 1];
    const own = name === null ? child : { ...without(child as JsonObject, "id"), children: childrenOf(child as JsonObject).map((item, i) => (i === 0 ? marked(item, name) : item)) };
    const both = name !== null && splits(last) && childrenOf(last).length > 0 ? joined(last, own as JsonObject) : null;
    if (both === null) pieces.push(own);
    else pieces[pieces.length - 1] = both;
    homes.push({ index: pieces.length - 1, offset: both === null ? 0 : childrenOf(last as JsonObject).length });
  }
  const next = updateAt(root, at, (node) => ({ ...node, children: pieces }));
  if (next === null) return null;
  const inward = (path: Path): Path => {
    const step = path[at.length];
    const home = isInside(path, at) && step?.slot === "children" && step.index !== undefined ? homes[step.index] : undefined;
    if (home === undefined) return path;
    const [inner, ...rest] = path.slice(at.length + 1);
    const moved = inner?.slot === "children" && inner.index !== undefined ? [{ slot: "children", index: inner.index + home.offset }, ...rest] : path.slice(at.length + 1);
    return [...at, { slot: "children", index: home.index }, ...moved];
  };
  return {
    root: next,
    inward,
    inwardDrop({ parent, slot, index }) {
      if (slot !== "children" || !isInside(parent, at)) return { parent: inward(parent), slot, index };
      if (samePath(parent, at)) {
        const home = homes[index];
        // つないだ枠の途中なら、その枠の中。
        if (home !== undefined && home.offset > 0) return { parent: [...at, { slot, index: home.index }], slot, index: home.offset };
        return { parent, slot, index: home?.index ?? pieces.length };
      }
      const offset = parent.length === at.length + 1 ? (homes[parent[at.length]?.index ?? -1]?.offset ?? 0) : 0;
      return { parent: inward(parent), slot, index: index + offset };
    },
  };
}

/**
 * 分かれ目が無いものとして [edit] で画面 [root] を変え、分け直す。[units] は動かす部品で、edit にはつないだ画面での場所を渡す
 * （inward は、ほかの場所の読み替え）。
 */
export function acrossPlaces(root: Json, units: readonly Path[], edit: (root: Json, units: Path[], open: OpenPlaces | null) => Edited): Edited {
  const open = openPlaces(root, units);
  if (open === null) return edit(root, [...units], null);
  const edited = edit(open.root, units.map(open.inward), open);
  return edited === null ? null : (closePlaces(edited.root, edited.paths) ?? edit(root, [...units], null));
}

/** 中の部品に付いた、行き先の印。枠で包んだ・枠の中へ入れた行き先は、その枠が受け継ぐ。 */
function markIn(value: Json | undefined): string | null {
  if (!isObject(value)) return null;
  if (typeof value[MARK] === "string") return value[MARK];
  for (const child of childrenOf(value)) {
    const name = markIn(child);
    if (name !== null) return name;
  }
  return null;
}

/** 行き先の手前で分け直す。[paths] は分け直した画面での場所になる。分けられなければ null。 */
function closePlaces(root: JsonObject, paths: readonly Path[]): Edited {
  const at = pageScroll(root, [], true);
  const page = at === null ? null : nodeAt(root, at);
  if (at === null || page === null) return null;
  const out: Json[] = [];
  const seen = new Set<string>();
  // 今の子ごとの、分けた後の番号と、分かれ目。
  const homes: Array<{ index: number; starts: readonly number[] }> = [];
  for (const child of childrenOf(page)) {
    const inner = isObject(child) ? childrenOf(child) : [];
    const cuts = splits(child) ? inner.flatMap((item, k) => {
      const name = markIn(item);
      if (name === null || seen.has(name)) return [];
      seen.add(name);
      return [{ k, name }];
    }) : [];
    // 分かれ目の前にも後ろにも、いつも出ている部品が要る（無いと、間隔だけが残る）。
    if (cuts.some(({ k }) => k > 0 && !(inner.slice(0, k).some(steady) && inner.slice(k).some(steady)))) return null;
    if (cuts[0]?.k === 0 && isObject(child) && child.id !== undefined) return null;
    homes.push({ index: out.length, starts: [0, ...cuts.map(({ k }) => k).filter((k) => k > 0)] });
    let left = child;
    const tail: Json[] = [];
    for (const { k, name } of [...cuts].reverse()) {
      if (k === 0) left = { ...(left as JsonObject), id: name };
      else {
        const [first, second] = splitColumn(left as JsonObject, k);
        tail.unshift({ ...second, id: name });
        left = first;
      }
    }
    out.push(left, ...tail);
  }
  const next = updateAt(root, at, (node) => ({ ...node, children: out }));
  const outward = (path: Path): Path => {
    const [step, inner] = [path[at.length], path[at.length + 1]];
    const home = isInside(path, at) && step?.slot === "children" && step.index !== undefined ? homes[step.index] : undefined;
    if (home === undefined) return path;
    const k = inner?.slot === "children" ? inner.index : undefined;
    const part = k === undefined ? 0 : home.starts.filter((start) => start <= k).length - 1;
    const rest = k === undefined ? path.slice(at.length + 1) : [{ slot: "children", index: k - (home.starts[part] ?? 0) }, ...path.slice(at.length + 2)];
    return [...at, { slot: "children", index: home.index + part }, ...rest];
  };
  return next === null ? null : { root: unmarked(next) as JsonObject, paths: paths.map(outward) };
}

/** 印を外す。 */
function unmarked(value: Json): Json {
  if (Array.isArray(value)) return value.map(unmarked);
  return isObject(value) ? (Object.fromEntries(Object.entries(value).flatMap(([key, item]) => (key === MARK || item === undefined ? [] : [[key, unmarked(item)]]))) as JsonObject) : value;
}
