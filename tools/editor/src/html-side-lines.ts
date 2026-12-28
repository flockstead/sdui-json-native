// 左・右の辺だけの枠線（フッターのリンクの間の「|」、番号の列の右の線）を、横に並べた細い箱に書き直す前処理（純粋な関数。DOM に触らない）。
// sdui-json-native の枠線（border）は四辺そろいなので片側だけの線は描けず、飛ばすと、くっついて並ぶリンクの境目が消えていた。
// 上・下の辺だけの線は divider に写す（html-edges.ts）。
import type { FigmaNode } from "./layout-tree.ts";
import type { SnapshotBox, SnapshotStyle } from "./html-snapshot-types.ts";
import { border, innerWidth, px } from "./html-style.ts";
import { MAX_DEPTH, mapChildren } from "./html-walk.ts";

/** 縦の線の箱の印（HTML には無いタグの名前）。取り込みは、この箱の高さを並びのほかの子に合わせる（height: fill。端末で中身が伸びても線が届く）。 */
const SIDE_LINE = "side-line";
/** 見分けて直す枠の高さの上限（px）。これより高い枠の縦の線（ページを左右に分ける段）は、今までどおり飛ばして知らせる。 */
const TALLEST = 400;

const CORNERS = ["border-top-left-radius", "border-top-right-radius", "border-bottom-right-radius", "border-bottom-left-radius"] as const;
/** 線と中身を包む外の箱が持つもの（親の中での置き方）。ほかは中身の箱に残す。 */
const PLACED = ["position", "margin-top", "margin-right", "margin-bottom", "margin-left", "order", "flex-grow", "opacity", "transform", "z-index", "visibility"] as const;

/** 実線が左か右の辺（または両方）だけにある枠の、辺ごとの太さ。違えば null。 */
export function sideLinesOf(style: SnapshotStyle): { left: number; right: number } | null {
  const left = border(style, "left");
  const right = border(style, "right");
  if (left + right <= 0 || border(style, "top") > 0 || border(style, "bottom") > 0) return null;
  if (CORNERS.some((key) => (px(style[key]) ?? 0) > 0)) return null;
  for (const side of ["left", "right"] as const) if ((side === "left" ? left : right) > 0 && (style[`border-${side}-style`] ?? "none") !== "solid") return null;
  return { left, right };
}

function split(box: SnapshotBox): SnapshotBox {
  if ((box.kind !== "element" && box.kind !== "text") || box.height <= 0 || box.height > TALLEST || box.style.position === "fixed") return box;
  const lines = sideLinesOf(box.style);
  if (lines === null || box.width <= lines.left + lines.right) return box;
  // 横に送る帯・切り取る枠・入力の部品は、包むと見分けられなくなるので触らない。
  if (box.style["overflow-x"] !== undefined || box.field !== undefined || box.icon !== undefined) return box;
  const outer: SnapshotStyle = { display: (box.style.display ?? "block").startsWith("inline") ? "inline-flex" : "flex" };
  const inner: SnapshotStyle = { ...box.style };
  for (const name of PLACED) {
    if (box.style[name] !== undefined) outer[name] = box.style[name];
    delete inner[name];
  }
  // 幅いっぱいの箱（block）の中身は、線の残りの幅いっぱいに広げる。
  if (outer.display === "flex") inner["flex-grow"] = "1";
  for (const side of ["left", "right"] as const) for (const part of ["width", "style", "color"] as const) delete inner[`border-${side}-${part}`];
  const rule = (side: "left" | "right"): SnapshotBox => ({
    tag: SIDE_LINE,
    name: `${box.name} の${side === "left" ? "左" : "右"}の線`,
    kind: "element",
    x: side === "left" ? box.x : box.x + box.width - lines.right,
    y: box.y,
    width: lines[side],
    height: box.height,
    style: { display: "block", "background-color": box.style[`border-${side}-color`] ?? box.style.color ?? "rgb(0, 0, 0)" },
    children: [],
  });
  const { href: _href, label: _label, ...rest } = box;
  const body: SnapshotBox = { ...rest, x: box.x + lines.left, width: box.width - lines.left - lines.right, style: inner };
  const wrapper: SnapshotBox = { tag: box.tag, name: `${box.name} と縦の線`, kind: "element", x: box.x, y: box.y, width: box.width, height: box.height, style: outer, children: [...(lines.left > 0 ? [rule("left")] : []), body, ...(lines.right > 0 ? [rule("right")] : [])] };
  if (box.href !== undefined) wrapper.href = box.href;
  if (box.label !== undefined) wrapper.label = box.label;
  return wrapper;
}

/** 左・右の辺だけの線を、細い箱に書き直した木を返す（変わらなければ同じ箱）。 */
export function splitSideLines(root: SnapshotBox): SnapshotBox {
  const visit = (box: SnapshotBox, depth: number): SnapshotBox => {
    if (depth > MAX_DEPTH) return box;
    const out = mapChildren(box, (child) => visit(child, depth + 1));
    return depth === 0 ? out : split(out);
  };
  return visit(root, 0);
}

/** 変換した `node` の大きさ：縦の線は並びのほかの子の高さに、親の幅から左右の margin を引いた幅の外の箱（block だったもの）は幅いっぱいにする。 */
export function sizeSideLines(node: FigmaNode, box: SnapshotBox, parent: SnapshotBox): void {
  if (box.tag === SIDE_LINE) node.layoutSizingVertical = "FILL";
  if (box.style.display !== "flex" || !box.children.some((k) => k.tag === SIDE_LINE) || /flex|grid/.test(parent.style.display ?? "block")) return;
  const sides = Math.max(0, px(box.style["margin-left"]) ?? 0) + Math.max(0, px(box.style["margin-right"]) ?? 0);
  if (box.width + sides < innerWidth(parent) - 1.5) return;
  node.layoutSizingHorizontal = "FILL";
  for (const child of node.children ?? []) if (child.layoutSizingVertical !== "FILL") child.layoutSizingHorizontal = "FILL";
}
