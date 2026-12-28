// HTML の取り込み（#343）の、箱の位置と見え方の判定（純粋な関数）。実際のページで崩れた所（#666）を見分ける。

import type { FigmaNode } from "./layout-tree.ts";
import type { SnapshotBox } from "./html-import.ts";
import { matrixOf } from "./html-style.ts";
import type { JsonObject } from "./json.ts";

export type Rect = Pick<SnapshotBox, "x" | "y" | "width" | "height">;

/** 描かれていない部分木か（箱も子孫もすべて大きさ 0、幅か高さが 0 で切り取る枠、1px 四方で切り取る読み上げ用の枠）。 */
export function invisible(box: SnapshotBox): boolean {
  // 幅か高さが 0 で、その向きのはみ出しを切り取る枠も、中身は見えない（閉じた窓・メニュー）。
  // overflow の片方が hidden・scroll・auto なら、書いていない（visible の）もう片方は auto になって切り取る。clip は相手を変えない。
  const ox = box.style["overflow-x"];
  const oy = box.style["overflow-y"];
  const cut = (own: string | undefined, other: string | undefined): boolean =>
    own === "hidden" || own === "clip" || own === "scroll" || own === "auto" || (own === undefined && (other === "hidden" || other === "scroll" || other === "auto"));
  if ((box.width <= 0 && cut(ox, oy)) || (box.height <= 0 && cut(oy, ox))) return true;
  // 読み上げだけに残す書き方（1px 四方で切り取る。visually-hidden・sr-only）も、画面には描かれない。
  if (box.width <= 1 && box.height <= 1 && (cut(ox, oy) || cut(oy, ox))) return true;
  return box.width <= 0 && box.height <= 0 && box.children.every(invisible);
}

/** 枠が、はみ出した子を切り取るか（overflow-x: hidden・clip）。 */
export function clips(box: SnapshotBox): boolean {
  const overflow = box.style["overflow-x"];
  return overflow === "hidden" || overflow === "clip";
}

/** 箱と子孫の、大きさのある箱を合わせた範囲（どれも大きさ 0 なら null）。`flowOnly` なら absolute・fixed の子孫は数えない。 */
export function extent(box: SnapshotBox, flowOnly = false): Rect | null {
  let out: Rect | null = box.width > 0 || box.height > 0 ? { x: box.x, y: box.y, width: box.width, height: box.height } : null;
  for (const child of box.children) {
    if (flowOnly && (child.style.position === "absolute" || child.style.position === "fixed")) continue;
    const inner = extent(child, flowOnly);
    if (inner === null) continue;
    if (out === null) out = inner;
    else {
      const x = Math.min(out.x, inner.x);
      const y = Math.min(out.y, inner.y);
      out = { x, y, width: Math.max(out.x + out.width, inner.x + inner.width) - x, height: Math.max(out.y + out.height, inner.y + inner.height) - y };
    }
  }
  return out;
}

/**
 * 箱と子孫の、画面に描かれうる範囲（どれも大きさ 0 なら null）。はみ出しを切り取る枠（overflow が visible 以外）の子孫は、
 * その枠の中だけを数える。画面の外へ引っ込めたメニューの、横に並んだ 2 段目の板が窓に重なっていても、切り取られて見えない。
 */
export function drawnExtent(box: SnapshotBox): Rect | null {
  const own: Rect | null = box.width > 0 || box.height > 0 ? { x: box.x, y: box.y, width: box.width, height: box.height } : null;
  let inner: Rect | null = null;
  for (const child of box.children) {
    const r = drawnExtent(child);
    if (r !== null) inner = inner === null ? r : union(inner, r);
  }
  if (inner === null) return own;
  // overflow の片方が visible 以外なら、書いていない（visible の）もう片方も切り取る（auto になる）。clip は相手を変えない。
  const ox = box.style["overflow-x"];
  const oy = box.style["overflow-y"];
  const cuts = (v: string | undefined): boolean => v !== undefined && v !== "visible";
  const cutX = cuts(ox) || (cuts(oy) && oy !== "clip");
  const cutY = cuts(oy) || (cuts(ox) && ox !== "clip");
  if (cutX) {
    const x = Math.max(inner.x, box.x);
    const right = Math.min(inner.x + inner.width, box.x + box.width);
    if (right <= x) return own;
    inner = { ...inner, x, width: right - x };
  }
  if (cutY) {
    const y = Math.max(inner.y, box.y);
    const bottom = Math.min(inner.y + inner.height, box.y + box.height);
    if (bottom <= y) return own;
    inner = { ...inner, y, height: bottom - y };
  }
  return own === null ? inner : union(own, inner);
}

