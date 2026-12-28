// 部品を画面の上で放したとき、どこに入れるか（Figma のように、画面のどこに落としてもいちばん近い所へ入れる）。
// 指している所を含むいちばん内側の並べる枠を選び、その中の並びで、指している所の前後で位置を決める。
// 部品の上かどうか・真ん中かどうかは問わない（決まった枠の中にしか落とせない、を無くす）。
// 画面の表示から測った四角（画面の座標）を受け取るだけで、DOM・React に触れない（Node のテストで確かめる）。

import { childrenOf, isObject, type Json, propsOf } from "./json.ts";
import { isMarginBox } from "./margin-box.ts";
import { isButtonShape, isDownList, isPictureStack, isWholeSection, listEdge } from "./placing.ts";
import { canInsert, hasChildren, isInside, nodeAt, samePath, type Drop, type Path } from "./tree.ts";

export interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** 表示の上の部品 1 つ（パスと四角）。 */
export interface PartBox {
  path: Path;
  rect: Rect;
}

/** 置く場所の印（指す部品と辺。inside は空の枠の中）。dnd.ts の DropHint と同じ形。 */
export interface NearestHint {
  path: Path;
  edge: "top" | "bottom" | "left" | "right" | "inside";
}

/**
 * 入れ子の枠の縁から内側へこの幅（px）までは、その枠でなく外の枠に入れる（枠のすぐ前後に置けるように。Figma と同じ）。
 * 枠が小さくて縁しか無いときは、半分まで。
 */
export const EDGE = 8;

function contains(rect: Rect, x: number, y: number, inset: number): boolean {
  const dx = Math.min(inset, (rect.right - rect.left) / 2);
  const dy = Math.min(inset, (rect.bottom - rect.top) / 2);
  return x > rect.left + dx && x < rect.right - dx && y > rect.top + dy && y < rect.bottom - dy;
}

/** 子を並べる向き（row・marquee・横の scroll は横、stack は重ねるので向きなし、ほかは縦）。 */
function axisOf(node: { type: string; props?: Json }): "x" | "y" | null {
  if (node.type === "row" || node.type === "marquee") return "x";
  if (node.type === "stack") return null;
  if (node.type === "scroll" && isObject(node.props) && node.props.axis === "horizontal") return "x";
  return "y";
}

/** 中身を送れて、はみ出した分を隠す枠。 */
const SCROLLS: ReadonlySet<string> = new Set(["scroll", "list", "grid", "pager"]);

/** 見た目も動きも付いていない、並べるだけの縦の枠に付く設定。 */
const PLAIN_PROPS: ReadonlySet<string> = new Set(["spacing", "padding", "width", "alignment"]);

/**
 * 縦のスクロール [path] の中身が、並べるだけの縦の枠 1 つなら、その枠（新しい画面の形）。違えば null。
 * 枠の下の空いた所に落とした部品を枠の外に置くと、枠の中の部品とあいだの幅がそろわず、押して足したときとも違う形になる。
 */
function onlyColumn(root: Json, path: Path): Path | null {
  const node = nodeAt(root, path);
  if (node?.type !== "scroll" || axisOf(node) !== "y" || !Array.isArray(node.children) || node.children.length !== 1) return null;
  const inner = [...path, { slot: "children", index: 0 } as const];
  const column = nodeAt(root, inner);
  if (column?.type !== "column" || !Object.keys(column).every((key) => key === "type" || key === "id" || key === "props" || key === "children")) return null;
  return Object.keys(propsOf(column)).every((key) => PLAIN_PROPS.has(key)) ? inner : null;
}

/** 一覧だけの画面の (x, y) に落としたときの置き場所：1 件目の真ん中より上なら一覧の上（header）の最後、ほかは下（footer）。 */
function onListEdge(root: Json, boxes: readonly PartBox[], x: number, y: number): { target: Exclude<Drop, null>; hint: NearestHint } | null {
  const lists = boxes.filter(({ path }) => isDownList(nodeAt(root, path) ?? {})).sort((a, b) => b.path.length - a.path.length);
  const list = lists.find((box) => contains(box.rect, x, y, 0)) ?? lists.find((box) => box.path.every((step) => step.index === undefined));
  if (list === undefined) return null;
  const boxOf = (slot: string) => boxes.find((box) => samePath(box.path, [...list.path, { slot }]));
  const first = boxOf("template");
  const slot = first !== undefined && y < (first.rect.top + first.rect.bottom) / 2 ? "header" : "footer";
  const edge = boxOf(slot);
  const end = listEdge(root, list.path, slot);
  // 一覧と、下にもうある縦の並びのすき間なら、並びの先頭。
  const before = edge !== undefined && slot === "footer" && end.slot === "children" && y < edge.rect.top;
  const hint: NearestHint = edge !== undefined ? { path: edge.path, edge: before ? "top" : "bottom" } : slot === "header" && first !== undefined ? { path: first.path, edge: "top" } : { path: list.path, edge: "inside" };
  return { target: before ? { ...end, index: 0 } : end, hint };
}

