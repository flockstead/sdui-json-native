// HTML の取り込みの、grid の列（トラック）の読み方（純粋な関数）。
// 計算済みの grid-template-columns（px の並び）と描いた箱から、セルが列の幅いっぱいに伸びているか、中身なりの幅か、
// 列の組がどこに寄せてあるか（justify-content）を決める。

import type { FigmaNode, FigmaPrimaryAlign } from "./layout-tree.ts";
import type { SnapshotBox } from "./html-snapshot-types.ts";
import { crossAlign, mainAlign } from "./html-align.ts";
import { bounds, fillsInside } from "./html-geometry.ts";
import { hugSingleLineTexts } from "./html-text-fit.ts";
import { border, cssGap, innerWidth, px } from "./html-style.ts";

type Rect = Pick<SnapshotBox, "x" | "y" | "width" | "height">;

/** 丸めの許し（px）。 */
const EPSILON = 1.5;

/** grid の枠か。 */
export function isGrid(box: SnapshotBox): boolean {
  return box.style.display === "grid" || box.style.display === "inline-grid";
}

/**
 * 計算済みの grid-template-columns の列の幅（px）。線の名前（`[lead]`）は外す。px でない値（none・subgrid・masonry）があれば null。
 */
export function gridTracks(box: SnapshotBox): number[] | null {
  const value = box.style["grid-template-columns"];
  if (value === undefined) return null;
  const parts = value.replace(/\[[^\]]*\]/g, " ").trim().split(/\s+/).filter((p: string) => p !== "");
  if (parts.length === 0) return null;
  const widths = parts.map((p) => (/^-?[\d.]+(?:e[+-]?\d+)?px$/i.test(p) ? Number.parseFloat(p) : Number.NaN));
  return widths.every((w) => Number.isFinite(w) && w >= 0) ? widths : null;
}

/** justify-content の値（safe・unsafe を外し、既定は normal）。 */
function justifyOf(box: SnapshotBox): string {
  return (box.style["justify-content"] ?? "normal").replace(/^(?:un)?safe\s+/, "");
}

/** 列の組を右へ寄せる値か（Chromium は flex-end を flow-end と返すことがある）。 */
const END = /^(end|flex-end|flow-end|right)$/;

/** 列の組が占める幅（列の幅と間の空きの和）。 */
function tracksWidth(tracks: readonly number[], gap: number): number {
  return tracks.reduce((a, b) => a + b, 0) + gap * Math.max(0, tracks.length - 1);
}

/**
 * 列の組を中身の幅の中で寄せている grid か（justify-content が center・end で、列の組が中身の幅より狭い）。space-* は列の間が
 * 広がるので、セルを描いた幅に固めて右の端まで届くセルに残りを取らせる今の形のまま。
 * 列の組が幅いっぱいに届かないなら、伸びる列（fr・既定の stretch で伸びる auto）は無く、列の幅は中身なり（auto・max-content）か決めた幅。
 * 寄せる指定があるなら中身なりの列とみなし、セルは中身に合わせる（端末の字の幅が少し広いと、描いた幅に固めたセルの文字が折れる）。
 */
export function packedGrid(box: SnapshotBox): boolean {
  if (!isGrid(box)) return false;
  const tracks = gridTracks(box);
  if (tracks === null) return false;
  const justify = justifyOf(box);
  if (justify !== "center" && !END.test(justify)) return false;
  return innerWidth(box) - tracksWidth(tracks, cssGap(box)) > EPSILON;
}

/** 列の組の左の端（justify-content で寄せた分を足す。space-* は列の間が広がるので null）。 */
function tracksLeft(box: SnapshotBox, tracks: readonly number[]): number | null {
  const left = box.x + (px(box.style["padding-left"]) ?? 0) + border(box.style, "left");
  const free = innerWidth(box) - tracksWidth(tracks, cssGap(box));
  const justify = justifyOf(box);
  if (free <= EPSILON || /^(normal|stretch|start|flex-start|left)$/.test(justify)) return left;
  if (justify === "center") return left + free / 2;
  if (END.test(justify)) return left + free;
  return null;
}

/** grid のセルの「列の領域」の幅（{@link gridArea}）。読めなければ null。 */
export function gridAreaWidth(cell: Rect, grid: SnapshotBox): number | null {
  return gridArea(cell, grid)?.width ?? null;
}

/**
 * grid のセルの「列の領域」。セルの左の端が入る列から、右の端が入る列まで（間の空きを含む）。読めなければ null。
 */