function union(a: Rect, b: Rect): Rect {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, width: Math.max(a.x + a.width, b.x + b.width) - x, height: Math.max(a.y + a.height, b.y + b.height) - y };
}

/** 箱が area の外に完全に出ているか（辺が触れるだけでも外）。 */
export function outside(box: Rect, area: Rect): boolean {
  return box.x + box.width <= area.x || box.y + box.height <= area.y || box.x >= area.x + area.width || box.y >= area.y + area.height;
}

/** 横並びの枠を描いたときの形（`takesRest` が残りの幅を測るのに使う）。 */
export type RowLayout = {
  /** 枠の中身の幅（余白・枠線を除く）。 */
  inner: number;
  /** 子の描いた箱。分からなければ undefined。 */
  boxOf: (node: FigmaNode) => Rect | undefined;
  /** 両端・等間隔の揃え（justify-content: space-*）なら、子のどれかが伸びるか（flex-grow が 0 でない）と、CSS の子の間（column-gap）。 */
  distribute?: { grows: boolean; gap: number };
  /** 子が CSS で残りを分け合うか（flex-grow が 0 でない）。分からなければ undefined。 */
  grows?: (node: FigmaNode) => boolean;
  /** CSS で横に並べる枠（display: flex で flex-direction が row）か。子が 1 つで縦に積む枠にした横並びを見分ける。 */
  row?: boolean;
  /** 子孫の枠が CSS で中身なりの幅になる inline の箱（inline-block・inline-flex など）か。分からなければ undefined。 */
  inline?: (node: FigmaNode) => boolean;
  /** 枠そのものが CSS で中身なりの幅になる inline の箱（inline-flex など）か。 */
  wraps?: boolean;
};

/** 横に並ぶ子の間のどこかが、CSS の子の間（`gap`）より広いか（揃えで空きを子の間に配った形）。 */
export function spread(boxes: readonly Rect[], gap: number): boolean {
  const sorted = [...boxes].sort((a, b) => a.x - b.x);
  return sorted.some((b, i) => i > 0 && b.x - (sorted[i - 1]!.x + sorted[i - 1]!.width) > gap + 4);
}

/**
 * 横並びの主軸の揃え（justify-content）が、描いた形に効いていたか。子が残りの幅を取って空きが無ければ（端から端までが中身の幅に届き、
 * 子の間も CSS の間隔のまま）、どの揃えでも位置は同じなので先頭に寄せた形で書く（両端揃えのまま書くと、子の間の間隔が消える）。
 */
export function justified(boxes: readonly Rect[], inner: number, gap: number): boolean {
  if (boxes.length === 0) return false;
  const span = Math.max(...boxes.map((b) => b.x + b.width)) - Math.min(...boxes.map((b) => b.x));
  return inner - span > 4 || spread(boxes, gap);
}

/**
 * 中身に合わせる枠の中で、幅いっぱいに伸びる子孫。中身に合わせる枠を通り抜けて探す（孫より深い所の幅いっぱいも、端末では
 * 間の枠ごと横並びの残りの幅を全部取るので）。幅を決めた枠の中は、その枠の幅で止まるので探さない。
 */
export function fillsInside(node: FigmaNode): FigmaNode[] {
  return (node.children ?? []).flatMap((k) => (k.layoutSizingHorizontal === "FILL" ? [k] : k.layoutSizingHorizontal === "HUG" ? fillsInside(k) : []));
}

/**
 * 横に並ぶ子を、左右に重なるものごとにまとめる（左から順）。CSS のグリッドで 2 行にまたがる左の枠と、右に縦に積んだ 2 つ（見出しと一覧）
 * のような形は、1 行に見えても右の 2 つが同じ列にある。まとめずに横に並べると、右の 2 つが横に並んで幅が足りなくなる。
 */
export function columnsOf<T extends { box: Rect }>(items: readonly T[]): T[][] {
  const sorted = [...items].sort((a, b) => a.box.x - b.box.x);
  const columns: T[][] = [];
  let right = Number.NEGATIVE_INFINITY;
  for (const item of sorted) {
    const current = columns[columns.length - 1];
    // 1px までの重なりは、隣り合う枠の丸めとみなす。
    if (current !== undefined && item.box.x < right - 1) {
      current.push(item);
      right = Math.max(right, item.box.x + item.box.width);
    } else {
      columns.push([item]);
      right = item.box.x + item.box.width;
    }
  }
  return columns.map((column) => column.sort((a, b) => a.box.y - b.box.y));
}

