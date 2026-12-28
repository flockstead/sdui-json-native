// HTML の取り込みの、画面の幅で列の数が変わるカードの並び。描いた幅の行ごとに積んだ形を、同じ幅の列に並べる折り返す row
// （wrap と minColumnWidth）に書き直す。純粋な関数（DOM に触らない）。
//
// - grid の repeat(auto-fit・auto-fill, minmax(160px, 1fr)) と、折り返す flex の伸びる子（flex: 1 1 160px）は、書いた最小の幅を使う。
// - 列の数を決めた grid（1fr 1fr）が何行かに分かれていれば、スマートフォンの幅でその列の数になる最小の幅を使う（広い画面では列が増える）。
//   幅 50% のカードを折り返す flex・左の float と、絵と文字のカードを同じ幅で 1 行に並べたものも同じ（カードを 1 枚足すと、
//   行が細くならずに次の行へ送られる）。
// - メディアクエリで列の数を変える grid（スマートフォンは 1 列、768px からは 3 列）は、どの幅でも列の数が合う最小の幅があれば、それを使う。
import type { FigmaCounterAlign, FigmaNode } from "./layout-tree.ts";
import { isGrid } from "./html-grid.ts";
import type { SnapshotBox } from "./html-snapshot-types.ts";
import { SNAPSHOT_WIDTH } from "./html-snapshot.ts";
import { border, innerWidth, px } from "./html-style.ts";

const EPSILON = 1.5;
/** 列が入るかの許し（1 列ごと。SduiFlowLayout.columnTolerance と同じ）。 */
const TOLERANCE = 0.25;
/** 列の数を描いた幅のまま保つ、スマートフォンの画面の幅。 */
const PHONES = [320, 430] as const;
/** 長さの上限（schema/sdui.schema.json の columnWidthValue の maximum）。 */
const MAX_LENGTH = 10000;
/** 合わせるメディアクエリの幅の上限（タブレットの縦まで。それより広い画面の列の数は見ない）。 */
const TABLET = 1024;

/** 幅 `width` に、`minimum` 以上の列をいくつ並べるか（SduiFlowLayout.columns と同じ）。 */
export function fittingColumns(width: number, gap: number, minimum: number): number {
  return Math.max(1, Math.floor((width + gap) / (minimum - TOLERANCE + gap)));
}

/**
 * どの幅でも列の数が合う最小の幅（px の整数）。描いた幅の中身の幅 `inner` と列の数 `count`、広い画面の列の数 `wider` から決める。
 * 中身の幅は画面の幅と同じだけ広がるとみなす。スマートフォンの幅では描いた列の数を保ち、広い画面でも合うものが無ければ null。
 */
export function minimumFor(inner: number, gap: number, count: number, wider: ReadonlyArray<{ width: number; count: number }>): number | null {
  const outside = SNAPSHOT_WIDTH - inner;
  const steps = wider.filter((step) => step.width <= TABLET);
  if (steps.every((step) => step.count <= count)) return null;
  const wanted = [...PHONES.map((width) => ({ width, count })), ...steps];
  // n 列がちょうど入る幅が上限。n + 1 列が入ってしまう幅より大きくする。
  const most = Math.floor(Math.min(...wanted.map((w) => (w.width - outside - gap * (w.count - 1)) / w.count)));
  return most >= 1 && wanted.every((w) => fittingColumns(w.width - outside, gap, most) === w.count) ? most : null;
}

/** スマートフォンの幅で描いた列の数 `count` を保つ最小の幅。いちばん狭い 320 で保てなければ 360 から（`strict` なら見ない）。それも無ければ null。 */
export function phoneMinimum(inner: number, gap: number, count: number, strict = false): number | null {
  const outside = SNAPSHOT_WIDTH - inner;
  for (const narrow of strict ? [PHONES[0]] : [PHONES[0], 360]) {
    const least = Math.floor((narrow - outside - gap * (count - 1)) / count);
    if (least >= 1 && [narrow, PHONES[1]].every((width) => fittingColumns(width - outside, gap, least) === count)) return least;
  }
  return null;
}

/** 縦に積む枠が、最小の高さの中で中身を上下の真ん中・下に置いているか（html-limits.ts の holdHeight が書く）。 */
export function heldInMinimum(node: FigmaNode): boolean {
  return node.layoutMode === "VERTICAL" && node.minHeight !== undefined && (node.primaryAxisAlignItems ?? "MIN") !== "MIN";
}