function gridArea(cell: Rect, grid: SnapshotBox): { x: number; width: number } | null {
  const tracks = gridTracks(grid);
  if (tracks === null) return null;
  const left = tracksLeft(grid, tracks);
  if (left === null) return null;
  const gap = cssGap(grid);
  const starts: number[] = [];
  let x = left;
  for (const w of tracks) {
    starts.push(x);
    x += w + gap;
  }
  // 左の端は始まりが左の端から丸めの許しまでの列、右の端は始まりが右の端より許し以上左にある最後の列。
  const lastStart = (limit: number): number => starts.reduce((found, s, i) => (s <= limit ? i : found), -1);
  const first = lastStart(cell.x + EPSILON);
  const last = lastStart(cell.x + cell.width - EPSILON);
  if (first < 0 || last < first) return null;
  return { x: starts[first]!, width: starts[last]! + tracks[last]! - starts[first]! };
}

type Kid = { box: SnapshotBox; node: FigmaNode };

/**
 * 何列もある grid の、列より狭く描いた子（真ん中・右に寄せたボタン、幅の上限で止まった札）を、列の幅の枠で包んで寄せる。包まないと、列の残りが
 * 子の間の決まった空きになり、幅の違う端末で子が列からずれる。列の組を寄せた grid・枠からはみ出す grid・ほかの子と重なる子はそのまま。
 */
export function fillTracks(kids: readonly Kid[], grid: SnapshotBox, made: (node: FigmaNode, box: SnapshotBox) => void): Kid[] {
  const tracks = isGrid(grid) ? gridTracks(grid) : null;
  if (tracks === null || tracks.length < 2 || kids.length < 2 || packedGrid(grid) || overflowingGrid(grid)) return [...kids];
  return kids.map((kid) => {
    const { box, node } = kid;
    const area = gridArea(box, grid);
    if (area === null) return kid;
    const left = box.x - area.x;
    const right = area.width - left - box.width;
    if (left < -EPSILON || right < -EPSILON || (left <= EPSILON && right <= EPSILON)) return kid;
    const over = (other: SnapshotBox): boolean => other !== box && other.x < area.x + area.width - 1 && other.x + other.width > area.x + 1 && other.y < box.y + box.height - 1 && other.y + other.height > box.y + 1;
    if (kids.some((other) => over(other.box))) return kid;
    const align = left <= EPSILON ? "MIN" : right <= EPSILON ? "MAX" : Math.abs(left - right) <= EPSILON ? "CENTER" : undefined;
    const cell: SnapshotBox = { tag: "div", name: `${grid.name} のマス`, kind: "element", x: area.x, y: box.y, width: area.width, height: box.height, style: { display: "block" }, children: [box] };
    // 列の決め方は、読み取りにあればそれで、無ければ、同じ幅の列をちょうど埋めたほかの子から分かる。
    const track = box.written?.track;
    if (track !== undefined) cell.written = track === "fraction" ? { width: "ratio", track } : { track };
    else if (kids.some((other) => other.box.written?.width === "ratio" && Math.abs(other.box.width - area.width) < 1)) cell.written = { width: "ratio" };
    const frame: FigmaNode = { type: "FRAME", name: cell.name, width: area.width, height: box.height, layoutMode: "VERTICAL", counterAxisAlignItems: align ?? "MIN", layoutSizingHorizontal: "HUG", layoutSizingVertical: "HUG", children: [node] };
    const margin = (side: "left" | "right"): number => px(box.style[`margin-${side}`]) ?? 0;
    // 左右の margin の分だけ狭いセルは、列いっぱいに伸びる。
    const stretched = (margin("left") > 0 || margin("right") > 0) && Math.abs(left - margin("left")) <= EPSILON && Math.abs(right - margin("right")) <= EPSILON && node.layoutSizingHorizontal !== "FIXED" && box.written?.width !== "fixed";
    if (stretched) node.layoutSizingHorizontal = "FILL";
    // 1 行で描いた文字は中身なり（隣の行の高さまで伸びた箱は、何行かの文字とみなして描いた幅に決めている）。端末の字が少し広いだけで折れないように。
    else if (node.type === "TEXT" && box.textLines === 1 && box.written?.width !== "fixed") node.layoutSizingHorizontal = "HUG";
    // 中に幅いっぱいの孫を持つ中身なりの子は、列の幅まで広がるので、1 行の文字だけなら文字ごと中身なりに、ほかは描いた幅に決める。
    else if (node.layoutSizingHorizontal === "HUG" && fillsInside(node).length > 0 && (!hugSingleLineTexts(node, align === "CENTER") || fillsInside(node).length > 0)) {
      node.layoutSizingHorizontal = "FIXED";
      node.width = box.width;
    }
    if (stretched || align === undefined) frame.paddingLeft = Math.round(left);
    if (stretched) frame.paddingRight = Math.round(right);
    made(frame, cell);
    return { box: cell, node: frame };
  });
}