/**
 * 重ねる層が何も描かない枠か（子も塗りも線も影も無い column・row・stack）。取り込めない飾り（CSS のグラデーションの網など）を包んでいた
 * absolute の枠は、描いたときの高さだけを持つ空の枠になり、端末で中身が縮むとその高さの空白が残る。
 */
export function emptyLayer(node: unknown): boolean {
  if (node === null || typeof node !== "object") return false;
  const n = node as JsonObject;
  if (n.type !== "column" && n.type !== "row" && n.type !== "stack") return false;
  if (Array.isArray(n.children) && n.children.length > 0) return false;
  const props = (n.props ?? {}) as JsonObject;
  return !["background", "border", "shadow", "material", "gradient"].some((key) => props[key] !== undefined && props[key] !== null);
}

/** 位置がそろっているとみなす差（px）。html-import.ts の EPSILON と同じ。 */
export const GEOMETRY_EPSILON = 1.5;

/** 並んだ箱の間のすき間（いちばん多いもの。負は 0）。Figma の Auto Layout の間隔は 1 つなので代表を選ぶ。 */
export function gapOf(boxes: readonly Rect[], axis: "x" | "y"): number {
  if (boxes.length < 2) return 0;
  const gaps: number[] = [];
  for (let i = 1; i < boxes.length; i++) {
    const prev = boxes[i - 1]!;
    const next = boxes[i]!;
    const gap = axis === "x" ? next.x - (prev.x + prev.width) : next.y - (prev.y + prev.height);
    gaps.push(Math.max(0, Math.round(gap)));
  }
  const counts = new Map<number, number>();
  for (const g of gaps) counts.set(g, (counts.get(g) ?? 0) + 1);
  // いちばん多いすき間。同じ数なら小さい方（決定的にする）。
  return [...counts].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]![0];
}

/** どの行も同じ数のセルで、列ごとに左端と幅がそろっているか（表・グリッドの列）。 */
export function alignedColumns(rows: readonly (readonly Rect[])[]): boolean {
  const first = rows[0];
  if (first === undefined || rows.length < 2 || first.length < 2) return false;
  return rows.every((row) => row.length === first.length && row.every((b, j) => Math.abs(b.x - first[j]!.x) < GEOMETRY_EPSILON && Math.abs(b.width - first[j]!.width) < GEOMETRY_EPSILON));
}

export function sortBy<T extends { box: Rect }>(items: readonly T[], axis: "x" | "y"): T[] {
  return [...items].sort((a, b) => a.box[axis] - b.box[axis]);
}

export function bounds(boxes: readonly Rect[]): Rect {
  const x = Math.min(...boxes.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y));
  const right = Math.max(...boxes.map((b) => b.x + b.width));
  const bottom = Math.max(...boxes.map((b) => b.y + b.height));
  return { x, y, width: right - x, height: bottom - y };
}

/**
 * 窓の下の端に貼りつく fixed の帯の高さと下の端までのすき間（四捨五入。無ければ 0）。帯とみなすのは、下の端から 1.5px 以内まで届き（はみ出してもよい）、
 * 上の端が窓の下半分にあり、幅が窓の半分以上で、見えている（大きさのある）箱。複数あればいちばん高いもの。
 */
export function bottomBarInset(boxes: readonly Rect[], viewport: { width: number; height: number }): number {
  let inset = 0;
  for (const b of boxes) {
    if (b.width <= 0 || b.height <= 0 || viewport.height <= 0) continue;
    if (b.y + b.height < viewport.height - GEOMETRY_EPSILON || b.y < viewport.height / 2 || b.width < viewport.width / 2) continue;
    // 窓の下へはみ出した帯（JS でスクロールに合わせて出す帯など）も、重ねるときは下の端に収めるので、帯の高さを余白にする。
    inset = Math.max(inset, b.height + Math.max(0, viewport.height - (b.y + b.height)));
  }
  return Math.round(inset);
}

/** 縦に積んだ箱の、上下のすき間（負は 0、四捨五入）。 */
export function verticalGaps(boxes: readonly Rect[]): number[] {
  const gaps: number[] = [];
  for (let i = 1; i < boxes.length; i++) gaps.push(Math.max(0, Math.round(boxes[i]!.y - (boxes[i - 1]!.y + boxes[i - 1]!.height))));
  return gaps;
}