/** 折り返した行の間。行の間（row-gap）が無ければ、子の上下の margin。 */
export function lineGap(box: SnapshotBox, children: readonly SnapshotBox[]): number {
  const gap = px(box.style["row-gap"]) ?? 0;
  if (gap > 0) return gap;
  const margin = (child: SnapshotBox, side: "top" | "bottom"): number => Math.max(0, px(child.style[`margin-${side}`]) ?? 0);
  return Math.min(...children.map((child) => margin(child, "top") + margin(child, "bottom")));
}

/** CSS に書いた、行の中の上下の揃え（align-items）。 */
export function itemAlign(box: SnapshotBox): FigmaCounterAlign {
  return ({ center: "CENTER", end: "MAX", "flex-end": "MAX" } as const)[box.style["align-items"] ?? ""] ?? "MIN";
}

/** 並びの子（描いた順）と、描いた列の数。行ごとの枠（取り込みが足したもの）は開く。ほかの物（すき間の枠など）が混じれば null。 */
function itemsOf(node: FigmaNode, boxOf: (node: FigmaNode) => SnapshotBox | undefined): { items: FigmaNode[]; count: number; aligns: Set<FigmaCounterAlign> } | null {
  const lines = node.layoutMode === "HORIZONTAL" ? [node] : (node.children ?? []).map((child) => (boxOf(child) === undefined && child.type === "FRAME" && child.layoutMode === "HORIZONTAL" ? child : null));
  const aligns = new Set<FigmaCounterAlign>();
  let count = 1;
  const items = lines.flatMap((line, i) => {
    if (line === null) return [(node.children ?? [])[i]!];
    const children = line.children ?? [];
    count = Math.max(count, children.length);
    if (children.length > 1) aligns.add(line.counterAxisAlignItems ?? "MIN");
    return children;
  });
  return items.length < 2 || items.some((item) => boxOf(item) === undefined) ? null : { items, count, aligns };
}

/** 幅を % などで決めたカードを、入りきらなければ次の行へ送る並びか（折り返す flex・左の float）。伸びる子は `minimumOf` が最小の幅で見る。 */
function wrapsCards(box: SnapshotBox, boxes: readonly SnapshotBox[]): boolean {
  const display = box.style.display ?? "block";
  if (!/flex|grid/.test(display)) return boxes.every((b) => b.style.float === "left");
  return display.endsWith("flex") && box.style["flex-wrap"] === "wrap" && (box.style["flex-direction"] ?? "row") === "row" && boxes.every((b) => (px(b.style["flex-grow"]) ?? 0) === 0);
}

/** `box` か、その中の箱のどれかが `test` に当たるか。 */
const some = (box: SnapshotBox, test: (box: SnapshotBox) => boolean): boolean => test(box) || box.children.some((child) => some(child, test));
const isPicture = (box: SnapshotBox): boolean => box.src !== undefined || box.svg !== undefined || (box.style["background-image"] ?? "none") !== "none";
const isWords = (box: SnapshotBox): boolean => box.kind !== "element" && (box.text ?? "").trim() !== "";
/** 絵と文字のあるカードか。 */
const isCard = (box: SnapshotBox): boolean => some(box, isPicture) && some(box, isWords);

/** 同じ幅のカードが、`x` から同じ間 `gap` で、左から（`count` ごとに次の行へ）並んでいるか。 */
const evenly = (boxes: readonly SnapshotBox[], x: number, width: number, gap: number, count: number): boolean => boxes.every((b, i) => Math.abs(b.width - width) <= EPSILON && Math.abs(b.x - x - (i % count) * (width + gap)) <= EPSILON);

/** 絵と文字のあるカードを、折り返さずに 1 行に並べたものか（flex・列の数を決めた grid）。px で幅を決めたカードは、足しても細くならないので見ない。 */
function linesUpCards(box: SnapshotBox, items: readonly FigmaNode[], boxes: readonly SnapshotBox[], count: number): boolean {
  const row = isGrid(box) || ((box.style.display ?? "").endsWith("flex") && (box.style["flex-direction"] ?? "row") === "row" && (box.style["flex-wrap"] ?? "nowrap") === "nowrap");
  return row && boxes.length === count && boxes.every(isCard) && items.every((item) => item.layoutSizingHorizontal === "FILL");
}