/** 部品の作り（種類と、中の部品の作り。文字・写真・見た目は問わない）。子の無い部品は空。 */
export function makeOf(node: Json | null): string {
  const make = (one: Json): Json[] => [isObject(one) ? (one.type ?? null) : null, ...childrenOf(one).map(make)];
  return node === null || childrenOf(node).length === 0 ? "" : JSON.stringify(make(node));
}

/** [path] を含む、動かしている部品 [moving] と同じ作りの部品（並んだ質問・カードの隣の 1 つなど）のいちばん外。無ければ null。 */
export function twinAt(root: Json, path: Path, moving: Path | null): Path | null {
  const make = moving === null || isInside(path, moving) ? "" : makeOf(nodeAt(root, moving));
  const depth = make === "" ? -1 : path.findIndex((_, i) => makeOf(nodeAt(root, path.slice(0, i + 1))) === make);
  return depth < 0 ? null : path.slice(0, depth + 1);
}

/** 残りの幅いっぱいに広がる、写真のある枠か。 */
const isPictureCard = (node: Json): boolean => propsOf(node).width === "fill" && childrenOf(node).some((child) => isObject(child) && (child.type === "image" || isPictureCard(child)));

/** 横並びの中に入れられるのは、行の幅のこの割合まで。 */
const ROW_SHARE = 0.7;

/** 枠と同じ幅とみなす割合（画面の端の余白の分だけ狭いもの）。 */
const SAME_WIDTH = 0.85;

/** 枠 [path] に入る部品の幅。縦の枠は、今ある部品のうちいちばん広い範囲（空なら枠の幅）。 */
function roomIn(root: Json, boxes: readonly PartBox[], path: Path): number {
  const own = boxes.find((box) => samePath(box.path, path))?.rect;
  if (own === undefined) return Infinity;
  const node = nodeAt(root, path);
  if (node !== null && axisOf(node) === "x") return (own.right - own.left) * ROW_SHARE;
  const inside = boxes.filter((box) => box.path.length === path.length + 1 && isInside(box.path, path)).map((box) => box.rect);
  return inside.length === 0 ? own.right - own.left : Math.max(...inside.map((rect) => rect.right)) - Math.min(...inside.map((rect) => rect.left));
}

/**
 * 画面の座標 (x, y) で放したときの置き場所。moving は動かしている部品（自分の中には入れない）。wide は、これから足す横いっぱいの部品か
 * （中身のある横並びには入れない）。alone は、これから足す、それだけで画面の 1 区切りになる部品か（一覧の 1 件の中には入れない）。
 * 一覧が画面いっぱいで、入れられる枠が無い所なら、一覧の上か下。それも無ければ null。
 */