/** 列のそろった表の 1 行: 列の幅を描いたときの幅に決め、最後の列で残りを取る（列が行をまたいでそろう）。 */
export function fixColumns(cells: readonly FigmaNode[]): void {
  cells.forEach((cell, j) => {
    cell.layoutSizingHorizontal = j === cells.length - 1 ? "FILL" : "FIXED";
  });
}

/**
 * grid の 1 行のセルの幅を決める。セルは描いた幅（列の幅）に固め、中身の右の端（`right`）まで届くセルだけ残りを取る（fr の列）。
 * 最後の行が短い（列が埋まらない）ときも、セルは列の幅のまま左から並ぶ。
 */
export function gridCells(cells: ReadonlyArray<{ box: Rect; node: FigmaNode }>, right: number): void {
  for (const cell of cells) {
    if (cell.box.x + cell.box.width >= right - GEOMETRY_EPSILON) {
      cell.node.layoutSizingHorizontal = "FILL";
    } else {
      cell.node.layoutSizingHorizontal = "FIXED";
      cell.node.width = cell.box.width;
    }
  }
}

/**
 * 上から順に、縦に重ならない行に分ける（同じ行 = 前の行の下端より上から始まる）。
 * 行の高さ（line-height）のはみ出しで上下の箱が少しだけ重なるのは別の行とみなす。許す重なりは、
 * 重なる 2 つのうち低い方の高さの 2 割（1.5px〜4px）。
 * インラインの札を並べた行で、2 行に折れた札が文字の基準線の分だけ上にずれたもの（タブの並びの長い見出し）は、書いた順では後なのに
 * 前の札の右上にある。折り返した行ならあり得ない置き方なので、少しでも重なれば同じ行とみなす。
 */
export function splitRows<T extends { box: Rect }>(items: readonly T[]): T[][] {
  const sorted = [...items].sort((a, b) => a.box.y - b.box.y || a.box.x - b.box.x);
  const rows: T[][] = [];
  let bottom = Number.NEGATIVE_INFINITY;
  // 下端を決めた箱の高さ（重なりの許しを決める）
  let bottomHeight = 0;
  for (const item of sorted) {
    const current = rows[rows.length - 1];
    const slack = Math.max(GEOMETRY_EPSILON, Math.min(4, 0.2 * Math.min(item.box.height, bottomHeight)));
    if (current !== undefined && item.box.y < bottom - slack) {
      current.push(item);
      if (item.box.y + item.box.height > bottom) {
        bottom = item.box.y + item.box.height;
        bottomHeight = item.box.height;
      }
    } else {
      rows.push([item]);
      bottom = item.box.y + item.box.height;
      bottomHeight = item.box.height;
    }
  }
  const raised = (upper: readonly T[], lower: readonly T[]): boolean =>
    Math.min(...upper.map((u) => items.indexOf(u))) > Math.max(...lower.map((l) => items.indexOf(l))) &&
    Math.min(...upper.map((u) => u.box.x)) >= Math.max(...lower.map((l) => l.box.x + l.box.width)) - GEOMETRY_EPSILON &&
    Math.max(...upper.map((u) => u.box.y + u.box.height)) > Math.min(...lower.map((l) => l.box.y));
  for (let i = rows.length - 1; i > 0; i--) {
    const [upper, lower] = [rows[i - 1] as T[], rows[i] as T[]];
    if (raised(upper, lower)) rows.splice(i - 1, 2, [...upper, ...lower]);
  }
  return rows;
}

/** そろっているとみなすすき間の差（px）。文字の行の高さの丸めで 1〜2 px ずれる。 */
export const GAP_TOLERANCE = 2;

/** すき間を空けるだけの、高さの決まった空の枠。 */
export function gapFrame(height: number): FigmaNode {
  return { type: "FRAME", name: "すき間", width: 0, height, layoutSizingHorizontal: "FIXED", layoutSizingVertical: "FIXED", children: [] };
}

/** transform が回転を含むか（matrix の b・c が 0 でない）。拡大・移動だけなら false。 */
export function rotated(transform: string | undefined): boolean {
  const m = matrixOf(transform);
  return m !== null && (Math.abs(m[1]) > 1e-3 || Math.abs(m[2]) > 1e-3);
}