/** 書いた最小の幅か、メディアクエリから決めた最小の幅。`count` は描いた列の数。どちらも無ければ null。 */
function minimumOf(box: SnapshotBox, boxes: readonly SnapshotBox[], inner: number, gap: number, count: number, wraps: boolean): number | null {
  if (isGrid(box)) {
    if (box.written?.minColumn !== undefined) return box.written.minColumn;
    const media = box.written?.columnsAt === undefined ? null : minimumFor(inner, gap, count, box.written.columnsAt);
    // 列の数を決めたカードの並び（1fr 1fr）も 1 つの並びにする。行ごとの枠に分けると、1 枚足す・消すと後ろの行に送られない。
    return media ?? (count > 1 && boxes.length > count ? phoneMinimum(inner, gap, count) : null);
  }
  // 1 行だけの並びも、写したカードは次の行へ送られる。
  if (wraps && boxes[0]?.written?.minColumn === undefined) return phoneMinimum(inner, gap, count);
  if (!(box.style.display ?? "").endsWith("flex") || box.style["flex-wrap"] !== "wrap" || (box.style["flex-direction"] ?? "row") !== "row") return null;
  const least = boxes[0]?.written?.minColumn;
  if (least === undefined || boxes.some((b) => b.written?.minColumn !== least)) return null;
  return Math.max(least, ...boxes.map((b) => px(b.style["min-width"]) ?? 0));
}

/** 描いた位置から読んだ、カードの間と、枠の中身の左右の空き（カードの margin・justify-content で空けたもの）。 */
function spaceAround(box: SnapshotBox, boxes: readonly SnapshotBox[], count: number): { gap: number; left: number; right: number } {
  const [first, second] = [boxes[0]!, boxes[1]!];
  const gap = Math.max(0, second.x - first.x - first.width);
  const left = first.x - box.x - border(box.style, "left") - (px(box.style["padding-left"]) ?? 0);
  return { gap, left, right: innerWidth(box) - left - first.width * count - gap * (count - 1) };
}

/**
 * 画面の幅で列の数が変わる並びなら、`node` を同じ幅の列に並べる折り返す row（minColumnWidth）に書き直して true を返す。
 * 描いた幅での見た目が変わるもの（最後の行の子だけが広がった flex・2 列にまたがる子・列の数が合わないもの）は変えずに false。
 */
export function toColumns(node: FigmaNode, box: SnapshotBox, boxOf: (node: FigmaNode) => SnapshotBox | undefined): boolean {
  if (node.layoutSizingHorizontal !== "FILL" || node.overflowDirection === "HORIZONTAL" || node.layoutWrap === "WRAP") return false;
  const found = itemsOf(node, boxOf);
  if (found === null) return false;
  // 最小の高さの中で上下の真ん中・下に置いた並びは、折り返す row では上に寄ってしまうので変えない。
  if (heldInMinimum(node)) return false;
  const { items, count, aligns } = found;
  const boxes = items.map((item) => boxOf(item)!);
  const line = count > 1 && linesUpCards(box, items, boxes, count);
  const wraps = line || (count > 1 && wrapsCards(box, boxes));
  const { gap, left, right } = wraps ? spaceAround(box, boxes, count) : { gap: Math.max(0, px(box.style["column-gap"]) ?? 0), left: 0, right: 0 };
  // 間が広いのは、左右の端に離した文字など（justify-content: space-between）で、カードの並びではない。
  if (wraps && gap > boxes[0]!.width / 4) return false;
  // 最後の行を真ん中・右に寄せた並びは、列に並べると左の列へ動く。
  if (wraps && !evenly(boxes, boxes[0]!.x, boxes[0]!.width, gap, count)) return false;
  // 左右の空きは枠の余白にする。右だけが空いた並び（幅 30% が 3 つなど）は、枠いっぱいに並べた形ではないので変えない。
  if (wraps && (left < -EPSILON || right < -EPSILON || right > left + gap + EPSILON)) return false;
  const inner = innerWidth(box) - Math.max(0, left) - Math.max(0, right);
  // 1 行の並びは、狭いスマートフォンでも 1 行のまま（2 + 1 に割れるなら書き直さない）。
  const minimum = minimumOf(box, boxes, inner, gap, count, wraps && !line) ?? (line ? phoneMinimum(inner, gap, count, true) : null);
  // 読めない最小の幅（minmax(0px, 1fr) など。minColumnWidth は 1〜10000）は書かない。
  if (minimum === null || minimum < 1 || minimum > MAX_LENGTH) return false;
  const column = (inner - gap * (count - 1)) / count;
  if (boxes.some((b) => Math.abs(b.width - column) > EPSILON)) return false;
  // 少ない子は行を分け合う（auto-fit・flex）。auto-fill の空いた升は、描いた列の幅（上）が合わないのでここまで来ない。
  if (Math.min(fittingColumns(inner, gap, minimum), items.length) !== count) return false;
  // 行の間は描いたとおり（子の下の margin で空けた並びもある）。1 行に描いた並びは row-gap から決める。
  const lines = node.layoutMode === "VERTICAL" ? (node.itemSpacing ?? 0) : lineGap(box, boxes);
  node.layoutMode = "HORIZONTAL";
  node.layoutWrap = "WRAP";
  node.minColumnWidth = minimum;
  node.children = items;
  if (left > EPSILON) node.paddingLeft = border(box.style, "left") + (px(box.style["padding-left"]) ?? 0) + left;
  if (right > EPSILON) node.paddingRight = border(box.style, "right") + (px(box.style["padding-right"]) ?? 0) + right;
  node.itemSpacing = gap;
  node.counterAxisSpacing = lines;
  node.primaryAxisAlignItems = "MIN";
  node.counterAxisAlignItems = aligns.size === 1 ? [...aligns][0]! : aligns.size === 0 ? itemAlign(box) : "MIN";
  for (const item of items) item.layoutSizingHorizontal = "FILL";
  return true;
}