export function nearestDrop(root: Json, boxes: readonly PartBox[], x: number, y: number, moving: Path | null = null, wide = false, alone = false): { target: Exclude<Drop, null>; hint: NearestHint } | null {
  // 動かしている部品と同じ作りの部品（並んだカードの隣の 1 枚など）の中にも入れない。並べ替えたいので、その前か後ろに置く。
  // 横いっぱいの部品は、横並びの中や、余白を取った枠の中にも入れない（つぶれたり、狭くなったりする）。上下に並べ替えたいので、その前か後ろに置く。
  const held = moving === null ? undefined : boxes.find((box) => samePath(box.path, moving))?.rect;
  const narrow = (path: Path) => {
    if (moving !== null) return held !== undefined && !isInside(moving, path) && held.right - held.left > roomIn(root, boxes, path) + 1;
    const node = wide ? nodeAt(root, path) : null;
    return node !== null && axisOf(node) === "x" && childrenOf(node).length > 0;
  };
  // 写真のあるカードは、写真のある仲間のいない横並び（下に固定したボタンの帯など）には入れない。隣と幅を分け合って、細くつぶれる。
  const card = moving === null ? null : nodeAt(root, moving);
  const crushed = (path: Path) => {
    const node = nodeAt(root, path);
    return card !== null && isPictureCard(card) && node !== null && axisOf(node) === "x" && childrenOf(node).length > 0 && !childrenOf(node).some(isPictureCard);
  };
  // 棚・質問・バナーなどの 1 区切りは、一覧の 1 件の中（商品の数だけ同じ物が並ぶ）にも、写真の上（重なって読めない）にも入れない。並べ替えで上を通るだけのことが多い。
  const section = card !== null && isWholeSection(card);
  const apart = (path: Path) => {
    const each = path.findIndex(({ slot }) => slot === "template");
    const item = each < 0 ? null : path.slice(0, each + 1);
    const over = path.findIndex((_, depth) => isPictureStack(nodeAt(root, path.slice(0, depth + 1)) ?? {}));
    const photo = over < 0 ? null : path.slice(0, over + 1);
    const enters = (frame: Path | null) => {
      if (frame === null || (moving !== null && isInside(moving, frame))) return false;
      const own = boxes.find((box) => samePath(box.path, frame))?.rect;
      // 小さな札などは、写真や 1 件の中にも置ける。
      return moving === null || (section && held !== undefined && own !== undefined && held.right - held.left > (own.right - own.left) * SAME_WIDTH);
    };
    return ((moving !== null || alone) && enters(item)) || ((moving !== null || wide) && enters(photo));
  };
  const usable = (path: Path) => !apart(path) && canInsert(root, path, "children") && !(path.length > 0 && (isMarginBox(nodeAt(root, path)) || isButtonShape(nodeAt(root, path)))) && (moving === null || !isInside(path, moving)) && twinAt(root, path, moving) === null && !narrow(path) && !crushed(path);
  // 送って見えない所に隠れている部品には入れない（下に固定した帯の後ろまで続く中身など）。四角は、枠の外へはみ出した分も測ってある。
  const outside = boxes.filter((box) => SCROLLS.has(nodeAt(root, box.path)?.type ?? "") && !contains(box.rect, x, y, 0)).map((box) => box.path);
  const hidden = (path: Path) => outside.some((scroll) => path.length > scroll.length && isInside(path, scroll));
  // 余白だけの箱（margin-box.ts）と、ボタンの形の枠には入れない。ボタンの上で放したら、その前か後ろに置く。
  // 指している所を含む、いちばん内側の並べる枠。無ければ根（画面の余白に落としたとき）。
  let parent: Path | null = null;
  for (const box of boxes) {
    if (!contains(box.rect, x, y, box.path.length === 0 ? 0 : EDGE) || !usable(box.path) || hidden(box.path)) continue;
    if (parent === null || box.path.length > parent.length) parent = box.path;
  }
  if (parent === null) {
    if (!usable([])) return onListEdge(root, boxes.filter((box) => moving === null || !isInside(box.path, moving)), x, y);
    parent = [];
  }
  const column = onlyColumn(root, parent);
  if (column !== null && usable(column)) parent = column;
  const node = nodeAt(root, parent);
  if (node === null || !hasChildren(node.type)) return null;
  const depth = parent.length;
  const owner = parent;
  const children = boxes
    .filter((box) => box.path.length === depth + 1 && owner.every((step, i) => step.slot === box.path[i]?.slot && step.index === box.path[i]?.index))
    .filter((box) => box.path[depth]?.slot === "children" && box.path[depth]?.index !== undefined)
    .sort((a, b) => (a.path[depth]?.index ?? 0) - (b.path[depth]?.index ?? 0));
  const length = Array.isArray(node.children) ? node.children.length : 0;
  const axis = axisOf(node);
  const last = children[children.length - 1];
  if (children.length === 0 || axis === null || last === undefined) {
    return { target: { parent, slot: "children", index: length }, hint: { path: parent, edge: "inside" } };
  }
  const at = axis === "x" ? x : y;
  const center = (rect: Rect) => (axis === "x" ? (rect.left + rect.right) / 2 : (rect.top + rect.bottom) / 2);
  const next = children.find((box) => at < center(box.rect));
  if (next === undefined) {
    const index = (last.path[depth]?.index ?? length - 1) + 1;
    return { target: { parent, slot: "children", index }, hint: { path: last.path, edge: axis === "x" ? "right" : "bottom" } };
  }
  return { target: { parent, slot: "children", index: next.path[depth]?.index ?? 0 }, hint: { path: next.path, edge: axis === "x" ? "left" : "top" } };
}