/**
 * 列の決め方を読んだ grid（fr の列がある）のセルの幅を、列のとおりにする：fr の列は残りを取り（比は html-weights.ts）、px と、何行もある grid の
 * 中身なりの列は、右の端まで届いても描いた幅。決め方の分からないセルが混じれば、そのまま。
 */
export function trackCells(cells: readonly Kid[]): void {
  if (cells.some((k) => k.box.written?.track === undefined) || !cells.some((k) => k.box.written?.track === "fraction")) return;
  for (const { box, node } of cells) {
    node.layoutSizingHorizontal = box.written!.track === "fraction" ? "FILL" : "FIXED";
    if (node.layoutSizingHorizontal === "FIXED") node.width = box.width;
  }
}

/**
 * grid のセルを中身に合わせる（描いた幅に固めない・残りを取らない）か。
 * - セルが列の領域より狭い（justify-self で寄せた札・ボタン）：列いっぱいに伸びない＝中身なり。
 * - 1 行の、列の組を寄せた grid（`packedGrid`）のセル：列は中身なり。何行もある（`oneRow` が偽）なら列をそろえるため除く。
 * - 寄せた grid の直の子（包みを挟まない）で、列の組がちょうど中身の幅に収まる grid のセル：その grid も中身なり。
 */
export function hugsInGrid(cell: Rect | SnapshotBox, grid: SnapshotBox, gridParent: SnapshotBox | null, oneRow = true): boolean {
  if (!isGrid(grid)) return false;
  // 何行もある寄せた grid は、行をまたいで列をそろえるため列の幅に固める（左の空きは packedInset）。
  if (oneRow && packedGrid(grid)) return true;
  if (gridParent !== null && packedGrid(gridParent) && tracksWidthFills(grid)) return true;
  // 残りを fr の列が取る grid の、中身なりの列（値段・矢印）。何行もあれば列をそろえるため、描いた幅のまま。
  if (oneRow && "written" in cell && cell.written?.track === "content") return true;
  const area = gridAreaWidth(cell, grid);
  // セルの左右の margin は列の領域の中の空き（margin のあるセルも列いっぱいに伸びる）。
  const margins = "style" in cell ? Math.max(0, px(cell.style["margin-left"]) ?? 0) + Math.max(0, px(cell.style["margin-right"]) ?? 0) : 0;
  return area !== null && cell.width + margins < area - EPSILON;
}

/**
 * 何行もある寄せた grid（`packedGrid`）の、列の組の左の端までの空き（中身の左の端から）。行ごとに揃えを決めると、最後の短い行だけが
 * 左や真ん中にずれて列がそろわないので、行は左から並べ、この空きを枠の左の余白に足す。寄せていなければ 0。
 */
export function packedInset(box: SnapshotBox): number {
  const tracks = gridTracks(box);
  if (!packedGrid(box) || tracks === null) return 0;
  const left = tracksLeft(box, tracks);
  return left === null ? 0 : Math.max(0, Math.round(left - (box.x + (px(box.style["padding-left"]) ?? 0) + border(box.style, "left"))));
}

/** 列の組がちょうど中身の幅に収まる（中身なりの大きさの grid）。 */
function tracksWidthFills(box: SnapshotBox): boolean {
  const tracks = gridTracks(box);
  return tracks !== null && Math.abs(innerWidth(box) - tracksWidth(tracks, cssGap(box))) <= EPSILON;
}

/**
 * grid の 1 行の主軸の揃え。justify-content が center・end で、行が実際にそこに描かれているときだけ CENTER・MAX、ほかは MIN。
 */
export function gridAlign(boxes: readonly Rect[], grid: SnapshotBox): FigmaPrimaryAlign {
  if (boxes.length === 0 || !isGrid(grid)) return "MIN";
  const wanted = mainAlign(grid.style["justify-content"]);
  if (wanted !== "CENTER" && wanted !== "MAX") return "MIN";
  return crossAlign([bounds(boxes)], grid, "x") === wanted ? wanted : "MIN";
}

/** 列の幅の合計が枠の中身より 8px を超えて広い grid（何行あっても、列は描いた幅のまま枠の右へはみ出す。横に並べるアイコンの棚など）。 */
export function overflowingGrid(box: SnapshotBox): boolean {
  if (!isGrid(box)) return false;
  const tracks = gridTracks(box);
  return tracks !== null && tracks.length > 1 && tracksWidth(tracks, cssGap(box)) > innerWidth(box) + 8;
}