/**
 * 幅いっぱいの大きいカードを挟んだ 2 列など、1 つの並びにできない枠の中で、同じ幅のカードの続いた行を 1 つの折り返す row にまとめる。
 * `room` は枠の中身の幅。描いた幅での見た目は変えない（行の間は枠の `itemSpacing` のまま）。
 */
export function mergeCardLines(node: FigmaNode, room: number, boxOf: (node: FigmaNode) => SnapshotBox | undefined): void {
  if (node.layoutMode !== "VERTICAL" || node.children === undefined) return;
  const merged: FigmaNode[] = [];
  /** 続きの行を入れられる row。`count` は列の数。 */
  let open: { row: FigmaNode; x: number; width: number; gap: number; count: number } | null = null;
  for (const line of node.children) {
    const cards = cardsOf(line, boxOf);
    if (cards !== null && open !== null && cards.length <= open.count && line.counterAxisAlignItems === open.row.counterAxisAlignItems && evenly(cards, open.x, open.width, open.gap, open.count)) {
      for (const card of line.children!) card.layoutSizingHorizontal = "FILL";
      open.row.children!.push(...line.children!);
      // カードの少ない行の後ろには続けない（次の行のカードが上がってしまう）。
      if (cards.length < open.count) open = null;
      continue;
    }
    merged.push(line);
    open = cards === null ? null : opened(line, cards, room);
    if (open !== null) open.row.counterAxisSpacing = node.itemSpacing ?? 0;
  }
  node.children = merged;
}

/** 取り込みが足した行の枠の、カードの箱。カードだけの行でなければ null。 */
function cardsOf(line: FigmaNode, boxOf: (node: FigmaNode) => SnapshotBox | undefined): SnapshotBox[] | null {
  if (boxOf(line) !== undefined || line.layoutMode !== "HORIZONTAL" || line.layoutWrap === "WRAP" || line.layoutSizingHorizontal !== "FILL") return null;
  const boxes = (line.children ?? []).map(boxOf);
  return boxes.length > 0 && boxes.every((b) => b !== undefined && isCard(b)) ? (boxes as SnapshotBox[]) : null;
}

/** 幅 `room` を同じ幅で分け合うカードの行を、折り返す row に書き直す。そうでなければ変えずに null。 */
function opened(line: FigmaNode, cards: readonly SnapshotBox[], room: number): { row: FigmaNode; x: number; width: number; gap: number; count: number } | null {
  const { x, width } = cards[0]!;
  const [gap, count] = [line.itemSpacing ?? 0, cards.length];
  if (count < 2 || gap > width / 4 || !evenly(cards, x, width, gap, count) || Math.abs(width * count + gap * (count - 1) - room) > EPSILON) return null;
  const minimum = line.children!.every((card) => card.layoutSizingHorizontal === "FILL") ? phoneMinimum(room, gap, count, true) : null;
  if (minimum === null) return null;
  line.layoutWrap = "WRAP";
  line.minColumnWidth = minimum;
  return { row: line, x, width, gap, count };
}
